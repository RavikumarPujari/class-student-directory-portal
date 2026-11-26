import { Response, NextFunction } from "express";
import { prisma } from "../config/prisma";
import { AuthenticatedRequest } from "../middleware/auth.middleware";
import { HttpError } from "../middleware/errorHandler";
import {
  AssistantHistoryTurn,
  generateStudentAssistantReply,
} from "../services/ai.service";

const MAX_CONVERSATIONS_PER_STUDENT = 50;
const MAX_HISTORY_FETCH = 30;
const MAX_HISTORY_TURNS = 16;
const MAX_HISTORY_CHARS = 7000;
const DEFAULT_CONVERSATION_TITLE = "New Chat";

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "what", "who", "where", "when", "why", "how", "which", "whose", "whom",
  "do", "does", "did", "can", "could", "would", "should", "will", "shall",
  "in", "on", "at", "to", "for", "of", "by", "with", "from", "about", "as",
  "and", "or", "but", "not", "no", "yes", "if", "then", "than", "so",
  "me", "my", "you", "your", "i", "we", "our", "please", "tell", "explain",
  "define", "give", "make", "need", "want", "know", "now", "today",
]);

function extractTopicKeywords(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9+#._\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const keywords = new Set<string>();
  for (const raw of tokens) {
    if (STOP_WORDS.has(raw)) continue;
    const tok = raw.length > 4 && raw.endsWith("s") ? raw.slice(0, -1) : raw;
    if (tok.length >= 3 || ["c", "os", "db", "ip", "ai", "ml", "js", "ts"].includes(tok)) {
      keywords.add(tok);
    }
  }
  return keywords;
}

function hasLexicalOverlap(a: string, b: string): boolean {
  const ka = extractTopicKeywords(a);
  const kb = extractTopicKeywords(b);
  if (ka.size === 0 || kb.size === 0) return false;
  for (const k of ka) {
    if (kb.has(k)) return true;
  }
  return false;
}

function isExplicitTopicSwitch(message: string): boolean {
  return /\b(switch(ing)? topics?|new topic|change (of )?topic|unrelated question|different question)\b/i.test(
    message
  );
}

function isExplicitHistoricalReference(message: string): boolean {
  return /\b(earlier|previously|before|above|first question|that earlier|from earlier|remember what)\b/i.test(
    message
  );
}

function isStandaloneNewSubjectQuestion(message: string): boolean {
  return /^(what\s+(is|are)|define|how\s+(to|can|do)|explain)\s+(?!it\b|that\b|this\b|those\b|these\b|they\b|them\b|the\s+(above|previous|first|second|third|next|last)\b)[a-z]/i.test(
    message.trim()
  );
}

