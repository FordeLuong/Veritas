'use client';

import { Spinner } from '@/components/ui/spinner';
import { Copy, Check } from 'lucide-react';
import { useState, useEffect } from 'react';

interface Message {
  id: string;
  type: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  documentId?: string;
}

interface ChatMessagesProps {
  messages: Message[];
  loading: boolean;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
}

// Consistent timestamp formatter - always uses HH:MM format
function formatTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export default function ChatMessages({
  messages,
  loading,
  messagesEndRef,
}: ChatMessagesProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  // Ensure client-side rendering for proper timestamp display
  useEffect(() => {
    setMounted(true);
  }, []);

  const handleCopy = (id: string, content: string) => {
    navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex-1 overflow-y-auto p-3 md:p-6 space-y-3 md:space-y-4 scroll-smooth">
      {messages.map((message) => (
        <div
          key={message.id}
          className={`flex ${message.type === 'user' ? 'justify-end' : 'justify-start'} animate-in fade-in-50 duration-300`}
        >
          <div
            className={`max-w-[90%] sm:max-w-[85%] md:max-w-2xl ${
              message.type === 'user'
                ? 'bg-gradient-to-r from-cyan-500 to-purple-500 text-white rounded-2xl rounded-tr-sm'
                : 'bg-slate-700/30 text-slate-100 rounded-2xl rounded-tl-sm border border-slate-700/50'
            } p-3 md:p-4`}
          >
            <p className="text-sm md:text-base leading-relaxed">{message.content}</p>

            {message.type === 'assistant' && mounted && (
              <div className="flex items-center gap-2 mt-3 pt-3 border-t border-slate-600/30">
                <span className="text-xs text-slate-400">
                  {formatTime(message.timestamp)}
                </span>
                <button
                  onClick={() => handleCopy(message.id, message.content)}
                  className="ml-auto text-slate-400 hover:text-cyan-400 transition-colors"
                >
                  {copiedId === message.id ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      ))}

      {loading && (
        <div className="flex justify-start">
          <div className="bg-slate-700/30 text-slate-100 rounded-2xl rounded-tl-sm border border-slate-700/50 p-4 flex items-center gap-2">
            <Spinner className="w-4 h-4" />
            <span className="text-sm text-slate-400">Assistant is thinking...</span>
          </div>
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );
}
