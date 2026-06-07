'use client';

import { useState, useEffect, useRef } from 'react';
import { 
  CloudUpload, 
  FolderOpen, 
  FileCheck, 
  Search, 
  History, 
  FileText,
  RotateCw,
  CheckCircle2,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  ExternalLink,
  MapPin,
  Users,
  Clock,
  ShieldCheck,
  Zap,
  Info,
  Settings2,
  Sparkles
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { apiClient } from '@/lib/api/client';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface AilogyDigitizeProps {
  onUpload: (file: File, options?: any) => Promise<string[] | void>;
  onSelectDoc: (id: string) => void;
  loading?: boolean;
}

export default function AilogyDigitize({ onUpload, onSelectDoc, loading }: AilogyDigitizeProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [processingDocs, setProcessingDocs] = useState<any[]>([]);
  const [stats, setStats] = useState({ total: 0, completed: 0, processing: 0 });
  const [recentDocs, setRecentDocs] = useState<any[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const pollIntervals = useRef<Record<string, any>>({});

  // AI Configuration & Thresholds State
  const [ocrEngine, setOcrEngine] = useState('hybrid');
  const [confidenceThreshold, setConfidenceThreshold] = useState(80);
  const [refineEnabled, setRefineEnabled] = useState(true);
  
  // Advanced Preprocessing Settings State
  const [useBlur, setUseBlur] = useState(false);
  const [blurKernel, setBlurKernel] = useState(3);
  const [useAdaptive, setUseAdaptive] = useState(false);
  const [adaptiveBlockSize, setAdaptiveBlockSize] = useState(11);
  const [adaptiveC, setAdaptiveC] = useState(2);
  const [useInvert, setUseInvert] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const showExtractionSettings = false;

  const steps = [
    { id: 1, title: 'Intake', icon: <CloudUpload className="w-4 h-4" />, active: true },
    { id: 2, title: 'AI Extraction', icon: <Zap className="w-4 h-4" />, active: false },
    { id: 3, title: 'Archives', icon: <ShieldCheck className="w-4 h-4" />, active: false }
  ];

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) {
      const options = {
        ocrEngine,
        confidenceThreshold,
        refine: refineEnabled,
        preprocess: true,
        use_blur: useBlur,
        blur_kernel: blurKernel,
        use_adaptive: useAdaptive,
        adaptive_block_size: adaptiveBlockSize,
        adaptive_c: adaptiveC,
        use_invert: useInvert,
      };
      const docIds = await onUpload(file, options);
      if (docIds && Array.isArray(docIds)) {
        // Delay processing: Just add to UI list as 'ready'
        setProcessingDocs(prev => [
          ...docIds.map(id => ({ id, status: 'ready', progress: 0, filename: file.name })),
          ...prev
        ]);
        refreshStats();
      }
    }
  };

  const handleImportFolder = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    try {
      const result = await apiClient.importFolder(files);
      if (result && Array.isArray(result.document_ids)) {
        // Delay processing: Just add to UI list as 'ready'
        setProcessingDocs(prev => [
          ...result.document_ids.map((id: string) => ({ id, status: 'ready', progress: 0, filename: 'Thư mục nhập' })),
          ...prev
        ]);
        refreshStats();
      }
    } catch (err) {
      console.error("Folder import failed:", err);
    }
  };

  const startPolling = (docIds: string[]) => {
    docIds.forEach(id => {
      if (pollIntervals.current[id]) return;
      const interval = setInterval(async () => {
        try {
          const statusResult = await apiClient.getDocumentStatus(id);
          if (statusResult.status === 'completed') {
            clearInterval(pollIntervals.current[id]);
            delete pollIntervals.current[id];
            const fullDoc = await apiClient.getDocument(id);
            setProcessingDocs(prev => prev.map(d => d.id === id ? { ...d, ...fullDoc, status: 'completed' } : d));
    refreshStats();
          } else if (statusResult.status === 'failed') {
            clearInterval(pollIntervals.current[id]);
            delete pollIntervals.current[id];
            setProcessingDocs(prev => prev.map(d => d.id === id ? { ...d, status: 'failed' } : d));
          } else {
            // Update intermediate progress
            setProcessingDocs(prev => prev.map(d => d.id === id ? { 
              ...d, 
              status: 'processing', 
              progress: statusResult.progress || 0 
            } : d));
          }
        } catch (e) {
          console.error("Polling error:", e);
        }
      }, 3000);
      pollIntervals.current[id] = interval;
      setProcessingDocs(prev => [{ id, status: 'processing', progress: 0, filename: 'Đang tải...' }, ...prev]);
    });
  };

  const handleProcessAll = () => {
    const readyIds = processingDocs
      .filter(d => d.status === 'ready')
      .map(d => d.id);
    
    if (readyIds.length > 0) {
      startPolling(readyIds);
      // Mark them as processing in UI immediately
      setProcessingDocs(prev => prev.map(d => 
        d.status === 'ready' ? { ...d, status: 'processing' } : d
      ));
    }
  };

  const refreshStats = async () => {
    try {
      const allDocs = (await apiClient.listAllDocuments()) as any;
      const recent = (await apiClient.listRecentDocuments(8)) as any;
      
      // Robust count logic to handle both object (with total field) and array responses
      // Fixing the 'Broken Logic' where server-side processing was ignored
      let totalCount = 0;
      let completedCount = 0;
      let processingServerCount = 0;

      if (Array.isArray(allDocs)) {
        completedCount = allDocs.filter((d: any) => d.status === 'completed' || !d.status).length;
        processingServerCount = allDocs.filter((d: any) => d.status === 'processing' || d.status === 'pending').length;
        totalCount = completedCount + processingServerCount;
      } else if (allDocs) {
        completedCount = allDocs.completed || 0;
        processingServerCount = allDocs.processing || 0;
        totalCount = completedCount + processingServerCount;
      }

      setStats({
        total: totalCount,
        completed: completedCount,
        processing: processingServerCount 
      });
      setRecentDocs(Array.isArray(recent) ? recent : (recent.items || recent.documents || []));
    } catch (err) {
      console.error("Failed to refresh stats:", err);
    }
  };

  const handleClearAll = () => {
    setProcessingDocs([]);
    Object.values(pollIntervals.current).forEach(clearInterval);
    pollIntervals.current = {};
  };

  const handleClearCompleted = () => {
    const stillProcessing = processingDocs.filter(d => d.status === 'processing');
    setProcessingDocs(stillProcessing);
    
    // Clear intervals for those that are no longer in processing
    const pendingIds = stillProcessing.map(d => d.id);
    Object.keys(pollIntervals.current).forEach(id => {
      if (!pendingIds.includes(id)) {
        clearInterval(pollIntervals.current[id]);
        delete pollIntervals.current[id];
      }
    });
  };

  useEffect(() => {
    const fetchInitialData = async () => {
      try {
        setIsInitialLoading(true);
        await refreshStats();
      } finally {
        setIsInitialLoading(false);
      }
    };
    fetchInitialData();
    return () => Object.values(pollIntervals.current).forEach(clearInterval);
  }, []);

  return (
    <div className="flex-1 flex flex-col h-full bg-background font-sans overflow-hidden relative">
      {/* Professional Dashboard Header */}
      <header className="h-14 shrink-0 border-b border-border flex items-center justify-between px-6 bg-card z-10 transition-pro" 
              style={{ boxShadow: 'var(--shadow-surface)' }}>
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center border border-primary/20 shadow-sm">
            <LayoutGrid className="w-4 h-4 text-primary" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-foreground leading-none font-serif">SỐ HÓA TÀI LIỆU</h1>
            <div className="flex items-center gap-2 mt-1">
              <div className="w-1.5 h-1.5 rounded-full bg-accent-warm animate-pulse" />
              <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-widest opacity-70">Digitization Pipeline</p>
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-2">
          {steps.map((step, idx) => (
            <div key={step.id} className="flex items-center gap-2">
              <div className={cn(
                "flex items-center gap-2 px-3 py-1.5 rounded-md transition-pro",
                step.active 
                  ? "bg-secondary text-foreground border border-border" 
                  : "bg-transparent text-muted-foreground/40"
              )}>
                <div className={cn(
                  "w-5 h-5 rounded flex items-center justify-center shrink-0 transition-pro",
                  step.active ? "bg-primary text-white" : "bg-muted"
                )}>
                  <div className="scale-75">{step.icon}</div>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-widest hidden lg:block">{step.title}</span>
              </div>
              {idx < steps.length - 1 && <ChevronRight className="w-3 h-3 text-border" />}
            </div>
          ))}
        </nav>
      </header>

      <div className="flex-1 overflow-y-auto custom-scrollbar">
        <main className="max-w-5xl mx-auto p-6 md:p-10 space-y-8">
          
          {/* Intake Surface (Upload Zone) */}
          <section>
            <div 
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                "relative flex flex-col items-center justify-center rounded-2xl border border-border/50 border-dashed transition-pro py-14 px-10 cursor-pointer overflow-hidden hero-pattern surface-inset group",
                isDragging && "bg-primary/5 border-primary/40 scale-[0.998]"
              )}
              onClick={() => document.getElementById('ailogy-file-input-elite')?.click()}
            >
              <div className="absolute inset-0 bg-radial-gradient(circle at 50% 50%, transparent, var(--background)) pointer-events-none opacity-40" />
              
              <div className="relative mb-8">
                <div className="absolute inset-0 bg-primary/20 rounded-2xl blur-2xl opacity-0 group-hover:opacity-100 transition-pro scale-150" />
                <div className="w-20 h-20 bg-card rounded-2xl flex items-center justify-center border border-border surface-elite transition-pro group-hover:transform group-hover:-translate-y-1 relative z-10">
                  <CloudUpload className={cn("w-10 h-10 text-primary transition-pro", loading && "animate-spin")} />
                </div>
                {!loading && (
                   <div className="absolute -top-1 -right-1 w-5 h-5 bg-primary rounded-full border-2 border-background flex items-center justify-center animate-slide-up shadow-lg z-20">
                      <Zap className="w-2.5 h-2.5 text-white fill-white" />
                   </div>
                )}
              </div>

              <div className="space-y-3 text-center mb-10 z-10">
                <div className="flex items-center justify-center gap-2 mb-2">
                   <div className="w-8 h-[1px] bg-accent-warm/40" />
                   <span className="text-[10px] font-black text-accent-warm uppercase tracking-widest">Entry Point</span>
                   <div className="w-8 h-[1px] bg-accent-warm/40" />
                </div>
                <h3 className="text-3xl md:text-4xl font-extrabold text-foreground tracking-tight uppercase font-serif">
                  Hệ thống tiếp nhận <em>Hồ sơ</em>
                </h3>
                <p className="text-muted-foreground text-[11px] max-w-sm font-bold uppercase tracking-widest leading-relaxed opacity-60 mx-auto">
                  Tải lên tài liệu PDF hoặc Hình ảnh. Hệ thống sẽ tự động trích xuất thông tin bằng công nghệ AI tiên tiến.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-5 w-full sm:w-auto relative z-10">
                <Button 
                  disabled={loading}
                  className="btn-elite bg-primary hover:bg-primary/90 text-white rounded-xl px-10 h-12 transition-pro flex items-center justify-center gap-2 font-bold text-[10px] uppercase tracking-widest shadow-glow font-sans border-none"
                >
                  <FileText className="w-4 h-4" /> Tải tệp lên
                </Button>
                <Button 
                  variant="outline"
                  disabled={loading}
                  onClick={(e) => { e.stopPropagation(); (document.getElementById('ailogy-folder-input-elite') as HTMLInputElement)?.click(); }}
                  className="surface-interactive rounded-xl px-10 h-12 font-bold border-border bg-card hover:bg-muted flex items-center justify-center gap-2 text-foreground transition-pro text-[10px] uppercase tracking-widest shadow-none font-sans"
                >
                  <FolderOpen className="w-4 h-4" /> Nhập thư mục
                </Button>
              </div>
            </div>
          </section>

          {/* AI Settings Section */}
          {showExtractionSettings && (
          <section className="bg-card border border-border/60 rounded-2xl p-6 shadow-sm space-y-6 relative overflow-hidden surface-elite">
            {/* Background Glow */}
            <div className="absolute top-0 right-0 w-[200px] h-[200px] bg-primary/5 rounded-full blur-[60px] pointer-events-none" />
            
            <div className="flex items-center justify-between border-b border-border/40 pb-4">
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-primary" />
                <h3 className="text-xs font-bold text-foreground uppercase tracking-wider font-serif">Cấu hình AI & Thông số trích xuất</h3>
              </div>
              <Badge variant="outline" className="text-[9px] font-black uppercase tracking-widest border-primary/20 text-primary bg-primary/5">
                Active Settings
              </Badge>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* OCR Engine Selection */}
              <div className="space-y-2">
                <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Động cơ OCR (OCR Engine)</Label>
                <Select value={ocrEngine} onValueChange={setOcrEngine}>
                  <SelectTrigger className="h-10 text-xs font-semibold bg-background border-border/80 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary">
                    <SelectValue placeholder="Chọn động cơ OCR" />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border rounded-xl">
                    <SelectItem value="hybrid">Hybrid (Khuyên dùng - Chính xác nhất)</SelectItem>
                    <SelectItem value="tesseract">Tesseract OCR (Cơ bản)</SelectItem>
                    <SelectItem value="paddleocr">PaddleOCR (Hiệu suất cao)</SelectItem>
                    <SelectItem value="easyocr">EasyOCR (Đa dụng)</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-muted-foreground leading-normal opacity-75">
                  Động cơ **Hybrid** kết hợp nhận diện thị giác VLM mang lại độ chính xác trích xuất cao nhất cho sổ đỏ.
                </p>
              </div>

              {/* Confidence Threshold */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Ngưỡng tin cậy (Confidence Threshold)</Label>
                  <span className="text-xs font-black text-primary font-mono">{confidenceThreshold}%</span>
                </div>
                <div className="pt-2">
                  <Slider
                    value={[confidenceThreshold]}
                    onValueChange={(val) => setConfidenceThreshold(val[0])}
                    min={0}
                    max={100}
                    step={5}
                    className="cursor-pointer"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground leading-normal opacity-75">
                  Các ký tự có độ tự tin nhận diện dưới **{confidenceThreshold}%** sẽ được đánh dấu đỏ để dễ soát xét.
                </p>
              </div>

              {/* AI Refine Switch */}
              <div className="flex flex-col justify-between p-4 bg-muted/20 border border-border/40 rounded-xl">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5 pr-2">
                    <Label htmlFor="refine-mode-digitize" className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5 cursor-pointer">
                      <Sparkles className="w-3.5 h-3.5 text-accent-warm" />
                      Tối ưu hóa bằng AI (AI Refine)
                    </Label>
                    <p className="text-[10px] text-muted-foreground leading-relaxed opacity-75">
                      Sử dụng mô hình ngôn ngữ lớn để tự động sửa lỗi chính tả và chuẩn hóa địa chỉ.
                    </p>
                  </div>
                  <Switch 
                    id="refine-mode-digitize" 
                    checked={refineEnabled} 
                    onCheckedChange={setRefineEnabled}
                  />
                </div>
              </div>
            </div>

            {/* Advanced Preprocessing Collapsible Toggle */}
            <div className="pt-2 border-t border-border/30">
              <Button 
                variant="ghost" 
                size="sm"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="text-xs text-muted-foreground hover:text-foreground font-bold uppercase tracking-wider flex items-center gap-1 p-0 h-auto hover:bg-transparent"
              >
                {showAdvanced ? <ChevronUp className="w-4 h-4 text-primary" /> : <ChevronDown className="w-4 h-4 text-primary" />}
                {showAdvanced ? "Ẩn tùy chỉnh tiền xử lý ảnh nâng cao" : "Hiển thị tùy chỉnh tiền xử lý ảnh nâng cao"}
              </Button>

              {showAdvanced && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-4 p-4 bg-muted/10 border border-border/20 rounded-xl animate-slide-up">
                  {/* Denoise Blur */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Switch id="digitize-use-blur" checked={useBlur} onCheckedChange={setUseBlur} className="scale-75 origin-left" />
                        <Label htmlFor="digitize-use-blur" className="text-xs font-bold text-foreground cursor-pointer uppercase tracking-wider">Khử nhiễu (Denoise / Blur)</Label>
                      </div>
                      {useBlur && <span className="text-xs font-mono font-bold text-primary">Kernel: {blurKernel}px</span>}
                    </div>
                    {useBlur && (
                      <div className="pt-2">
                        <Slider value={[blurKernel]} onValueChange={(val) => setBlurKernel(val[0])} min={3} max={15} step={2} />
                      </div>
                    )}
                    <p className="text-[10px] text-muted-foreground leading-normal opacity-75">
                      Làm mịn ảnh bằng Gaussian Blur để triệt tiêu nhiễu hạt trước khi OCR.
                    </p>
                  </div>

                  {/* Adaptive Threshold */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Switch id="digitize-use-adaptive" checked={useAdaptive} onCheckedChange={setUseAdaptive} className="scale-75 origin-left" />
                        <Label htmlFor="digitize-use-adaptive" className="text-xs font-bold text-foreground cursor-pointer uppercase tracking-wider">Ngưỡng thích ứng (Adaptive Threshold)</Label>
                      </div>
                    </div>
                    {useAdaptive && (
                      <div className="space-y-3 pt-2">
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] font-bold text-muted-foreground">
                            <span>Block Size: {adaptiveBlockSize}px</span>
                          </div>
                          <Slider value={[adaptiveBlockSize]} onValueChange={(val) => setAdaptiveBlockSize(val[0])} min={3} max={49} step={2} />
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] font-bold text-muted-foreground">
                            <span>Constant C: {adaptiveC}</span>
                          </div>
                          <Slider value={[adaptiveC]} onValueChange={(val) => setAdaptiveC(val[0])} min={1} max={20} step={1} />
                        </div>
                      </div>
                    )}
                    <p className="text-[10px] text-muted-foreground leading-normal opacity-75">
                      Phân ngưỡng thích ứng cục bộ để xử lý ảnh bị đổ bóng, ánh sáng không đều.
                    </p>
                  </div>

                  {/* Invert Colors */}
                  <div className="flex flex-col justify-between p-4 bg-background border border-border/40 rounded-xl h-fit">
                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label htmlFor="digitize-use-invert" className="text-xs font-bold text-foreground uppercase tracking-wider cursor-pointer">Đảo ngược màu (Invert Colors)</Label>
                        <p className="text-[10px] text-muted-foreground leading-relaxed opacity-75">
                          Đảo màu sáng/tối để xử lý các tài liệu chữ trắng nền đen hoặc quét phim âm bản.
                        </p>
                      </div>
                      <Switch id="digitize-use-invert" checked={useInvert} onCheckedChange={setUseInvert} />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
          )}

           <section className="flex flex-col md:flex-row items-center justify-between gap-4 p-4 bg-card/40 backdrop-blur-md rounded-2xl border border-border/40 shadow-sm surface-elite">
             <div className="grid grid-cols-3 gap-2 flex-1 w-full">
              {[
                { 
                  label: 'Tổng', 
                  value: stats.total + processingDocs.length, 
                  icon: <LayoutGrid className="w-4 h-4" />, 
                  color: 'text-muted-foreground', 
                  bg: 'bg-muted/10' 
                },
                { 
                  label: 'Xong', 
                  value: stats.completed, 
                  icon: <CheckCircle2 className="w-4 h-4" />, 
                  color: 'text-accent-green', 
                  bg: 'bg-accent-green/5' 
                },
                { 
                  label: 'Đang xử lý', 
                  value: stats.processing + processingDocs.filter(d => d.status === 'processing').length, 
                  icon: <RotateCw className="w-4 h-4" />, 
                  color: 'text-primary', 
                  bg: 'bg-primary/5' 
                },
              ].map((stat, idx) => (
                <div key={idx} className={cn("flex items-center gap-3 p-3 rounded-xl border border-border/20 transition-pro hover:bg-card/60 relative group", stat.bg)}>
                   <div className={cn("w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border border-border/10 shadow-inset", stat.color)}>
                      <div className={cn("scale-75", (stat.label === 'Đang xử lý' && (stats.processing > 0 || processingDocs.filter(d => d.status === 'processing').length > 0)) && "animate-spin")}>{stat.icon}</div>
                   </div>
                   <div>
                      <div className="text-[9px] font-black uppercase tracking-widest opacity-40 mb-1">{stat.label}</div>
                      <div className="text-xl font-bold font-serif leading-none">{stat.value}</div>
                   </div>
                </div>
              ))}
             </div>

             <div className="flex flex-wrap items-center gap-2 px-2">
                <Button 
                   variant="outline"
                   onClick={refreshStats}
                   className="h-10 w-10 p-0 rounded-xl border-border bg-card/50 hover:bg-muted transition-pro flex items-center justify-center"
                   title="Làm mới trạng thái"
                >
                   <RotateCw className="w-4 h-4" />
                </Button>
                <Button 
                   onClick={handleProcessAll}
                   disabled={processingDocs.filter(d => d.status === 'ready').length === 0}
                   className="btn-elite bg-primary hover:brightness-110 text-primary-foreground rounded-xl h-10 px-6 font-bold text-[10px] uppercase tracking-widest shadow-lg shadow-primary/20 border-none transition-pro"
                >
                   Xử lý tất cả ({processingDocs.filter(d => d.status === 'ready').length})
                </Button>
                
                <Button 
                   variant="ghost"
                   onClick={handleClearCompleted}
                   className="h-10 px-4 text-[10px] font-bold uppercase tracking-widest text-muted-foreground hover:text-foreground transition-pro"
                >
                   Xoá đã xong
                </Button>

                <Button 
                   variant="ghost"
                   onClick={handleClearAll}
                   className="h-10 px-4 text-[10px] font-bold uppercase tracking-widest text-red-500 hover:text-red-600 hover:bg-red-500/5 transition-pro"
                >
                   Xoá tất cả
                </Button>
             </div>
           </section>

          {/* Records Feed */}
          <section className="space-y-4 pb-20">
             <div className="flex items-center justify-between px-1">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-accent-warm animate-pulse" />
                        <span className="text-[10px] font-black text-accent-warm uppercase tracking-widest">
                          Ready for AI Extraction
                        </span>
                      </div>
                <div className="flex items-center gap-4">
                   <Button 
                      variant="ghost" 
                      size="sm"
                      onClick={() => setProcessingDocs(prev => prev.filter(d => d.status === 'processing'))}
                      className="h-7 px-2 text-[9px] font-bold uppercase tracking-widest text-muted-foreground hover:text-foreground transition-pro"
                   >
                     Dọn dẹp danh sách
                   </Button>
                </div>
             </div>

             {isInitialLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-20 bg-muted/20 border border-border rounded-lg animate-pulse" />
                  ))}
                </div>
             ) : (processingDocs.length > 0 || recentDocs.length > 0) ? (
                <div className="space-y-3">
                  {[
                    ...processingDocs.filter(p => !recentDocs.some(r => (r.doc_id || r.id) === (p.doc_id || p.id))),
                    ...recentDocs
                  ].map((doc, idx) => (
                    <EliteFileItem 
                      key={(doc.doc_id || doc.id) || idx} 
                      doc={doc} 
                      onSelect={() => onSelectDoc(doc.doc_id || doc.id)} 
                    />
                  ))}
                </div>
             ) : (
                <div className="flex flex-col items-center justify-center py-12 bg-background border border-border border-dashed rounded-xl">
                   <div className="w-12 h-12 bg-muted/40 rounded-md flex items-center justify-center mb-4 opacity-50">
                      <FileText className="w-6 h-6 text-muted-foreground" />
                   </div>
                   <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest">Không tìm thấy tài liệu nào trong hệ thống</p>
                </div>
             )}
          </section>
        </main>
      </div>

      <input 
        id="ailogy-folder-input-elite" 
        type="file" 
        {...({ webkitdirectory: "", directory: "" } as any)} 
        multiple 
        className="hidden" 
        onChange={handleImportFolder} 
      />
      <input id="ailogy-file-input-elite" type="file" className="hidden" onChange={async (e) => {
        const file = e.target.files?.[0];
        if (file) {
          const options = {
            ocrEngine,
            confidenceThreshold,
            refine: refineEnabled,
            preprocess: true,
            use_blur: useBlur,
            blur_kernel: blurKernel,
            use_adaptive: useAdaptive,
            adaptive_block_size: adaptiveBlockSize,
            adaptive_c: adaptiveC,
            use_invert: useInvert,
          };
          const docIds = await onUpload(file, options);
          if (docIds && Array.isArray(docIds)) {
            // Delay processing: Just add to UI list as 'ready'
            setProcessingDocs(prev => [
              ...docIds.map(id => ({ id, status: 'ready', progress: 0, filename: file.name })),
              ...prev
            ]);
            refreshStats();
          }
        }
      }} />
    </div>
  );
}

