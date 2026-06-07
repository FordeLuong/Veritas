'use client';

import { useState, useRef, useEffect } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import ChatHeader from './chat-header';
import ChatMessages from './chat-messages';
import ChatInput from './chat-input';
import ChatSidebar from './chat-sidebar';

interface Message {
  id: string;
  type: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  documentId?: string;
}

interface ChatInterfaceProps {
  onProcessorModeChange: (mode: 'extract' | 'compare' | 'chat' | null) => void;
  onDocumentSelect: (docId: string) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}

export default function ChatInterface({
  onProcessorModeChange,
  onDocumentSelect,
  sidebarOpen,
  onToggleSidebar,
}: ChatInterfaceProps) {
  const { t, locale } = useI18n();
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      type: 'assistant',
      content: 'Hello! I\'m Veritas AI Assistant. How can I help you with document processing today?',
      timestamp: new Date(),
    },
  ]);
  const [inputValue, setInputValue] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = async (text: string, processorMode?: 'extract' | 'compare') => {
    if (!text.trim()) return;

    // Add user message
    const userMessage: Message = {
      id: Date.now().toString(),
      type: 'user',
      content: text,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputValue('');

    if (processorMode) {
      onProcessorModeChange(processorMode);
      return;
    }

    // Simulate AI response
    setLoading(true);
    setTimeout(() => {
      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        type: 'assistant',
        content: `I'll help you with that! You can use the Extract feature to process documents, Compare to analyze similarities, or continue chatting here.`,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, assistantMessage]);
      setLoading(false);
    }, 800);
  };

  return (
    <div className="flex h-full">
      {/* Sidebar */}
      <ChatSidebar
        open={sidebarOpen}
        onClose={() => onToggleSidebar()}
        onDocumentSelect={onDocumentSelect}
      />

      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <ChatHeader
          onToggleSidebar={onToggleSidebar}
          onExtractClick={() => onProcessorModeChange('extract')}
          onCompareClick={() => onProcessorModeChange('compare')}
        />

        <ChatMessages
          messages={messages}
          loading={loading}
          messagesEndRef={messagesEndRef}
        />

        <ChatInput
          value={inputValue}
          onChange={setInputValue}
          onSendMessage={handleSendMessage}
          loading={loading}
        />
      </div>
    </div>
  );
}
