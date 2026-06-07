'use client';

import { useState, useCallback } from 'react';

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  citations?: any[];
}

export function useMessages() {
  const [messages, setMessages] = useState<Message[]>([]);

  const addMessage = useCallback(
    (role: 'user' | 'assistant', content: string, citations?: any[]): Message => {
      const message: Message = {
        // Robust unique ID to prevent React key collisions (Date.now() can collide on rapid updates)
        id: `${Date.now()}-${Math.random().toString(36).substring(2, 11)}`,
        role,
        content,
        timestamp: new Date(),
        citations,
      };

      setMessages((prev) => [...prev, message]);
      return message;
    },
    []
  );

  const addUserMessage = useCallback(
    (content: string): Message => {
      return addMessage('user', content);
    },
    [addMessage]
  );

  const addAssistantMessage = useCallback(
    (content: string, citations?: any[]): Message => {
      return addMessage('assistant', content, citations);
    },
    [addMessage]
  );

  const clear = useCallback(() => {
    setMessages([]);
  }, []);

  const removeMessage = useCallback((messageId: string) => {
    setMessages((prev) => prev.filter((msg) => msg.id !== messageId));
  }, []);

  const updateMessage = useCallback((messageId: string, content: string) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId ? { ...msg, content } : msg
      )
    );
  }, []);

  return {
    messages,
    addMessage,
    addUserMessage,
    addAssistantMessage,
    clear,
    removeMessage,
    updateMessage,
    isEmpty: messages.length === 0,
    count: messages.length,
  };
}
