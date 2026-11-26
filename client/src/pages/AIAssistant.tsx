import { useEffect, useRef, useState, FormEvent, KeyboardEvent } from "react";
import {
  Sparkles,
  Plus,
  Send,
  Loader2,
  MessageSquare,
  BookOpen,
  Code2,
  Compass,
  CalendarClock,
  PanelLeftOpen,
  X,
  Pencil,
  Trash2,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useStudentAuth } from "@/hooks/useStudentAuth";
import { useToast } from "@/hooks/useToast";
import { getErrorMessage } from "@/services/api";
import {
  assistantService,
  AIConversationSummary,
  AIMessage,
} from "@/services/assistant.service";
import { AssistantMarkdown } from "@/components/shared/AssistantMarkdown";

const MAX_MESSAGE_LENGTH = 2000;
const MAX_TITLE_LENGTH = 100;

const STARTER_PROMPTS = [
  {
    icon: BookOpen,
    title: "Study Assistant",
    subtitle: "Explain concepts & exam topics",
    prompt: "Explain binary search trees vs hash tables with time complexity and when to use each.",
  },
  {
    icon: Code2,
    title: "Coding & Debugging",
    subtitle: "Review logic or fix bugs",
    prompt: "Help me structure a clean React + TypeScript form with validation and error handling.",
  },
  {
    icon: Compass,
    title: "ClassDirectory Guide",
    subtitle: "Navigate portal features",
    prompt: "How do I find classmates with React skills and invite them to a project team on ClassDirectory?",
  },
  {
    icon: CalendarClock,
    title: "Personal Planner",
    subtitle: "Organize study & prep goals",
    prompt: "Create a 7-day study and coding practice plan tailored to my branch and skills.",
  },
];

function getInitials(name?: string): string {
  if (!name) return "S";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 1).toUpperCase();
}

