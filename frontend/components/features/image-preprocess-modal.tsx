'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Loader2, RefreshCw } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { toast } from 'sonner';

export function ImagePreprocessModal({ 
  isOpen, 
  onClose, 
  file, 
  options 
}: { 
  isOpen: boolean; 
  onClose: () => void; 
  file: File | null;
  options: any;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchPreview = async () => {
    if (!file) return;
    setLoading(true);
    try {
      const res = await apiClient.preprocessImage(file, options);
      if (res.data?.processed_url) {
        setPreviewUrl(res.data.processed_url);
      } else {
        toast.error('Không tìm thấy ảnh sau xử lý.');
      }
    } catch (err: any) {
      toast.error('Lỗi khi xử lý ảnh: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex justify-between items-center pr-4">
            <span>Kết quả In-Memory Preprocessing (AILOGY Core)</span>
            <Button size="sm" onClick={fetchPreview} disabled={loading || !file} variant="secondary">
              {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <RefreshCw className="w-4 h-4 mr-2" />}
              Xử lý & Xem trước
            </Button>
          </DialogTitle>
        </DialogHeader>

        <div className="flex gap-4 p-4 min-h-[400px]">
          <div className="flex-1 flex flex-col items-center justify-center border border-border bg-muted/20 rounded-lg p-2">
            <h4 className="font-semibold mb-2 text-sm text-muted-foreground uppercase">Ảnh gốc</h4>
            {file ? (
              <img src={URL.createObjectURL(file)} alt="Original" className="max-h-[500px] object-contain rounded" />
            ) : (
              <span className="text-muted-foreground opacity-50">Chưa có ảnh</span>
            )}
          </div>
          <div className="flex-1 flex flex-col items-center justify-center border border-border bg-muted/20 rounded-lg p-2">
            <h4 className="font-semibold mb-2 text-sm text-primary uppercase">Kết quả Tinh chỉnh</h4>
            {loading ? (
              <div className="flex flex-col items-center opacity-50">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
                <span className="mt-2 text-xs">AILOGY Preprocessing Engine is running...</span>
              </div>
            ) : previewUrl ? (
              <img src={previewUrl} alt="Processed" className="max-h-[500px] object-contain rounded" />
            ) : (
              <span className="text-muted-foreground opacity-50">Sử dụng nút Xem trước để xử lý</span>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
