import { api } from "./api";
import { ApiEnvelope } from "@/types";

export type AIMessageRole = "USER" | "ASSISTANT";

export interface AIMessage {
  id: string;
  conversationId: string;
  role: AIMessageRole;
  content: string;
  createdAt: string;
}

export interface AIConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  _count?: {
    messages: number;
  };
}

export interface AIConversationDetail {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AIMessage[];
}

export interface SendAIMessageResult {
  conversation: AIConversationSummary;
  userMessage: AIMessage;
  assistantMessage: AIMessage;
}

export const assistantService = {
  listConversations: async (): Promise<AIConversationSummary[]> => {
    const { data } = await api.get<ApiEnvelope<AIConversationSummary[]>>("/ai/conversations");
    return data.data;
  },

  createConversation: async (title?: string): Promise<AIConversationSummary> => {
    const { data } = await api.post<ApiEnvelope<AIConversationSummary>>("/ai/conversations", {
      ...(title ? { title } : {}),
    });
    return data.data;
  },

  getConversation: async (conversationId: string): Promise<AIConversationDetail> => {
    const { data } = await api.get<ApiEnvelope<AIConversationDetail>>(
      `/ai/conversations/${conversationId}`
    );
    return data.data;
  },

  renameConversation: async (
    conversationId: string,
    title: string
  ): Promise<AIConversationSummary> => {
    const { data } = await api.patch<ApiEnvelope<AIConversationSummary>>(
      `/ai/conversations/${conversationId}`,
      { title }
    );
    return data.data;
  },

  deleteConversation: async (conversationId: string): Promise<void> => {
    await api.delete(`/ai/conversations/${conversationId}`);
  },

  sendMessage: async (
    conversationId: string,
    content: string
  ): Promise<SendAIMessageResult> => {
    const { data } = await api.post<ApiEnvelope<SendAIMessageResult>>(
      `/ai/conversations/${conversationId}/messages`,
      { content }
    );
    return data.data;
  },
};