function isContinuationCue(message: string): boolean {
  const trimmed = message.trim();
  if (isExplicitTopicSwitch(trimmed)) return false;

  const isStandaloneNewSubject = isStandaloneNewSubjectQuestion(trimmed);

  const hasAnaphora =
    /\b(it|its|that|this|those|these|they|them|above|previous|earlier|same|continue|elaborate|simplify|more details|second line|first line|third line|last line|next step|another example|give an example|example of (it|that|this)|why does (it|that)|how does (it|that)|what about)\b/i.test(
      trimmed
    );

  if (hasAnaphora && !isStandaloneNewSubject) return true;
  // Short fragments like "Give an example", "Why?", "In Python?", "More details"
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 5 && !isStandaloneNewSubject && !/\b(time|date|day|weather)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

function isTurnRelatedToNext(earlierUserMsg: string, earlierAssistantMsg: string, nextUserMsg: string): boolean {
  if (isExplicitTopicSwitch(nextUserMsg)) return false;
  if (isContinuationCue(nextUserMsg)) return true;
  if (isStandaloneNewSubjectQuestion(nextUserMsg)) {
    return hasLexicalOverlap(nextUserMsg, earlierUserMsg);
  }
  return hasLexicalOverlap(nextUserMsg, `${earlierUserMsg} ${earlierAssistantMsg}`);
}

export function selectRelevantHistory(
  chronological: AssistantHistoryTurn[],
  currentMessage: string
): AssistantHistoryTurn[] {
  if (chronological.length === 0) return [];
  if (isExplicitTopicSwitch(currentMessage)) return [];

  // Pair up USER/ASSISTANT turns cleanly so topic boundaries never split a turn pair.
  const pairs: Array<{ user?: AssistantHistoryTurn; assistant?: AssistantHistoryTurn }> = [];
  for (const turn of chronological) {
    if (turn.role === "USER") {
      pairs.push({ user: turn });
    } else if (pairs.length > 0 && !pairs[pairs.length - 1].assistant) {
      pairs[pairs.length - 1].assistant = turn;
    } else {
      pairs.push({ assistant: turn });
    }
  }

  const lastPair = pairs[pairs.length - 1];
  const lastUserText = lastPair?.user?.content || "";
  const lastAssistantText = lastPair?.assistant?.content || "";

  // Standalone new subject questions ("What is biology?") only stay in-thread if they share
  // keywords with the user's own previous prompt, preventing incidental words in the AI's reply
  // (e.g., "In biology, sex refers to...") from falsely linking unrelated topics.
  const overlapsPrevious = isStandaloneNewSubjectQuestion(currentMessage)
    ? hasLexicalOverlap(currentMessage, lastUserText)
    : hasLexicalOverlap(currentMessage, `${lastUserText} ${lastAssistantText}`);

  const isFollowUp =
    isExplicitHistoricalReference(currentMessage) ||
    isContinuationCue(currentMessage) ||
    overlapsPrevious;

  if (!isFollowUp) {
    return [];
  }

  // Walk backward across contiguous related turn pairs within the same topic segment.
  const selectedPairs: typeof pairs = [];
  let charBudget = MAX_HISTORY_CHARS;

  const clipTurn = (t: AssistantHistoryTurn): AssistantHistoryTurn => ({
    role: t.role,
    content: t.content.length > 1600 ? `${t.content.slice(0, 1597)}...` : t.content,
  });

  // If the student explicitly references an earlier topic beyond the immediate turn,
  // allow including matching earlier pairs in addition to recent context.
  if (isExplicitHistoricalReference(currentMessage)) {
    const recentBackward: AssistantHistoryTurn[] = [];
    const recentSlice = chronological.slice(-MAX_HISTORY_TURNS);
    for (let i = recentSlice.length - 1; i >= 0; i--) {
      const clipped = clipTurn(recentSlice[i]);
      if (charBudget - clipped.content.length < 0 && recentBackward.length >= 4) break;
      charBudget -= clipped.content.length;
      recentBackward.push(clipped);
    }
    return recentBackward.reverse();
  }

  let nextMsgInChain = currentMessage;
  for (let i = pairs.length - 1; i >= 0; i--) {
    const pair = pairs[i];
    const uText = pair.user?.content || "";
    const aText = pair.assistant?.content || "";

    if (i < pairs.length - 1 && !isTurnRelatedToNext(uText, aText, nextMsgInChain)) {
      break;
    }

    const pairCost =
      (pair.user ? Math.min(pair.user.content.length, 1600) : 0) +
      (pair.assistant ? Math.min(pair.assistant.content.length, 1600) : 0);

    if (charBudget - pairCost < 0 && selectedPairs.length >= 2) {
      break;
    }

    charBudget -= pairCost;
    selectedPairs.push(pair);
    if (selectedPairs.length * 2 >= MAX_HISTORY_TURNS) {
      break;
    }
    nextMsgInChain = uText || nextMsgInChain;
  }

  const orderedTurns: AssistantHistoryTurn[] = [];
  for (let i = selectedPairs.length - 1; i >= 0; i--) {
    const pair = selectedPairs[i];
    if (pair.user) orderedTurns.push(clipTurn(pair.user));
    if (pair.assistant) orderedTurns.push(clipTurn(pair.assistant));
  }
  return orderedTurns;
}

function getAuthenticatedStudentId(req: AuthenticatedRequest): string {
  const studentId = req.student?.studentId;
  if (!studentId) {
    throw new HttpError(401, "Authentication required");
  }
  return studentId;
}

async function findOwnedConversation(conversationId: string, studentId: string) {
  const conversation = await prisma.aIConversation.findFirst({
    where: { id: conversationId, studentId },
  });
  if (!conversation) {
    throw new HttpError(404, "Conversation not found");
  }
  return conversation;
}

function buildAutoTitle(content: string): string {
  const singleLine = content.replace(/\s+/g, " ").trim();
  if (singleLine.length <= 50) return singleLine || DEFAULT_CONVERSATION_TITLE;
  return `${singleLine.slice(0, 47).trimEnd()}...`;
}

// GET /api/ai/conversations
export async function listConversations(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const studentId = getAuthenticatedStudentId(req);

    const conversations = await prisma.aIConversation.findMany({
      where: { studentId },
      orderBy: { updatedAt: "desc" },
      take: MAX_CONVERSATIONS_PER_STUDENT,
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    });

    res.json({ success: true, data: conversations });
  } catch (err) {
    next(err);
  }
}

