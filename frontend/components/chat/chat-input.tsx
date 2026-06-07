'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Send, Paperclip } from 'lucide-react';
import { useRef } from 'react';

interface ChatInputProps {
  value: string;
  onChange: (value: string) => void;
  onSendMessage: (message: string) => void;
  loading: boolean;
}

export default function ChatInput({
  value,
  onChange,
  onSendMessage,
  loading,
}: ChatInputProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSend = () => {
    if (value.trim()) {
      onSendMessage(value);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="border-t border-slate-700/50 bg-slate-800/50 backdrop-blur-xl p-3 md:p-6">
      <div className="max-w-4xl mx-auto flex gap-2 md:gap-3">
        <button
          onClick={() => fileInputRef.current?.click()}
          className="flex-shrink-0 w-10 h-10 md:w-11 md:h-11 rounded-lg bg-slate-700/30 hover:bg-slate-700/50 text-slate-400 hover:text-cyan-400 transition-all flex items-center justify-center active:scale-95"
          title="Attach file"
        >
          <Paperclip className="w-4 md:w-5 h-4 md:h-5" />
        </button>

        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          accept="*"
          onChange={(e) => {
            // Handle file upload
            if (e.target.files?.[0]) {
              const fileName = e.target.files[0].name;
              onChange(`File attached: ${fileName}`);
            }
          }}
        />

        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask anything or upload documents..."
          className="bg-slate-700/30 border-slate-600/50 text-white placeholder:text-slate-500 focus:border-cyan-400/50 focus:ring-cyan-400/20"
          disabled={loading}
        />

        <Button
          onClick={handleSend}
          disabled={loading || !value.trim()}
          className="flex-shrink-0 bg-gradient-to-r from-cyan-500 to-purple-500 hover:shadow-lg hover:shadow-cyan-500/50 text-white disabled:opacity-50 active:scale-95 transition-transform"
          title="Send message"
        >
          <Send className="w-4 md:w-5 h-4 md:h-5" />
        </Button>
      </div>
    </div>
  );
}
