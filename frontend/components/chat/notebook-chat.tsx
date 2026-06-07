'use client';

import { useState, useRef, useEffect } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { useDocumentExtract } from '@/hooks/use-document-extract';
import { useDocumentChat } from '@/hooks/use-document-chat';
import { useDocuments } from '@/hooks/use-documents';
import { useMessages } from '@/hooks/use-messages';
import { Upload, Send, FileText, Copy, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import NotebookNav from './notebook-nav';

export default function NotebookChat() {
  const { t } = useI18n();
  const { extract } = useDocumentExtract();
  const { chat } = useDocumentChat();
  const { documents, selectedDocument, addDocument, selectDocument } = useDocuments();
  const { messages, addUserMessage, addAssistantMessage } = useMessages();
  
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [ocrPanelOpen, setOcrPanelOpen] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Handle file upload and extract
  const handleFileUpload = async (file: File) => {
    setLoading(true);
    const doc = await extract(file);
    
    if (doc) {
      addDocument(doc);
      addAssistantMessage(`${t('document_processed')}: ${file.name}`);
    } else {
      addAssistantMessage(t('error_processing') || 'Error processing document');
    }
    
    setLoading(false);
  };

  // Handle chat message with VLM
  const handleSendMessage = async () => {
    if (!input.trim() || !selectedDocument) return;

    addUserMessage(input);
    const userInput = input;
    setInput('');
    setLoading(true);

    const response = await chat(
      userInput,
      selectedDocument.id
    );

    if (response) {
      addAssistantMessage(response);
    } else {
      addAssistantMessage(t('error_chat') || 'Error sending message');
    }

    setLoading(false);
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex flex-col h-screen bg-background text-foreground">
      {/* Top Navigation */}
      <NotebookNav />

      {/* Main Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Main Chat Area - Left */}
        <div className="flex-1 flex flex-col border-r border-border">
          {/* Document Tabs */}
          {documents.length > 0 && (
            <div className="flex gap-2 p-3 md:p-4 border-b border-border overflow-x-auto">
              {documents.map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => selectDocument(doc.id)}
                  className={`flex items-center gap-2 px-3 py-2 rounded border transition-all whitespace-nowrap text-sm ${
                    selectedDocument?.id === doc.id
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card border-border hover:border-foreground'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span className="truncate max-w-[150px]">{doc.name}</span>
                </button>
              ))}
            </div>
          )}

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4">
            {messages.length === 0 && !selectedDocument && (
              <div className="h-full flex items-center justify-center">
                <div className="text-center">
                  <FileText className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
                  <p className="text-lg font-semibold">{t('upload_document')}</p>
                  <p className="text-sm text-muted-foreground mt-2">{t('chat_with_docs')}</p>
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-xs md:max-w-md lg:max-w-lg px-4 py-2 rounded-lg ${
                    msg.role === 'user'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-card border border-border'
                  }`}
                >
                  <p className="text-sm md:text-base break-words">{msg.content}</p>
                  <div className="flex items-center gap-2 mt-2 justify-between">
                    <span className="text-xs opacity-70">{msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    {msg.role === 'assistant' && (
                      <button
                        onClick={() => handleCopy(msg.content, msg.id)}
                        className="opacity-50 hover:opacity-100 transition-opacity"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-4 h-4" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Area */}
          <div className="border-t border-border p-4 md:p-6 bg-card">
            <div className="flex gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf"
                onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0])}
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={loading}
                className="flex-shrink-0 p-2 rounded border border-border hover:bg-secondary transition-all disabled:opacity-50"
                title={t('attach_file')}
              >
                <Upload className="w-5 h-5" />
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSendMessage()}
                placeholder={t('message_placeholder')}
                disabled={!selectedDocument || loading}
                className="flex-1 px-4 py-2 rounded border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
              />
              <Button
                onClick={handleSendMessage}
                disabled={!selectedDocument || !input.trim() || loading}
                className="flex-shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                <Send className="w-5 h-5" />
              </Button>
            </div>
          </div>
        </div>

        {/* OCR Content Panel - Right */}
        {selectedDocument && (
          <div className={`hidden lg:flex flex-col border-l border-border bg-card transition-all ${ocrPanelOpen ? 'w-96' : 'w-0'}`}>
            {ocrPanelOpen && (
              <>
                {/* Header */}
                <div className="flex items-center justify-between p-4 border-b border-border">
                  <h2 className="font-semibold">{t('extracted_content')}</h2>
                  <button
                    onClick={() => setOcrPanelOpen(false)}
                    className="p-1 hover:bg-secondary rounded transition-all"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {/* Document Info */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-muted-foreground uppercase">{t('document_info')}</div>
                    <div className="space-y-1 text-sm">
                      <p><span className="font-semibold">{t('type')}:</span> {selectedDocument.documentType}</p>
                      <p><span className="font-semibold">{t('confidence')}:</span> {(selectedDocument.confidence * 100).toFixed(1)}%</p>
                      <p><span className="font-semibold">{t('file')}:</span> {selectedDocument.name}</p>
                    </div>
                  </div>

                  {/* Extracted Text */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-muted-foreground uppercase">{t('text_content')}</div>
                    <div className="bg-secondary/50 p-3 rounded text-sm whitespace-pre-wrap overflow-hidden max-h-48">
                      {selectedDocument.extractedText.slice(0, 500)}
                      {selectedDocument.extractedText.length > 500 && '...'}
                    </div>
                  </div>

                  {/* Metadata */}
                  {Object.keys(selectedDocument.metadata).length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-muted-foreground uppercase">{t('metadata')}</div>
                      <div className="text-xs space-y-1">
                        {Object.entries(selectedDocument.metadata).slice(0, 5).map(([key, value]) => (
                          <p key={key} className="truncate">
                            <span className="font-semibold">{key}:</span> {String(value).slice(0, 50)}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
