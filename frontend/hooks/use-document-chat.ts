'use client';

import { useState, useCallback } from 'react';
import { apiClient } from '@/lib/api/client';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
}

export interface ChatOptions {
  temperature?: number;
  topP?: number;
  topK?: number;
}

export function useDocumentChat(options: ChatOptions = {}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chat = useCallback(
    async (
      message: string,
      documentId: string
    ): Promise<string | null> => {
      setLoading(true);
      setError(null);

      try {
        const response = await apiClient.chat(message, documentId);

        const text =
          response?.message ||
          (response as any)?.response ||
          (response as any)?.answer ||
          (response as any)?.content ||
          (response as any)?.data?.message ||
          (response as any)?.data?.response ||
          (response as any)?.data?.answer;

        if (text) {
          return text;
        } else {
          setError('Failed to get response from AI');
          return null;
        }
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Unknown error occurred';
        setError(errorMsg);
        console.error('[useDocumentChat]', errorMsg);
        return null;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const fetchHistory = useCallback(
    async (documentId: string): Promise<ChatMessage[]> => {
      setLoading(true);
      setError(null);
      try {
        const response = await apiClient.getChatHistory(documentId);
        if (response && response.history) {
          // Map Gemini format { role, parts: [{ text }] } to ChatMessage
          return response.history.map((item: any, index: number) => ({
            id: `hist-${index}`,
            role: item.role === 'model' ? 'assistant' : 'user',
            content: item.parts[0]?.text || '',
            timestamp: new Date(),
          }));
        }
        return [];
      } catch (err) {
        console.error('[useDocumentChat] Fetch History Error:', err);
        return [];
      } finally {
        setLoading(false);
      }
    },
    []
  );
  
  return { chat, fetchHistory, loading, error };
}