// POST /api/ai/conversations
export async function createConversation(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const studentId = getAuthenticatedStudentId(req);
    const { title } = req.body as { title?: string };

    const existingCount = await prisma.aIConversation.count({
      where: { studentId },
    });

    if (existingCount >= MAX_CONVERSATIONS_PER_STUDENT) {
      throw new HttpError(
        400,
        `You have reached the limit of ${MAX_CONVERSATIONS_PER_STUDENT} saved conversations. Please delete an older chat first.`
      );
    }

    const cleanTitle =
      typeof title === "string" && title.trim().length > 0
        ? title.trim()
        : DEFAULT_CONVERSATION_TITLE;

    const conversation = await prisma.aIConversation.create({
      data: {
        studentId,
        title: cleanTitle,
      },
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    });

    res.status(201).json({
      success: true,
      message: "Conversation created",
      data: conversation,
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/ai/conversations/:conversationId
export async function getConversation(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const studentId = getAuthenticatedStudentId(req);
    const { conversationId } = req.params;

    await findOwnedConversation(conversationId, studentId);

    const conversation = await prisma.aIConversation.findFirst({
      where: { id: conversationId, studentId },
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
        messages: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            conversationId: true,
            role: true,
            content: true,
            createdAt: true,
          },
        },
      },
    });

    if (!conversation) {
      throw new HttpError(404, "Conversation not found");
    }

    res.json({ success: true, data: conversation });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/ai/conversations/:conversationId
export async function renameConversation(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const studentId = getAuthenticatedStudentId(req);
    const { conversationId } = req.params;
    const { title } = req.body as { title: string };

    await findOwnedConversation(conversationId, studentId);

    const updated = await prisma.aIConversation.update({
      where: { id: conversationId },
      data: { title: title.trim() },
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    });

    res.json({
      success: true,
      message: "Conversation renamed",
      data: updated,
    });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/ai/conversations/:conversationId
export async function deleteConversation(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const studentId = getAuthenticatedStudentId(req);
    const { conversationId } = req.params;

    await findOwnedConversation(conversationId, studentId);

    await prisma.aIConversation.delete({
      where: { id: conversationId },
    });

    res.json({
      success: true,
      message: "Conversation deleted",
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/ai/conversations/:conversationId/messages
export async function sendMessage(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const studentId = getAuthenticatedStudentId(req);
    const { conversationId } = req.params;
    const { content } = req.body as { content: string };

    const conversation = await prisma.aIConversation.findFirst({
      where: { id: conversationId, studentId },
      select: {
        id: true,
        title: true,
        student: {
          select: {
            name: true,
            branch: true,
            year: true,
            semester: true,
            favoriteDomain: true,
            skills: true,
          },
        },
        messages: {
          orderBy: { createdAt: "desc" },
          take: MAX_HISTORY_FETCH,
          select: {
            role: true,
            content: true,
          },
        },
      },
    });

    if (!conversation) {
      throw new HttpError(404, "Conversation not found");
    }

    const trimmedContent = content.trim();
    const studentProfile = conversation.student;
    const chronologicalHistory = selectRelevantHistory(
      conversation.messages.reverse(),
      trimmedContent
    );

    const requestAbortController = new AbortController();
    const onClientClose = () => {
      if (!res.writableEnded) {
        requestAbortController.abort(new Error("CLIENT_DISCONNECTED"));
      }
    };
    req.on("close", onClientClose);

    let assistantReplyText: string;
    try {
      assistantReplyText = await generateStudentAssistantReply({
        student: studentProfile,
        history: chronologicalHistory,
        message: trimmedContent,
        abortSignal: requestAbortController.signal,
      });
    } catch (aiErr: any) {
      const msg = typeof aiErr?.message === "string" ? aiErr.message : "";
      const name = typeof aiErr?.name === "string" ? aiErr.name : "";
      if (msg === "AI_REQUEST_ABORTED" && req.destroyed) {
        return;
      }
      if (msg === "AI_NOT_CONFIGURED") {
        throw new HttpError(503, "AI Assistant is temporarily unavailable (service not configured).");
      }
      if (aiErr?.status === 429 || msg.includes("429") || msg.toLowerCase().includes("quota")) {
        throw new HttpError(429, "AI Assistant is currently busy due to quota or rate limits. Please wait a moment and try again.");
      }
      if (
        name === "AbortError" ||
        msg === "AI_TIMEOUT" ||
        msg === "AI_ATTEMPT_TIMEOUT" ||
        aiErr?.status === 504 ||
        msg.includes("504") ||
        msg.includes("DEADLINE_EXCEEDED") ||
        msg.toLowerCase().includes("timeout")
      ) {
        throw new HttpError(504, "The AI model took too long to respond. Please try again.");
      }
      if (aiErr?.status === 503 || msg.includes("503") || msg.includes("UNAVAILABLE")) {
        throw new HttpError(503, "AI Assistant is temporarily experiencing high demand. Please try again in a moment.");
      }
      console.error("[AssistantController] AI provider error:", msg || "Unknown error");
      throw new HttpError(502, "Unable to generate a response right now. Please try again.");
    } finally {
      req.off("close", onClientClose);
    }

    const nextTitle =
      conversation.title === DEFAULT_CONVERSATION_TITLE
        ? buildAutoTitle(trimmedContent)
        : conversation.title;

    const messageSelect = {
      id: true,
      conversationId: true,
      role: true,
      content: true,
      createdAt: true,
    } as const;

    const [userMessage, assistantMessage, updatedConversation] = await prisma.$transaction([
      prisma.aIMessage.create({
        data: {
          conversationId,
          role: "USER",
          content: trimmedContent,
        },
        select: messageSelect,
      }),
      prisma.aIMessage.create({
        data: {
          conversationId,
          role: "ASSISTANT",
          content: assistantReplyText,
        },
        select: messageSelect,
      }),
      prisma.aIConversation.update({
        where: { id: conversationId },
        data: {
          title: nextTitle,
          updatedAt: new Date(),
        },
        select: {
          id: true,
          title: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { messages: true } },
        },
      }),
    ]);

    res.status(201).json({
      success: true,
      data: {
        conversation: updatedConversation,
        userMessage,
        assistantMessage,
      },
    });
  } catch (err) {
    next(err);
  }
}