export function AIAssistant() {
  const { student } = useStudentAuth();
  const { toast } = useToast();

  const [conversations, setConversations] = useState<AIConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AIMessage[]>([]);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  // Rename dialog state
  const [renameTarget, setRenameTarget] = useState<AIConversationSummary | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [renaming, setRenaming] = useState(false);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<AIConversationSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeConversationIdRef = useRef<string | null>(null);
  const skipNextLoadForIdRef = useRef<string | null>(null);
  const fetchSequenceRef = useRef(0);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  // Load saved conversations on mount
  useEffect(() => {
    let mounted = true;
    setLoadingList(true);
    assistantService
      .listConversations()
      .then((list) => {
        if (!mounted) return;
        setConversations(list);
        if (list.length > 0) {
          setActiveConversationId(list[0].id);
        }
      })
      .catch((err) => {
        if (mounted) {
          toast({
            title: "Unable to load chats",
            description: getErrorMessage(err),
            variant: "destructive",
          });
        }
      })
      .finally(() => {
        if (mounted) setLoadingList(false);
      });

    return () => {
      mounted = false;
    };
  }, [toast]);

  // Load messages whenever active conversation changes (guarded against stale responses)
  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }

    if (skipNextLoadForIdRef.current === activeConversationId) {
      skipNextLoadForIdRef.current = null;
      return;
    }

    const requestSeq = ++fetchSequenceRef.current;
    setLoadingMessages(true);

    assistantService
      .getConversation(activeConversationId)
      .then((detail) => {
        if (fetchSequenceRef.current === requestSeq) {
          setMessages(detail.messages || []);
        }
      })
      .catch((err) => {
        if (fetchSequenceRef.current === requestSeq) {
          toast({
            title: "Failed to load conversation",
            description: getErrorMessage(err),
            variant: "destructive",
          });
        }
      })
      .finally(() => {
        if (fetchSequenceRef.current === requestSeq) {
          setLoadingMessages(false);
        }
      });
  }, [activeConversationId, toast]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;

  const handleStartNewChat = () => {
    if (sending) return;
    setActiveConversationId(null);
    setMessages([]);
    setMobileHistoryOpen(false);
  };

  const handleSelectConversation = (conversationId: string) => {
    if (sending) return;
    setActiveConversationId(conversationId);
    setMobileHistoryOpen(false);
  };

  const openRenameDialog = (conv: AIConversationSummary) => {
    setRenameTarget(conv);
    setRenameTitle(conv.title);
  };

  const handleRenameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!renameTarget || renaming) return;

    const trimmed = renameTitle.trim();
    if (!trimmed) {
      toast({
        title: "Title required",
        description: "Please enter a conversation title.",
        variant: "destructive",
      });
      return;
    }

    setRenaming(true);
    try {
      const updated = await assistantService.renameConversation(renameTarget.id, trimmed);
      setConversations((prev) =>
        prev.map((c) => (c.id === updated.id ? { ...c, title: updated.title, updatedAt: updated.updatedAt } : c))
      );
      toast({
        title: "Chat renamed",
        description: `Renamed to "${updated.title}".`,
        variant: "success",
      });
      setRenameTarget(null);
    } catch (err) {
      toast({
        title: "Rename failed",
        description: getErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setRenaming(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;

    setDeleting(true);
    const targetId = deleteTarget.id;
    try {
      await assistantService.deleteConversation(targetId);
      const remaining = conversations.filter((c) => c.id !== targetId);
      setConversations(remaining);

      if (activeConversationIdRef.current === targetId) {
        if (remaining.length > 0) {
          setActiveConversationId(remaining[0].id);
        } else {
          setActiveConversationId(null);
          setMessages([]);
        }
      }

      toast({
        title: "Chat deleted",
        description: "The conversation was permanently removed.",
        variant: "default",
      });
      setDeleteTarget(null);
    } catch (err) {
      toast({
        title: "Delete failed",
        description: getErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const submitPrompt = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      toast({
        title: "Message too long",
        description: `Please keep your message under ${MAX_MESSAGE_LENGTH} characters.`,
        variant: "destructive",
      });
      return;
    }

    setSending(true);
    setInput("");

    let targetConversationId = activeConversationId;
    const optimisticId = `temp-${Date.now()}`;
    const optimisticUserMessage: AIMessage = {
      id: optimisticId,
      conversationId: targetConversationId || "pending",
      role: "USER",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUserMessage]);

    try {
      if (!targetConversationId) {
        const created = await assistantService.createConversation();
        targetConversationId = created.id;
        skipNextLoadForIdRef.current = created.id;
        setConversations((prev) => [created, ...prev]);
        setActiveConversationId(created.id);
      }

      const result = await assistantService.sendMessage(targetConversationId, trimmed);

      if (activeConversationIdRef.current === targetConversationId) {
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== optimisticId),
          result.userMessage,
          result.assistantMessage,
        ]);
      }

      setConversations((prev) => {
        const filtered = prev.filter((c) => c.id !== result.conversation.id);
        return [result.conversation, ...filtered];
      });
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setInput(trimmed);
      toast({
        title: "AI Assistant error",
        description: getErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitPrompt(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submitPrompt(input);
    }
  };

  const renderConversationList = (isMobile = false) => (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 p-4">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-indigo-600" />
          <span className="text-sm font-bold text-slate-900">Your Chats</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            disabled={sending}
            onClick={handleStartNewChat}
            className="h-8 rounded-xl bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            New Chat
          </Button>
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(false)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close chat history"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
        {loadingList ? (
          <div className="space-y-2 p-1">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs font-medium text-slate-500">No saved conversations yet.</p>
            <p className="mt-1 text-[11px] text-slate-400">
              Ask a question to start your first chat.
            </p>
          </div>
        ) : (
          conversations.map((conv) => {
            const isActive = conv.id === activeConversationId;
            return (
              <div
                key={conv.id}
                className={`group flex items-center gap-1 rounded-xl px-2.5 py-2 transition-colors ${
                  isActive
                    ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                    : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => handleSelectConversation(conv.id)}
                  className="min-w-0 flex-1 text-left disabled:opacity-60"
                >
                  <div className="truncate text-xs font-semibold">{conv.title}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-400">
                    <span>
                      {formatDistanceToNow(new Date(conv.updatedAt), { addSuffix: true })}
                    </span>
                    {conv._count?.messages !== undefined && (
                      <span>• {conv._count.messages} msgs</span>
                    )}
                  </div>
                </button>

                <div
                  className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                    isActive ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                  }`}
                >
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => openRenameDialog(conv)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-indigo-600 disabled:opacity-40"
                    title="Rename chat"
                    aria-label={`Rename ${conv.title}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => setDeleteTarget(conv)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-rose-600 disabled:opacity-40"
                    title="Delete chat"
                    aria-label={`Delete ${conv.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-8.5rem)] min-h-[540px] flex-col gap-4">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-md shadow-indigo-600/20">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
              ClassDirectory AI Assistant
            </h1>
            <p className="text-xs text-slate-500 sm:text-sm">
              Your personal study, coding, and ClassDirectory portal assistant
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setMobileHistoryOpen(true)}
            className="rounded-xl border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden"
          >
            <PanelLeftOpen className="mr-1.5 h-4 w-4" />
            Chats ({conversations.length})
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={sending}
            onClick={handleStartNewChat}
            className="rounded-xl bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Plus className="mr-1.5 h-4 w-4" />
            New Chat
          </Button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[290px_1fr]">
        {/* Desktop Conversation Sidebar */}
        <Card className="hidden min-h-0 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:flex lg:flex-col">
          {renderConversationList(false)}
        </Card>

        {/* Mobile History Drawer */}
        {mobileHistoryOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
              onClick={() => setMobileHistoryOpen(false)}
            />
            <div className="fixed inset-y-0 left-0 z-50 w-72 shadow-2xl">
              {renderConversationList(true)}
            </div>
          </div>
        )}

        {/* Active Chat Panel */}
        <Card className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          {/* Active Thread Subheader */}
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900">
                {activeConversation ? activeConversation.title : "New Conversation"}
              </p>
              <p className="text-[11px] text-slate-500">
                Private to {student?.name || "your account"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {activeConversation && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={sending}
                    onClick={() => openRenameDialog(activeConversation)}
                    className="h-8 rounded-lg border-slate-200 bg-white px-2.5 text-xs text-slate-600 hover:bg-slate-50"
                    title="Rename conversation"
                  >
                    <Pencil className="h-3.5 w-3.5 sm:mr-1" />
                    <span className="hidden sm:inline">Rename</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={sending}
                    onClick={() => setDeleteTarget(activeConversation)}
                    className="h-8 rounded-lg border-slate-200 bg-white px-2.5 text-xs text-rose-600 hover:border-rose-200 hover:bg-rose-50"
                    title="Delete conversation"
                  >
                    <Trash2 className="h-3.5 w-3.5 sm:mr-1" />
                    <span className="hidden sm:inline">Delete</span>
                  </Button>
                </>
              )}
              <span className="hidden rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 sm:inline-flex">
                Ready
              </span>
            </div>
          </div>

          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto bg-slate-50/40 p-4 sm:p-6">
            {loadingMessages ? (
              <div className="space-y-4">
                <Skeleton className="ml-auto h-14 w-2/3 rounded-2xl bg-slate-200/60" />
                <Skeleton className="h-24 w-3/4 rounded-2xl bg-slate-200/60" />
                <Skeleton className="ml-auto h-12 w-1/2 rounded-2xl bg-slate-200/60" />
              </div>
            ) : messages.length === 0 ? (
              <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center py-6 text-center">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/20">
                  <Sparkles className="h-7 w-7" />
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900 sm:text-xl">
                  Hi {student?.name?.split(" ")[0] || "there"}! How can I help today?
                </h2>
                <p className="mt-1.5 max-w-md text-xs text-slate-500 sm:text-sm">
                  Ask anything about your coursework, coding projects, study planning, or navigating ClassDirectory.
                </p>

                <div className="mt-6 grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-2">
                  {STARTER_PROMPTS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.title}
                        type="button"
                        disabled={sending}
                        onClick={() => void submitPrompt(item.prompt)}
                        className="group rounded-2xl border border-slate-200/90 bg-white p-3.5 transition-all hover:border-indigo-300 hover:bg-indigo-50/30 hover:shadow-xs disabled:opacity-50"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                            <Icon className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900">{item.title}</div>
                            <div className="text-[11px] text-slate-500">{item.subtitle}</div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-4">
                {messages.map((msg) => {
                  const isUser = msg.role === "USER";
                  return isUser ? (
                    <div key={msg.id} className="flex justify-end gap-2.5">
                      <div className="flex max-w-[85%] flex-col items-end">
                        <div className="mb-1 flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-500">You</span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <div className="whitespace-pre-wrap break-words rounded-2xl rounded-tr-xs bg-indigo-600 px-4 py-2.5 text-xs leading-relaxed text-white shadow-xs sm:text-sm">
                          {msg.content}
                        </div>
                      </div>
                      <Avatar className="mt-5 h-8 w-8 shrink-0 border border-indigo-200 bg-indigo-600">
                        <AvatarFallback className="bg-indigo-600 text-xs font-bold text-white">
                          {getInitials(student?.name)}
                        </AvatarFallback>
                      </Avatar>
                    </div>
                  ) : (
                    <div key={msg.id} className="flex justify-start gap-2.5">
                      <Avatar className="mt-5 h-8 w-8 shrink-0 border border-indigo-200 bg-indigo-50">
                        <AvatarFallback className="bg-transparent text-indigo-600">
                          <Sparkles className="h-4 w-4" />
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex max-w-[88%] flex-col items-start">
                        <div className="mb-1 flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-indigo-700">
                            ClassDirectory AI
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <div className="min-w-0 max-w-full rounded-2xl rounded-tl-xs border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
                          <AssistantMarkdown content={msg.content} />
                        </div>
                      </div>
                    </div>
                  );
                })}

                {sending && (
                  <div className="flex justify-start gap-2.5">
                    <Avatar className="mt-1 h-8 w-8 shrink-0 border border-indigo-200 bg-indigo-50">
                      <AvatarFallback className="bg-transparent text-indigo-600">
                        <Sparkles className="h-4 w-4" />
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex items-center gap-2 rounded-2xl rounded-tl-xs border border-slate-200/90 bg-white px-4 py-3 text-xs font-medium text-slate-600 shadow-xs">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                      Thinking...
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* Composer */}
          <form onSubmit={handleSubmit} className="border-t border-slate-100 bg-white p-3.5 sm:p-4">
            <div className="mx-auto max-w-3xl">
              <div className="flex items-end gap-2.5">
                <Textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask about studies, coding, or ClassDirectory features..."
                  maxLength={MAX_MESSAGE_LENGTH}
                  disabled={sending}
                  rows={2}
                  className="min-h-[52px] max-h-36 flex-1 resize-none rounded-xl border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:border-indigo-500 focus-visible:bg-white focus-visible:ring-indigo-500/20"
                />
                <Button
                  type="submit"
                  disabled={!input.trim() || sending}
                  className="h-11 shrink-0 rounded-xl bg-indigo-600 px-4 font-semibold text-white shadow-xs hover:bg-indigo-700"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      <span className="ml-1.5 hidden sm:inline">Send</span>
                    </>
                  )}
                </Button>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                <span>Press Enter to send, Shift+Enter for a new line</span>
                <span>
                  {input.length}/{MAX_MESSAGE_LENGTH}
                </span>
              </div>
            </div>
          </form>
        </Card>
      </div>

      {/* Rename Conversation Dialog */}
      <Dialog open={!!renameTarget} onOpenChange={(open) => !open && !renaming && setRenameTarget(null)}>
        <DialogContent className="rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold text-slate-900">
              Rename Conversation
            </DialogTitle>
            <DialogDescription className="text-slate-500">
              Give this chat a memorable title so you can easily find it later.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRenameSubmit} className="space-y-4">
            <Input
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              maxLength={MAX_TITLE_LENGTH}
              placeholder="e.g., Data Structures Exam Prep"
              autoFocus
              disabled={renaming}
              className="rounded-xl border-slate-200 bg-slate-50/60 text-slate-900 focus-visible:border-indigo-500 focus-visible:bg-white focus-visible:ring-indigo-500/20"
            />
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                disabled={renaming}
                onClick={() => setRenameTarget(null)}
                className="rounded-xl border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!renameTitle.trim() || renaming}
                className="rounded-xl bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {renaming ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                Save Title
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && !deleting && setDeleteTarget(null)}>
        <DialogContent className="rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold text-slate-900">
              Delete Conversation?
            </DialogTitle>
            <DialogDescription className="text-slate-500">
              This will permanently delete <span className="font-semibold text-slate-700">"{deleteTarget?.title}"</span> and all messages inside it. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="rounded-xl border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="rounded-xl bg-rose-600 text-white hover:bg-rose-700"
            >
              {deleting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Delete Chat
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default AIAssistant;
