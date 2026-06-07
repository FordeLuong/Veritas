'use client';

import { useState } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { 
  Settings2, 
  Cpu, 
  Sparkles, 
  SlidersHorizontal, 
  X, 
  CheckCircle,
  Undo2,
  HelpCircle,
  FileCheck
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from 'sonner';

interface OcrSettingsPanelProps {
  ocrEngine: string;
  setOcrEngine: (engine: string) => void;
  confidenceThreshold: number;
  setConfidenceThreshold: (val: number) => void;
  useBlur: boolean;
  setUseBlur: (val: boolean) => void;
  blurKernel: number;
  setBlurKernel: (val: number) => void;
  useAdaptive: boolean;
  setUseAdaptive: (val: boolean) => void;
  adaptiveBlockSize: number;
  setAdaptiveBlockSize: (val: number) => void;
  adaptiveC: number;
  setAdaptiveC: (val: number) => void;
  useInvert: boolean;
  setUseInvert: (val: boolean) => void;
  onClose: () => void;
}

export default function OcrSettingsPanel({
  ocrEngine,
  setOcrEngine,
  confidenceThreshold,
  setConfidenceThreshold,
  useBlur,
  setUseBlur,
  blurKernel,
  setBlurKernel,
  useAdaptive,
  setUseAdaptive,
  adaptiveBlockSize,
  setAdaptiveBlockSize,
  adaptiveC,
  setAdaptiveC,
  useInvert,
  setUseInvert,
  onClose,
}: OcrSettingsPanelProps) {
  const { locale } = useI18n();
  const isVi = locale === 'vi';
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    setIsSaving(true);
    localStorage.setItem('ocr_config_engine', ocrEngine);
    localStorage.setItem('ocr_config_threshold', String(confidenceThreshold));
    localStorage.setItem('ocr_config_use_blur', String(useBlur));
    localStorage.setItem('ocr_config_blur_kernel', String(blurKernel));
    localStorage.setItem('ocr_config_use_adaptive', String(useAdaptive));
    localStorage.setItem('ocr_config_adaptive_block_size', String(adaptiveBlockSize));
    localStorage.setItem('ocr_config_adaptive_c', String(adaptiveC));
    localStorage.setItem('ocr_config_use_invert', String(useInvert));
    
    await new Promise((resolve) => setTimeout(resolve, 800));
    setIsSaving(false);
    toast.success(
      isVi 
        ? "Đã cập nhật cấu hình hệ thống OCR thành công!" 
        : "OCR system configuration updated successfully!"
    );
  };

  const handleReset = () => {
    setOcrEngine('hybrid');
    setConfidenceThreshold(80);
    setUseBlur(false);
    setBlurKernel(3);
    setUseAdaptive(true);
    setAdaptiveBlockSize(11);
    setAdaptiveC(2);
    setUseInvert(false);
    toast.info(
      isVi 
        ? "Đã đặt lại cấu hình OCR về mặc định." 
        : "OCR configurations reset to defaults."
    );
  };

  return (
    <div className="flex-1 flex flex-col h-full w-full bg-background overflow-hidden relative">
      {/* Header */}
      <header className="h-20 shrink-0 border-b border-border flex items-center justify-between px-8 bg-card/50 backdrop-blur-md z-10">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center border border-primary/20 shadow-inner">
            <Cpu className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-base md:text-xl font-black text-foreground tracking-wider uppercase font-serif">
              {isVi ? 'CẤU HÌNH HỆ THỐNG OCR' : 'OCR SYSTEM CONFIGURATION'}
            </h1>
            <p className="text-xs text-muted-foreground font-semibold uppercase tracking-widest opacity-85 mt-1">
              {isVi 
                ? 'Công cụ nhận diện ký tự & Chuỗi xử lý tiền xử lý hình ảnh nâng cao' 
                : 'OCR Engine & Advanced Image Preprocessing Pipeline'}
            </p>
          </div>
        </div>

        <Button 
          variant="ghost" 
          size="icon" 
          onClick={onClose}
          className="h-10 w-10 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted"
        >
          <X className="w-5 h-5" />
        </Button>
      </header>

      {/* Main Form content */}
      <div className="flex-1 overflow-y-auto p-8 md:p-12 space-y-10 custom-scrollbar">
        <div className="w-full space-y-10">
          
          {/* Section 1: Engine & General Threshold */}
          <section className="bg-card border border-border/60 rounded-3xl p-8 shadow-sm relative overflow-hidden surface-elite">
            <div className="absolute top-0 right-0 w-[200px] h-[200px] bg-primary/5 rounded-full blur-[60px] pointer-events-none" />
            
            <div className="flex items-center gap-3 border-b border-border/40 pb-5 mb-8">
              <SlidersHorizontal className="w-5 h-5 text-primary" />
              <h3 className="text-sm md:text-base font-black text-foreground uppercase tracking-wider font-serif">
                {isVi ? 'THÔNG SỐ NHẬN DIỆN CƠ BẢN' : 'CORE RECOGNITION PARAMETERS'}
              </h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
              {/* OCR Engine Selection */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-sm md:text-base font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                    {isVi ? 'Động cơ OCR chính (OCR Engine)' : 'Primary OCR Engine'}
                  </Label>
                  <Badge variant="outline" className="text-xs font-black tracking-widest uppercase px-3 py-1 bg-primary/5 text-primary border-primary/30">Active</Badge>
                </div>
                <Select value={ocrEngine} onValueChange={setOcrEngine}>
                  <SelectTrigger className="h-12 text-sm md:text-base font-semibold bg-background border-border rounded-2xl px-4">
                    <SelectValue placeholder={isVi ? "Chọn động cơ OCR" : "Select OCR Engine"} />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border rounded-2xl">
                    <SelectItem value="hybrid" className="text-sm md:text-base p-3">
                      {isVi ? 'Veritas Hybrid (Khuyên dùng - Độ chính xác cao nhất)' : 'Veritas Hybrid (Recommended - Ultra Precision)'}
                    </SelectItem>
                    <SelectItem value="tesseract" className="text-sm md:text-base p-3">
                      {isVi ? 'Tesseract OCR Engine (Cơ bản - Tốc độ cao)' : 'Tesseract OCR Engine (Baseline - High Speed)'}
                    </SelectItem>
                    <SelectItem value="paddleocr" className="text-sm md:text-base p-3">
                      {isVi ? 'PaddleOCR (Nhận diện bảng biểu tốt)' : 'PaddleOCR (Optimized for Tables/Grids)'}
                    </SelectItem>
                    <SelectItem value="easyocr" className="text-sm md:text-base p-3">
                      {isVi ? 'EasyOCR Baseline (Phù hợp chữ in thường)' : 'EasyOCR Baseline (Balanced for Regular Fonts)'}
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs md:text-sm text-muted-foreground leading-relaxed opacity-80 pt-1">
                  {isVi 
                    ? 'Hệ thống **Veritas Hybrid** tích hợp trí tuệ nhân tạo VLM để tự động đối chiếu, sửa đổi các ký tự mờ và tăng cường chất lượng văn bản thô bóc tách.'
                    : 'The **Veritas Hybrid** engine coordinates VLM intelligence alongside standard OCR detectors to correct blurred letters and reconstruct nested layouts.'}
                </p>
              </div>

              {/* Confidence Threshold */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Label className="text-sm md:text-base font-bold text-muted-foreground uppercase tracking-wider">
                    {isVi ? 'Ngưỡng tin cậy cảnh báo (Confidence Threshold)' : 'Confidence Threshold Alert'}
                  </Label>
                  <span className="text-sm md:text-lg font-black text-primary font-mono bg-primary/5 px-3 py-1 rounded-lg">{confidenceThreshold}%</span>
                </div>
                <div className="pt-3">
                  <Slider
                    value={[confidenceThreshold]}
                    onValueChange={(val) => setConfidenceThreshold(val[0])}
                    min={0}
                    max={100}
                    step={5}
                    className="cursor-pointer py-2"
                  />
                </div>
                <p className="text-xs md:text-sm text-muted-foreground leading-relaxed opacity-80 pt-1">
                  {isVi 
                    ? `Khi thực hiện bóc tách, bất kỳ trường dữ liệu nào có độ tự tin nhận diện trung bình dưới **${confidenceThreshold}%** sẽ hiển thị cảnh báo đỏ trực quan.`
                    : `During data extraction, any fields carrying recognition confidence levels lower than **${confidenceThreshold}%** will display an warning badge.`}
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Advanced Preprocessing filters */}
          <section className="bg-card border border-border/60 rounded-3xl p-8 shadow-sm relative overflow-hidden surface-elite">
            <div className="flex items-center gap-3 border-b border-border/40 pb-5 mb-8">
              <Sparkles className="w-5 h-5 text-accent-warm" />
              <h3 className="text-sm md:text-base font-black text-foreground uppercase tracking-wider font-serif">
                {isVi ? 'TIỀN XỬ LÝ ẢNH NÂNG CAO (IMAGE PREPROCESSING PIPELINE)' : 'ADVANCED IMAGE PREPROCESSING PIPELINE'}
              </h3>
            </div>

            <div className="space-y-10">
              
              {/* Filter 1: Blur Kernel */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start pb-8 border-b border-border/30">
                <div className="space-y-2">
                  <div className="flex items-center gap-3">
                    <Switch id="blur-filter" checked={useBlur} onCheckedChange={setUseBlur} className="scale-100 origin-left cursor-pointer" />
                    <Label htmlFor="blur-filter" className="text-sm md:text-base font-black text-foreground cursor-pointer uppercase tracking-wider">
                      {isVi ? 'Khử nhiễu ảnh (Gaussian Blur)' : 'Denoise Filters (Gaussian Blur)'}
                    </Label>
                  </div>
                  <p className="text-xs md:text-sm text-muted-foreground leading-relaxed opacity-80 pl-1">
                    {isVi 
                      ? 'Lọc mịn hình ảnh bằng bộ lọc Gaussian Blur để triệt tiêu các vết xước giấy, vết bẩn bám trên bản quét cũ.'
                      : 'Smooths and filters scan textures using a Gaussian kernel to suppress background noises, scan stains, and paper folds.'}
                  </p>
                </div>

                <div className="lg:col-span-2 space-y-3 pt-2">
                  {useBlur ? (
                    <div className="space-y-3 animate-slide-up bg-muted/10 p-5 rounded-2xl border border-border/40">
                      <div className="flex justify-between text-xs md:text-sm font-black text-primary">
                        <span>{isVi ? 'Kích thước hạt mờ (Gaussian Blur Kernel Size):' : 'Gaussian Blur Kernel Size:'}</span>
                        <span className="font-mono bg-primary/10 px-2 py-0.5 rounded text-sm">{blurKernel} x {blurKernel} px</span>
                      </div>
                      <div className="py-2">
                        <Slider value={[blurKernel]} onValueChange={(val) => setBlurKernel(val[0])} min={3} max={15} step={2} className="cursor-pointer" />
                      </div>
                    </div>
                  ) : (
                    <div className="h-14 flex items-center text-xs md:text-sm text-muted-foreground bg-muted/15 border border-dashed border-border/50 rounded-2xl px-6 italic opacity-75">
                      {isVi 
                        ? 'Bật bộ lọc khử nhiễu để điều chỉnh thông số kích thước hạt mịn.'
                        : 'Enable denoise filter to adjust smoothing kernel diameters.'}
                    </div>
                  )}
                </div>
              </div>

              {/* Filter 2: Adaptive Thresholding */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start pb-8 border-b border-border/30">
                <div className="space-y-2">
                  <div className="flex items-center gap-3">
                    <Switch id="adaptive-filter" checked={useAdaptive} onCheckedChange={setUseAdaptive} className="scale-100 origin-left cursor-pointer" />
                    <Label htmlFor="adaptive-filter" className="text-sm md:text-base font-black text-foreground cursor-pointer uppercase tracking-wider">
                      {isVi ? 'Ngưỡng thích ứng (Adaptive Threshold)' : 'Adaptive Thresholding'}
                    </Label>
                  </div>
                  <p className="text-xs md:text-sm text-muted-foreground leading-relaxed opacity-80 pl-1">
                    {isVi 
                      ? 'Chuyển đổi ảnh sang dạng nhị phân đen-trắng cục bộ. Cực kỳ hiệu quả khi xử lý tài liệu bị loang màu hoặc bóng mờ loang lổ.'
                      : 'Converts document textures to high-contrast binary structures locally. Highly effective for paper sheets bearing intense shadows or yellowed stains.'}
                  </p>
                </div>

                <div className="lg:col-span-2 space-y-6 pt-2">
                  {useAdaptive ? (
                    <div className="space-y-5 animate-slide-up bg-muted/10 p-6 rounded-2xl border border-border/40">
                      <div className="space-y-3">
                        <div className="flex justify-between text-xs md:text-sm font-black text-primary">
                          <span>{isVi ? 'Kích thước khối quét cục bộ (Block Size):' : 'Scanning Block Size:'}</span>
                          <span className="font-mono bg-primary/10 px-2 py-0.5 rounded text-sm">{adaptiveBlockSize} px</span>
                        </div>
                        <div className="py-1">
                          <Slider value={[adaptiveBlockSize]} onValueChange={(val) => setAdaptiveBlockSize(val[0])} min={3} max={49} step={2} className="cursor-pointer" />
                        </div>
                        <p className="text-[11px] md:text-xs text-muted-foreground">
                          {isVi 
                            ? 'Xác định kích thước vùng lân cận pixel để quét tính giá trị phân ngưỡng cục bộ.'
                            : 'Specifies the pixel block width utilized to compute localized threshold limits.'}
                        </p>
                      </div>

                      <div className="space-y-3 pt-2">
                        <div className="flex justify-between text-xs md:text-sm font-black text-primary">
                          <span>{isVi ? 'Hằng số trừ sai lệch (Constant C):' : 'Subtraction Constant C:'}</span>
                          <span className="font-mono bg-primary/10 px-2 py-0.5 rounded text-sm">{adaptiveC}</span>
                        </div>
                        <div className="py-1">
                          <Slider value={[adaptiveC]} onValueChange={(val) => setAdaptiveC(val[0])} min={1} max={20} step={1} className="cursor-pointer" />
                        </div>
                        <p className="text-[11px] md:text-xs text-muted-foreground">
                          {isVi 
                            ? 'Trừ bớt sai số từ trung bình cục bộ nhằm nâng cao độ tương phản nền giấy.'
                            : 'Subtracted constant value from localized means to raise background contrast levels.'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="h-14 flex items-center text-xs md:text-sm text-muted-foreground bg-muted/15 border border-dashed border-border/50 rounded-2xl px-6 italic opacity-75">
                      {isVi 
                        ? 'Bật bộ lọc phân ngưỡng thích ứng để cấu hình chi tiết kích thước vùng quét.'
                        : 'Enable adaptive threshold to configure scanning blocks and math parameters.'}
                    </div>
                  )}
                </div>
              </div>

              {/* Filter 3: Invert Colors */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                <div className="space-y-2">
                  <div className="flex items-center gap-3">
                    <Switch id="invert-filter" checked={useInvert} onCheckedChange={setUseInvert} className="scale-100 origin-left cursor-pointer" />
                    <Label htmlFor="invert-filter" className="text-sm md:text-base font-black text-foreground cursor-pointer uppercase tracking-wider">
                      {isVi ? 'Đảo ngược màu sắc (Invert Colors)' : 'Color Inversion (Invert Colors)'}
                    </Label>
                  </div>
                  <p className="text-xs md:text-sm text-muted-foreground leading-relaxed opacity-80 pl-1">
                    {isVi 
                      ? 'Đảo màu đen thành trắng và ngược lại. Thích hợp cho ảnh chụp âm bản, giấy in lỗi hoặc chữ màu sáng trên nền tối.'
                      : 'Swaps color spaces (dark to white and vice-versa). Handy for negative film scans, dark backgrounds, or glowing highlights.'}
                  </p>
                </div>

                <div className="lg:col-span-2 flex items-center h-full pt-2">
                  <div className="p-5 bg-primary/5 border border-primary/20 rounded-2xl text-xs md:text-sm text-muted-foreground leading-relaxed w-full">
                    <span className="font-bold text-primary text-sm md:text-base flex items-center gap-1.5 mb-1">💡 {isVi ? 'Khuyên dùng:' : 'Tip:'}</span> 
                    {isVi 
                      ? 'Bật chức năng này khi tài liệu quét bị tối đen nền do mực nhạt hoặc giấy scan phản quang cũ. Giúp giảm thiểu tối đa hiện tượng OCR bỏ sót dòng.'
                      : 'Activate inversion for black background slides or heavily light-bleached documents. This will significantly decrease detector omission rates.'}
                  </div>
                </div>
              </div>

            </div>
          </section>

          {/* Action Footer */}
          <div className="flex items-center justify-end gap-4 pt-8 border-t border-border/40">
            <Button
              type="button"
              variant="outline"
              onClick={handleReset}
              className="rounded-2xl px-8 h-12 text-sm font-black uppercase tracking-widest border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-all flex items-center gap-2"
            >
              <Undo2 className="w-4 h-4" /> {isVi ? 'Khôi phục mặc định' : 'Reset Defaults'}
            </Button>
            
            <Button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="btn-elite bg-primary hover:bg-primary/95 text-white rounded-2xl px-12 h-12 text-sm font-black uppercase tracking-widest transition-pro flex items-center gap-2 border-none"
            >
              {isSaving ? (
                <>{isVi ? 'Đang lưu cấu hình...' : 'Saving configuration...'}</>
              ) : (
                <>
                  <CheckCircle className="w-5 h-5" /> {isVi ? 'Lưu cấu hình' : 'Save Settings'}
                </>
              )}
            </Button>
          </div>

        </div>
      </div>
    </div>
  );
}
