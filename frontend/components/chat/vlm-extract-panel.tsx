'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Upload, Sparkles, Loader2, Code } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { toast } from 'sonner';

export function VlmExtractPanel() {
  const [file, setFile] = useState<File | null>(null);
  const [prompt, setPrompt] = useState('Hãy trích xuất thông tin dưới dạng JSON với các trường: { "tieu_de": "...", "ngay": "...", "noi_dung": "..." }');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  const handleUpload = async () => {
    if (!file) return toast.error('Vui lòng chọn file');
    if (!prompt.trim()) return toast.error('Vui lòng nhập prompt');

    setLoading(true);
    setResult(null);
    try {
      const res = await apiClient.vlmExtractJson(file, prompt);
      setResult(res.data || res);
      toast.success('Trích xuất VLM thành công');
    } catch (err: any) {
      toast.error(err.message || 'Trích xuất thất bại');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-card overflow-hidden">
      <div className="p-4 border-b border-border bg-muted/30">
        <h3 className="font-semibold flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-primary" />
          VLM Custom Extraction
        </h3>
        <p className="text-xs text-muted-foreground mt-1">Trích xuất dưới dạng JSON bằng Visual Language Model</p>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        <div className="space-y-2">
          <label className="text-sm font-medium">1. Chọn hình ảnh/tài liệu</label>
          <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-border rounded-lg bg-background hover:bg-muted/50 cursor-pointer transition-colors group">
            <Upload className="w-8 h-8 text-muted-foreground group-hover:text-primary mb-2 transition-colors" />
            <span className="text-sm text-center">{file ? file.name : 'Click hoặc kéo thả file vào đây'}</span>
            <input
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={e => setFile(e.target.files?.[0] || null)}
            />
          </label>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium">2. Prompt hướng dẫn (JSON Format)</label>
          <Textarea
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            className="h-32 text-xs font-mono bg-background resize-none focus:ring-primary"
            placeholder="Cấu trúc JSON mong muốn..."
          />
        </div>

        <Button
          onClick={handleUpload}
          disabled={loading || !file || !prompt}
          className="w-full gap-2 font-medium"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Code className="w-4 h-4" />}
          {loading ? 'Đang trích xuất với VLM...' : 'Bắt đầu trích xuất'}
        </Button>

        {result && (
          <div className="mt-6 space-y-2 animate-fade-in pb-4">
            <label className="text-sm font-medium text-emerald-500 flex items-center gap-2">
              <Code className="w-4 h-4" /> Kết quả JSON
            </label>
            <div className="bg-background rounded-lg border border-border p-3 overflow-x-auto print-exact">
              <pre className="text-xs font-mono text-foreground whitespace-pre-wrap">
                {JSON.stringify(result, null, 2)}
              </pre>
            </div>
            <Button variant="outline" size="sm" className="w-full mt-2" onClick={() => {
              navigator.clipboard.writeText(JSON.stringify(result, null, 2));
              toast.success('Đã copy JSON');
            }}>
              Copy JSON
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
