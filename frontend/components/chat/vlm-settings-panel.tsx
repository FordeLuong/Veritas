'use client';

import { useState } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { 
  Zap, 
  Cpu, 
  Settings2, 
  FileText, 
  Undo2, 
  CheckCircle, 
  X, 
  Sparkles,
  HelpCircle,
  MessageSquareCode
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from 'sonner';

interface VlmSettingsPanelProps {
  vlmEngine: string;
  setVlmEngine: (engine: string) => void;
  vlmTemperature: number;
  setVlmTemperature: (val: number) => void;
  vlmMaxTokens: number;
  setVlmMaxTokens: (val: number) => void;
  customSystemPrompt: string;
  setCustomSystemPrompt: (val: string) => void;
  customRefinePrompt: string;
  setCustomRefinePrompt: (val: string) => void;
  onClose: () => void;
}

export default function VlmSettingsPanel({
  vlmEngine,
  setVlmEngine,
  vlmTemperature,
  setVlmTemperature,
  vlmMaxTokens,
  setVlmMaxTokens,
  customSystemPrompt,
  setCustomSystemPrompt,
  customRefinePrompt,
  setCustomRefinePrompt,
  onClose,
}: VlmSettingsPanelProps) {
  const { locale } = useI18n();
  const isVi = locale === 'vi';
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    setIsSaving(true);
    localStorage.setItem('vlm_config_engine', vlmEngine);
    localStorage.setItem('vlm_config_temperature', String(vlmTemperature));
    localStorage.setItem('vlm_config_max_tokens', String(vlmMaxTokens));
    localStorage.setItem('vlm_config_system_prompt', customSystemPrompt);
    localStorage.setItem('vlm_config_refine_prompt', customRefinePrompt);
    
    await new Promise((resolve) => setTimeout(resolve, 800));
    setIsSaving(false);
    toast.success(
      isVi 
        ? "Đã lưu cấu hình tham số VLM và prompt template thành công!" 
        : "VLM parameters and prompt template saved successfully!"
    );
  };

  const handleReset = () => {
    setVlmEngine('vintern_vlm');
    setVlmTemperature(0.2);
    setVlmMaxTokens(1024);
    setCustomSystemPrompt(
      "You are an elite land documentation assistant. Analyze the provided cadastral maps, land certificates, and history logs with maximum rigor and precision."
    );
    setCustomRefinePrompt(
      `Task: Land Cert JSON. Input: {ocr_text}\nSchema: {"thong_tin_gcn":{"so_phat_hanh_gcn": "...","so_vao_so_cap_gcn": "...","ngay_cap": "...","co_quan_cap": "..."},"chu_so_huu":[{"ho_ten": "...","nam_sinh": 0,"cmnd_so": "...","dia_chi_thuong_tru": "..."}],"thua_dat":{"thua_dat_so": "...","to_ban_do_so": "...","dia_chi": "...","dien_tich_phap_ly": "...","dien_tich_do_dac_moi": "...","chi_tiet_su_dung":[{"muc_dich": "...","dien_tich": "...","thoi_han": "..."}],"nguon_goc_su_dung": "..."},"nha_o":{"loai_nha": "...","dien_tich_xay_dung_bandau": "...","dien_tich_san_bandau": "...","dien_tich_xay_dung_cap_nhat": "...","dien_tich_san_cap_nhat": "...","cap_hang": "...","hinh_thuc_so_huu": "..."},"lich_su_bien_dong":[{"ngay_ky": "...","noi_dung": "..."}], "coordinates":[{"p": 1,"x": 0,"y": 0,"l": 0}]}.\nCRITICAL Rules:\n1. NO description. NO summarization.\n2. 'chu_so_huu' MUST be a list. Extract EVERY owner (e.g., Wife and Husband).\n3. 'chi_tiet_su_dung' MUST be a list. Split different land purposes (e.g., Residential and Perennial) into separate objects.\n4. EVERY change in 'IV. Những thay đổi' must be a separate object.\n5. Use 'null' for missing values. Return ONLY JSON.`
    );
    toast.info(
      isVi 
        ? "Đã khôi phục các tham số prompt & mô hình về mặc định." 
        : "Restored VLM parameters and templates to default values."
    );
  };

  return (
    <div className="flex-1 flex flex-col h-full w-full bg-background overflow-hidden relative">
      {/* Header */}
      <header className="h-20 shrink-0 border-b border-border flex items-center justify-between px-8 bg-card/50 backdrop-blur-md z-10">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center border border-primary/20 shadow-inner">
            <Zap className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-base md:text-xl font-black text-foreground tracking-wider uppercase font-serif">
              {isVi ? 'THAM SỐ & PROMPT TEMPLATE VLM' : 'VLM PARAMETERS & PROMPT TEMPLATES'}
            </h1>
            <p className="text-xs text-muted-foreground font-semibold uppercase tracking-widest opacity-85 mt-1">
              {isVi 
                ? 'Cấu hình mô hình VLM, System Prompts & Chỉ thị bóc tách hậu OCR' 
                : 'Configure VLM Engine, Custom System Prompts & Post-OCR Extraction Rules'}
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

      {/* Content Form */}
      <div className="flex-1 overflow-y-auto p-8 md:p-12 space-y-10 custom-scrollbar">
        <div className="w-full space-y-10">
          
          {/* Section 1: VLM Model Selection & Hypers */}
          <section className="bg-card border border-border/60 rounded-3xl p-8 shadow-sm relative overflow-hidden surface-elite">
            <div className="absolute top-0 right-0 w-[200px] h-[200px] bg-primary/5 rounded-full blur-[60px] pointer-events-none" />
            
            <div className="flex items-center gap-3 border-b border-border/40 pb-5 mb-8">
              <Settings2 className="w-5 h-5 text-primary" />
              <h3 className="text-sm md:text-base font-black text-foreground uppercase tracking-wider font-serif">
                {isVi ? 'MÔ HÌNH & THAM SỐ THẾ HỆ MỚI' : 'MODEL & GENERATION PARAMETERS'}
              </h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
              {/* VLM Engine Choice */}
              <div className="space-y-3">
                <Label className="text-sm md:text-base font-bold text-muted-foreground uppercase tracking-wider">
                  {isVi ? 'Động cơ mô hình (Model Engine)' : 'Model Engine'}
                </Label>
                <Select value={vlmEngine} onValueChange={setVlmEngine}>
                  <SelectTrigger className="h-12 text-sm md:text-base font-semibold bg-background border-border rounded-2xl px-4">
                    <SelectValue placeholder={isVi ? "Chọn mô hình VLM" : "Select VLM Model"} />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border rounded-2xl">
                    <SelectItem value="vintern_vlm" className="text-sm md:text-base p-3">
                      {isVi ? 'Vintern VLM (Tối ưu Sổ đỏ Việt Nam)' : 'Vintern VLM (Vietnamese Cadastral Optimized)'}
                    </SelectItem>
                    <SelectItem value="gemini_flash" className="text-sm md:text-base p-3">
                      {isVi ? 'Gemini 2.5 Flash (Xử lý đa nhiệm nhanh)' : 'Gemini 2.5 Flash (Fast Multitask Processing)'}
                    </SelectItem>
                    <SelectItem value="qwen_vl" className="text-sm md:text-base p-3">
                      {isVi ? 'Qwen2.5-VL Elite (Nhận diện bản đồ tốt)' : 'Qwen2.5-VL Elite (Advanced Layout Recognition)'}
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs md:text-sm text-muted-foreground leading-relaxed opacity-80 pt-1">
                  {isVi 
                    ? '**Vintern VLM** là mô hình tinh chỉnh chuyên dụng để xử lý phông chữ tiếng Việt trên các phôi sổ hồng, sổ đỏ cũ bị mờ nhạt.'
                    : '**Vintern VLM** is a fine-tuned vision model specialized in reading Vietnamese text and low-contrast characters on old land certificates.'}
                </p>
              </div>

              {/* Temperature Slider */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Label className="text-sm md:text-base font-bold text-muted-foreground uppercase tracking-wider">
                    {isVi ? 'Nhiệt độ (Temperature)' : 'Temperature'}
                  </Label>
                  <span className="text-sm md:text-lg font-black text-primary font-mono bg-primary/5 px-3 py-1 rounded-lg">{vlmTemperature}</span>
                </div>
                <div className="pt-3">
                  <Slider
                    value={[vlmTemperature]}
                    onValueChange={(val) => setVlmTemperature(val[0])}
                    min={0.0}
                    max={1.0}
                    step={0.1}
                    className="cursor-pointer py-2"
                  />
                </div>
                <p className="text-xs md:text-sm text-muted-foreground leading-relaxed opacity-80 pt-1">
                  {isVi 
                    ? 'Giá trị thấp hơn (ví dụ `0.2`) giúp AI phản hồi cực kỳ chặt chẽ, chính xác dựa trên tài liệu thực tế, giảm thiểu "ảo tưởng".'
                    : 'Lower values (e.g. `0.2`) make responses highly deterministic, adhering strictly to facts and reducing hallucination.'}
                </p>
              </div>

              {/* Max Tokens Slider */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Label className="text-sm md:text-base font-bold text-muted-foreground uppercase tracking-wider">Max Tokens</Label>
                  <span className="text-sm md:text-lg font-black text-primary font-mono bg-primary/5 px-3 py-1 rounded-lg">{vlmMaxTokens}</span>
                </div>
                <div className="pt-3">
                  <Slider
                    value={[vlmMaxTokens]}
                    onValueChange={(val) => setVlmMaxTokens(val[0])}
                    min={256}
                    max={4096}
                    step={128}
                    className="cursor-pointer py-2"
                  />
                </div>
                <p className="text-xs md:text-sm text-muted-foreground leading-relaxed opacity-80 pt-1">
                  {isVi 
                    ? 'Giới hạn số lượng token tối đa trong câu trả lời sinh ra. Thích hợp cấu hình dài khi cần bóc tách các mảng lịch sử biến động phức tạp.'
                    : 'Limits the maximum response output size. Set high to capture long historical supplement logs and table coordinates.'}
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Prompt Engineering Templates */}
          <section className="bg-card border border-border/60 rounded-3xl p-8 shadow-sm relative overflow-hidden surface-elite">
            <div className="flex items-center gap-3 border-b border-border/40 pb-5 mb-8">
              <MessageSquareCode className="w-5 h-5 text-accent-warm" />
              <h3 className="text-sm md:text-base font-black text-foreground uppercase tracking-wider font-serif">
                {isVi ? 'KỸ NGHỆ CÂU LỆNH & MẪU PROMPT CHUYÊN DỤNG' : 'PROMPT ENGINEERING & INSTRUCTION TEMPLATES'}
              </h3>
            </div>

            <div className="space-y-8">
              {/* System Prompt Instructions */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-sm md:text-base font-bold text-muted-foreground uppercase tracking-wider">
                    {isVi ? 'Hướng dẫn vai trò hệ thống (System Prompt Template)' : 'System Prompt Template'}
                  </Label>
                  <Badge variant="outline" className="text-xs font-mono border-primary/20 bg-primary/5 text-primary px-3 py-1">System Role</Badge>
                </div>
                <Textarea
                  value={customSystemPrompt}
                  onChange={(e) => setCustomSystemPrompt(e.target.value)}
                  placeholder={isVi ? "Nhập System Prompt template..." : "Enter System Prompt template..."}
                  className="min-h-[150px] text-sm md:text-base font-mono font-semibold bg-background border-border/80 rounded-2xl resize-y p-4 focus:ring-2 focus:ring-primary/20"
                />
                <p className="text-xs md:text-sm text-muted-foreground opacity-80 leading-relaxed">
                  {isVi 
                    ? 'Định hình vai trò, nhiệm vụ cốt lõi và các nguyên tắc bảo mật, đối soát thông tin của mô hình AI đối với tất cả lượt trò chuyện trong hệ thống.'
                    : 'Defines the main persona, capabilities, safety parameters, and verification guidelines of the VLM agent.'}
                </p>
              </div>

              {/* Refine / OCR Post-processing Template */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-sm md:text-base font-bold text-muted-foreground uppercase tracking-wider">
                    {isVi ? 'Mẫu chỉ dẫn bóc tách & Chuẩn hóa (Refine Prompt Template)' : 'Refine Prompt Template'}
                  </Label>
                  <Badge variant="outline" className="text-xs font-mono border-accent-warm/20 bg-accent-warm/5 text-accent-warm px-3 py-1">Post-OCR Refine Rules</Badge>
                </div>
                <Textarea
                  value={customRefinePrompt}
                  onChange={(e) => setCustomRefinePrompt(e.target.value)}
                  placeholder={isVi ? "Nhập Refine Prompt template..." : "Enter Refine Prompt template..."}
                  className="min-h-[180px] text-sm md:text-base font-mono font-semibold bg-background border-border/80 rounded-2xl resize-y p-4 focus:ring-2 focus:ring-accent-warm/20"
                />
                <p className="text-xs md:text-sm text-muted-foreground opacity-80 leading-relaxed">
                  {isVi 
                    ? 'Câu lệnh chỉ dẫn mô hình cách lọc nhiễu văn bản thô từ OCR, sửa lỗi chính tả chữ in cũ, định dạng JSON cấu trúc và chuẩn hóa địa chỉ thửa đất theo tiêu chuẩn quốc gia.'
                    : 'Instructions guiding the model on how to parse raw OCR outputs, reconstruct tables, and extract nested JSON payloads without losing text precision.'}
                </p>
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
