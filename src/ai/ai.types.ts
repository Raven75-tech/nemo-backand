export interface AiMessageResponse {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  createdAt: string;
}

export interface AiChatResponse {
  conversationId: string;
  userMessage: AiMessageResponse;
  assistantMessage: AiMessageResponse;
}

export interface AiInsightsResponse {
  insights: string[];
}