function EliteFileItem({ doc, onSelect }: { doc: any, onSelect: () => void }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const isCompleted = doc.status === 'completed' || !doc.status;
  const isReady = doc.status === 'ready';
  const isProcessing = doc.status === 'processing';
  const data = doc.extracted_data || {};

  return (
    <div className={cn(
      "group transition-all duration-300 rounded-lg overflow-hidden border border-transparent hover:border-border/60",
      isExpanded 
        ? "bg-muted/40 border-border shadow-inset scale-[0.99]" // Sunken when expanded
        : "bg-background/50 hover:bg-muted/20 hover:-translate-y-0.5 hover:shadow-md" // Raised on hover
    )}
    style={isExpanded ? { boxShadow: 'var(--shadow-inset)' } : {}}
    >
      <div className="p-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 flex-1 min-w-0">
          <div className={cn(
            "w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-all duration-200",
            isCompleted 
              ? "bg-accent-green/10 text-accent-green border border-accent-green/20" 
              : isReady
                ? "bg-muted/10 text-muted-foreground border border-border"
                : "bg-primary/10 text-primary border border-primary/20"
          )} style={{ boxShadow: 'var(--shadow-inset)' }}>
            <div className="scale-75">
              {isCompleted ? <FileCheck className="w-6 h-6" /> : isReady ? <Clock className="w-6 h-6 opacity-40" /> : <RotateCw className="w-6 h-6 animate-spin" />}
            </div>
          </div>
          
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <h4 className="text-sm font-bold text-foreground truncate max-w-[320px] font-sans tracking-tight">{doc.filename || "DRAFT_DOCUMENT"}</h4>
              {isCompleted ? (
                <span className="text-[9px] font-bold text-accent-green uppercase tracking-widest opacity-80">Hoàn tất</span>
              ) : isReady ? (
                <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest opacity-40">Chờ xử lý...</span>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-[9px] font-bold text-primary uppercase tracking-widest animate-pulse">
                    Đang quét... {doc.progress ? `${Math.round(doc.progress * 100)}%` : ""}
                  </span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 text-[10px] font-semibold text-muted-foreground opacity-60">
               <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {new Date().toLocaleTimeString('vi-VN', {hour: '2-digit', minute:'2-digit'})}</span>
               <div className="w-1 h-1 bg-border rounded-full" />
               <span>Precision Extraction</span>
            </div>
            {isProcessing && (
              <div className="w-full h-1 bg-primary/10 rounded-full mt-2 overflow-hidden relative">
                <div 
                  className="absolute inset-y-0 left-0 bg-primary transition-all duration-700 ease-in-out"
                  style={{ width: `${(doc.progress || 0) * 100}%` }}
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button 
            variant="ghost" 
            size="sm"
            onClick={() => setIsExpanded(!isExpanded)}
            className="h-8 px-3 text-[10px] font-bold uppercase transition-pro text-muted-foreground hover:text-foreground"
          >
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </Button>
          <Button 
            disabled={!isCompleted}
            onClick={onSelect}
            className="rounded h-8 px-4 bg-primary/10 hover:bg-primary/20 text-primary font-bold text-[10px] uppercase shadow-none transition-pro"
          >
            Mở ra <ExternalLink className="w-3 h-3 ml-2" />
          </Button>
        </div>
      </div>

      {isExpanded && (
        <div className="px-4 pb-6 pt-2 border-t border-border/50 bg-background/30 animate-slide-up transition-pro">
           <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
              {[
                { title: 'Chủ sở hữu', icon: <Users className="w-3.5 h-3.5" />, data: data.chu_so_huu, fields: [['Tên', 'ho_ten'], ['Địa chỉ', 'dia_chi_thuong_tru']] },
                { title: 'Thửa đất', icon: <MapPin className="w-3.5 h-3.5" />, data: data.thua_dat, fields: [['Số hiệu', 'thua_dat_so'], ['Diện tích', 'dien_tich_phap_ly']] },
                { title: 'Pháp lý', icon: <ShieldCheck className="w-3.5 h-3.5" />, data: data.thua_dat, fields: [['Tờ bản đồ', 'to_ban_do_so'], ['Mục đích', 'muc_dich_su_dung']] }
              ].map((section, idx) => (
                <div key={idx} className="space-y-3">
                  <div className="flex items-center gap-2 opacity-60">
                    {section.icon}
                    <span className="text-[10px] font-bold uppercase tracking-widest">{section.title}</span>
                  </div>
                  <div className="bg-card border border-border rounded-md p-4 space-y-3 surface-raised">
                    {section.fields.map(([label, key]) => (
                      <div key={key} className="space-y-1">
                        <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest opacity-50">{label}</p>
                        <p className="text-xs font-semibold text-foreground/90 leading-normal">
                          {section.data?.[key] || "-"}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
           </div>
        </div>
      )}
    </div>
  );
}
