import { Router } from "express";
import { body, param } from "express-validator";
import {
  listConversations,
  createConversation,
  getConversation,
  renameConversation,
  deleteConversation,
  sendMessage,
} from "../controllers/assistant.controller";
import { requireStudentAuth } from "../middleware/auth.middleware";
import { aiAssistantLimiter, aiMessageLimiter } from "../middleware/rateLimiter";
import { runValidation, sanitizeBody } from "../middleware/validate";

const router = Router();

const conversationIdValidation = [
  param("conversationId")
    .trim()
    .isLength({ min: 1, max: 64 })
    .withMessage("Invalid conversation ID"),
];

// All ClassDirectory AI Assistant endpoints require an authenticated student.
router.use(requireStudentAuth);
router.use(aiAssistantLimiter);

router.get("/conversations", listConversations);

router.post(
  "/conversations",
  sanitizeBody(["title"]),
  [
    body("title")
      .optional({ checkFalsy: true })
      .trim()
      .isLength({ min: 1, max: 100 })
      .withMessage("Title must be between 1 and 100 characters"),
  ],
  runValidation,
  createConversation
);

router.get(
  "/conversations/:conversationId",
  conversationIdValidation,
  runValidation,
  getConversation
);

router.patch(
  "/conversations/:conversationId",
  sanitizeBody(["title"]),
  [
    ...conversationIdValidation,
    body("title")
      .trim()
      .notEmpty()
      .withMessage("Conversation title is required")
      .isLength({ min: 1, max: 100 })
      .withMessage("Title must be between 1 and 100 characters"),
  ],
  runValidation,
  renameConversation
);

router.delete(
  "/conversations/:conversationId",
  conversationIdValidation,
  runValidation,
  deleteConversation
);

router.post(
  "/conversations/:conversationId/messages",
  aiMessageLimiter,
  [
    ...conversationIdValidation,
    body("content")
      .isString()
      .withMessage("Message content must be text")
      .trim()
      .notEmpty()
      .withMessage("Message content is required")
      .isLength({ min: 1, max: 2000 })
      .withMessage("Message must be under 2000 characters"),
  ],
  runValidation,
  sendMessage
);

export default router;
