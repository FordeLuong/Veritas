'use client';

import { useState, useRef, useEffect } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { apiClient } from '@/lib/api/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { Slider } from '@/components/ui/slider';
import { AlertCircle, Send } from 'lucide-react';
import type { ChatMessage, VLMParams } from '@/lib/api/schemas';

export function ChatTab() {
  const { t, mounted } = useI18n();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [fileContext, setFileContext] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string>('');
  const [params, setParams] = useState<VLMParams>({
    temperature: 0.7,
    topP: 0.9,
    topK: 40,
  });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  if (!mounted) {
    return null;
  }

  const handleSendMessage = async () => {
    if (!input.trim()) return;

    const userMessage: ChatMessage = {
      role: 'user',
      content: input,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setError(null);

    try {
      setLoading(true);
      abortControllerRef.current = new AbortController();

      const response = await apiClient.chat(
        conversationId || "new",
        input,
        abortControllerRef.current.signal
      );

      if (response.success && response.message) {
        setConversationId(response.conversationId);
        const assistantMessage: ChatMessage = {
          role: 'assistant',
          content: response.message,
          timestamp: new Date(),
        };
        setMessages((prev) => [...prev, assistantMessage]);
      } else {
        setError(response.error || 'Failed to get response');
        // Remove user message on error
        setMessages((prev) => prev.slice(0, -1));
      }
    } catch (err) {
      if (err instanceof Error) {
        if (err.name !== 'AbortError') {
          setError(err.message);
        }
      }
      // Remove user message on error
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    setLoading(false);
  };

  return (
    <div className="space-y-6 flex flex-col h-[calc(100vh-200px)]">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-foreground">{t('chat.title')}</h2>
        <p className="text-sm text-muted-foreground mt-1">{t('chat.subtitle')}</p>
      </div>

      {/* Parameters Section */}
      <Card className="p-4 space-y-4">
        <h3 className="font-semibold text-foreground text-sm">{t('chat.parameters')}</h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Temperature */}
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              {t('chat.temperature')}: {params.temperature.toFixed(2)}
            </label>
            <Slider
              value={[params.temperature]}
              onValueChange={(value) =>
                setParams((prev) => ({ ...prev, temperature: value[0] }))
              }
              min={0}
              max={1}
              step={0.1}
              className="mt-2"
            />
          </div>

          {/* Top P */}
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              {t('chat.topP')}: {params.topP.toFixed(2)}
            </label>
            <Slider
              value={[params.topP]}
              onValueChange={(value) =>
                setParams((prev) => ({ ...prev, topP: value[0] }))
              }
              min={0}
              max={1}
              step={0.1}
              className="mt-2"
            />
          </div>

          {/* Top K */}
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              {t('chat.topK')}: {params.topK}
            </label>
            <Slider
              value={[params.topK]}
              onValueChange={(value) =>
                setParams((prev) => ({ ...prev, topK: value[0] }))
              }
              min={1}
              max={100}
              step={1}
              className="mt-2"
            />
          </div>
        </div>

        {/* File Context */}
        <div>
          <label className="text-xs font-medium text-muted-foreground mb-2 block">
            {t('chat.fileContext')}
          </label>
          <Textarea
            placeholder="Paste document context here..."
            value={fileContext}
            onChange={(e) => setFileContext(e.target.value)}
            className="min-h-20 resize-none text-sm"
            disabled={loading}
          />
        </div>
      </Card>

      {/* Messages Section */}
      <div className="flex-1 overflow-y-auto space-y-4 rounded-lg border border-border bg-card/50 p-4">
        {messages.length === 0 ? (
          <div className="flex items-center justify-center h-full text-center">
            <p className="text-sm text-muted-foreground">{t('chat.noMessages')}</p>
          </div>
        ) : (
          <>
            {messages.map((message, idx) => (
              <div key={idx} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-xs lg:max-w-md px-4 py-2 rounded-lg text-sm ${
                    message.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary text-secondary-foreground'
                  }`}
                >
                  {message.content}
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Error Display */}
      {error && (
        <Card className="p-3 border-destructive/50 bg-destructive/10">
          <div className="flex gap-2">
            <AlertCircle className="h-4 w-4 text-destructive flex-shrink-0 mt-0.5" />
            <p className="text-xs text-destructive">{error}</p>
          </div>
        </Card>
      )}

      {/* Input Section */}
      <div className="flex gap-2">
        <Input
          placeholder={t('chat.send')}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyPress={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !loading) {
              handleSendMessage();
            }
          }}
          disabled={loading}
          className="flex-1"
        />
        {loading ? (
          <Button
            onClick={handleCancel}
            variant="outline"
            size="icon"
          >
            <span className="text-xs">{t('common.cancel')}</span>
          </Button>
        ) : (
          <Button
            onClick={handleSendMessage}
            disabled={!input.trim() || loading}
            size="icon"
          >
            <Send className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
