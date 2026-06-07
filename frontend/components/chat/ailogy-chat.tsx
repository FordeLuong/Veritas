'use client';

import { useState, useRef, useEffect } from 'react';
import { 
  Plus, 
  MessageSquare, 
  Trash2, 
  Send, 
  User, 
  Bot,
  Paperclip,
  CheckCheck,
  ChevronRight,
  UserCircle2,
  Mic,
  MicOff,
  RotateCw
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { apiClient } from '@/lib/api/client';
import { RichTextRenderer } from './rich-text-renderer';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  citations?: any[];
}

interface AilogyChatProps {
  messages: Message[];
  onSendMessage: (content: string) => void;
  loading?: boolean;
  sessions?: any[];
  currentSessionId?: string;
  onSwitchSession?: (id: string) => void;
  onCreateSession?: () => void;
  onDeleteSession?: (id: string) => void;
}

export default function AilogyChat({ 
  messages, 
  onSendMessage, 
  loading,
  sessions = [],
  currentSessionId,
  onSwitchSession,
  onCreateSession,
  onDeleteSession
}: AilogyChatProps) {
  const [input, setInput] = useState('');
  const [isHistoryCollapsed, setIsHistoryCollapsed] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorder = useRef<MediaRecorder | null>(null);
  const audioChunks = useRef<Blob[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = () => {
    if (!input.trim() || loading) return;
    onSendMessage(input);
    setInput('');
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder.current = new MediaRecorder(stream);
      audioChunks.current = [];
      
      mediaRecorder.current.ondataavailable = (e) => {
        audioChunks.current.push(e.data);
      };
      
      mediaRecorder.current.onstop = async () => {
        const audioBlob = new Blob(audioChunks.current, { type: 'audio/wav' });
        const file = new File([audioBlob], "recording.wav", { type: 'audio/wav' });
        
        try {
          const result = await apiClient.transcribeAudio(file);
          if (result && result.text) {
             setInput(prev => prev ? `${prev} ${result.text}` : result.text);
          }
        } catch (err) {
          console.error("Audio transcription failed:", err);
        }
      };
      
      mediaRecorder.current.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Microphone access denied:", err);
    }
  };

  const stopRecording = () => {
    if (mediaRecorder.current && isRecording) {
      mediaRecorder.current.stop();
      setIsRecording(false);
      mediaRecorder.current.stream.getTracks().forEach(track => track.stop());
    }
  };

  const history = sessions;

  return (
    <div className="flex-1 flex overflow-hidden bg-background font-sans relative">
      {/* History Sidebar */}
      <aside className={cn(
        "hidden lg:flex bg-sidebar flex-col shrink-0 transition-pro relative overflow-hidden",
        isHistoryCollapsed ? "w-0 border-r-0 p-0" : "w-64 border-r border-border p-4"
      )} style={{ boxShadow: isHistoryCollapsed ? 'none' : 'var(--sidebar-shadow)' }}>
        <div className="px-4 mb-5 flex items-center justify-between whitespace-nowrap">
          <h2 className="text-[10px] font-black text-muted-foreground uppercase tracking-[0.2em] opacity-40">Lịch sử hội thoại</h2>
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={() => setIsHistoryCollapsed(true)}
            className="h-6 w-6 rounded-md hover:bg-muted/50 text-muted-foreground transition-pro"
          >
            <ChevronRight className="w-3 h-3 rotate-180" />
          </Button>
        </div>
        
        <div className="flex-1 space-y-0.5 overflow-y-auto custom-scrollbar px-3 whitespace-nowrap">
          {history.length === 0 ? (
            <div className="py-12 text-center rounded-lg bg-muted/20 border border-dashed border-border/50 flex flex-col items-center justify-center gap-3">
              <div className="w-8 h-8 bg-muted/40 rounded-lg flex items-center justify-center opacity-40">
                <MessageSquare className="w-4 h-4 text-muted-foreground" />
              </div>
              <p className="text-[10px] font-bold text-muted-foreground/40 uppercase tracking-widest">Trống</p>
            </div>
          ) : (
            history.map((item) => {
              const isActive = item.id === currentSessionId;
              return (
                <div 
                  key={item.id}
                  onClick={() => onSwitchSession?.(item.id)}
                  className={cn(
                    "group px-3 py-2.5 rounded-lg flex items-center justify-between cursor-pointer transition-all duration-200 relative",
                    isActive ? "bg-primary/5 text-primary border border-primary/20 scale-[0.98]" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                  )}
                  style={isActive ? { boxShadow: 'var(--shadow-inset)' } : {}}
                >
                  <div className="flex items-center gap-3 relative z-10">
                    <MessageSquare className={cn("w-4 h-4 transition-pro", isActive ? "text-primary" : "text-muted-foreground/40 subgroup-hover:text-primary")} />
                    <span className="text-sm font-bold tracking-tight truncate max-w-[140px]">{item.title || "Cuộc hội thoại mới"}</span>
                  </div>
                  <Button 
                    variant="ghost" 
                    size="icon" 
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSession?.(item.id);
                    }}
                    className="h-7 w-7 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-pro rounded-lg hover:bg-destructive/5 relative z-10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              );
            })
          )}
        </div>

        <div className="px-3 pt-4 border-t border-border/40 mt-4 whitespace-nowrap">
          <Button 
            variant="outline" 
            onClick={onCreateSession}
            className="w-full justify-center gap-3 rounded-xl btn-elite bg-primary hover:bg-primary/90 text-white h-12 transition-pro shadow-lg shadow-primary/20"
          >
            <Plus size={16} /> 
            <span>Hội thoại mới</span>
          </Button>
        </div>
      </aside>

      {/* Main Chat Window */}
      <div className="flex-1 flex flex-col overflow-hidden relative w-full translate-z-0 grid-background">
        <div className="absolute inset-0 bg-radial-gradient(circle at 50% 50%, transparent, var(--background)) pointer-events-none opacity-60 z-0" />
        {/* Toggle Button for Collapsed History */}
        {isHistoryCollapsed && (
          <Button 
            onClick={() => setIsHistoryCollapsed(false)}
            variant="ghost"
            size="icon"
            className="absolute left-4 top-4 z-40 h-8 w-8 rounded-lg bg-card/50 backdrop-blur-md border border-border shadow-surface hover:bg-card transition-pro group animate-fade-in"
          >
            <ChevronRight className="w-4 h-4 text-primary group-hover:scale-110" />
          </Button>
        )}
        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-6 md:p-10 space-y-8 custom-scrollbar">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-6 animate-slide-up">
              <div className="relative group">
                <div className="absolute -inset-6 bg-primary/10 rounded-full blur-2xl opacity-0 group-hover:opacity-100 transition-pro" />
                <div className="w-16 h-16 bg-card border border-border rounded-2xl flex items-center justify-center surface-elite relative z-10 transition-pro group-hover:scale-110">
                  <Bot className="w-8 h-8 text-primary" />
                </div>
              </div>
              <div className="space-y-2 relative z-10">
                <div className="flex items-center justify-center gap-2 mb-2">
                   <div className="w-6 h-[1px] bg-accent-warm/40" />
                   <span className="text-[9px] font-black text-accent-warm uppercase tracking-widest">AI Agent active</span>
                   <div className="w-6 h-[1px] bg-accent-warm/40" />
                </div>
                <h3 className="text-3xl md:text-4xl font-extrabold tracking-tight text-foreground uppercase font-serif">
                  Trợ Lý <em>Veritas AI</em>
                </h3>
                <p className="text-[10px] text-muted-foreground leading-relaxed font-bold uppercase tracking-widest opacity-60 px-4">
                  Hỗ trợ giải đáp các quy định pháp luật về đất đai và trích xuất dữ liệu hồ sơ chuyên sâu.
                </p>
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div 
                key={msg.id} 
                className={cn(
                  "flex items-start gap-4 animate-slide-up",
                  msg.role === 'user' ? "flex-row-reverse" : "flex-row"
                )}
              >
                <div className={cn(
                  "flex-shrink-0 w-9 h-9 rounded-xl flex items-center justify-center transition-pro relative overflow-hidden shadow-sm",
                  msg.role === 'user' ? "bg-primary" : "bg-card border border-border surface-raised"
                )}>
                   {msg.role === 'user' ? (
                     <>
                      <div className="absolute inset-0 bg-gradient-to-tr from-black/10 to-transparent" />
                      <User size={18} className="text-white relative z-10" />
                     </>
                   ) : (
                     <Bot size={18} className="text-primary" />
                   )}
                </div>
                <div className={cn(
                  "max-w-[80%] p-5 rounded-2xl text-sm leading-relaxed relative",
                  msg.role === 'user' 
                    ? "bg-primary text-white shadow-lg shadow-primary/10 overflow-hidden" 
                    : "bg-card/80 backdrop-blur-md text-foreground border border-border surface-elite"
                )}>
                  {msg.role === 'assistant' && (
                    <div className="flex items-center gap-2 mb-2 opacity-50">
                      <span className="text-[9px] font-black uppercase tracking-widest text-primary font-serif">Veritas Intelligence</span>
                    </div>
                  )}
                  <div className="max-w-none font-semibold leading-relaxed">
                    <RichTextRenderer 
                      content={msg.content} 
                      citations={msg.citations} 
                      className={msg.role === 'user' ? "text-white" : "text-foreground"}
                    />
                  </div>
                  {msg.role === 'assistant' && (
                    <div className="mt-5 pt-3 border-t border-border/40 flex gap-2">
                      <Button variant="ghost" size="sm" className="h-7 px-3 text-[9px] rounded-lg bg-background border border-border text-muted-foreground font-bold uppercase tracking-widest hover:text-primary transition-pro">
                         Xem nguồn trích dẫn
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <div className="p-6 md:p-10 pt-2 bg-transparent mt-auto relative z-20">
          <div className="max-w-4xl mx-auto w-full relative">
            {/* Ambient Glow behind input */}
            <div className="absolute -inset-4 bg-primary/5 rounded-[32px] blur-3xl pointer-events-none opacity-50" />
            
            <div className="bg-card/40 backdrop-blur-2xl border border-border/50 rounded-2xl p-2 shadow-2xl flex items-end gap-2 focus-within:border-primary/40 focus-within:ring-4 focus-within:ring-primary/5 transition-pro relative z-10 surface-elite"
                 style={{ boxShadow: 'var(--shadow-glow-lg), var(--shadow-elite)' }}>
              <div className="flex-1 px-4 self-center">
                <textarea 
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSend())}
                  placeholder="Đặt câu hỏi về thông tin hồ sơ..."
                  rows={1}
                  className="w-full bg-transparent border-none focus:ring-0 text-sm py-3 resize-none outline-none text-foreground font-semibold placeholder:text-muted-foreground/30 transition-pro"
                />
              </div>
              
              <div className="flex items-center gap-1.5 p-1">
                 <Button 
                   variant="ghost" 
                   size="icon" 
                   className={cn(
                      "rounded-xl h-10 w-10 transition-pro",
                      isRecording ? "text-destructive bg-destructive/10 animate-pulse" : "text-muted-foreground hover:text-primary hover:bg-primary/5"
                   )}
                   onClick={isRecording ? stopRecording : startRecording}
                 >
                   {isRecording ? <MicOff size={18} /> : <Mic size={18} />}
                 </Button>
                 <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-primary hover:bg-primary/5 rounded-xl h-10 w-10 transition-pro">
                   <Paperclip size={18} />
                 </Button>
                 <Button 
                  onClick={handleSend}
                  disabled={!input.trim() || loading}
                  size="icon" 
                  className="bg-primary hover:bg-primary/90 text-white rounded-xl h-10 w-10 shadow-lg shadow-primary/20 disabled:opacity-20 transition-pro ml-1"
                >
                  {loading ? <RotateCw size={16} className="animate-spin" /> : <Send size={16} />}
                </Button>
              </div>
            </div>
            
            <div className="flex items-center justify-center gap-5 mt-5 opacity-40">
               <span className="text-[9px] font-black text-muted-foreground uppercase tracking-[0.2em]">Veritas Digital Engine</span>
               <div className="w-1 h-1 bg-muted-foreground/30 rounded-full" />
               <span className="text-[9px] font-black text-muted-foreground uppercase tracking-[0.2em]">Security Protocol Active</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Badge({ children, variant, className }: any) {
  return (
    <span className={cn(
      "inline-flex items-center px-2 py-0.5 rounded text-xs font-medium",
      variant === "outline" ? "border border-border text-muted-foreground" : "bg-muted text-foreground",
      className
    )}>
      {children}
    </span>
  );
}
