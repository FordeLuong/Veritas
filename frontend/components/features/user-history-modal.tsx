'use client';

import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/lib/api/client';
import { Loader2, Trash2, Calendar, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

export function UserHistoryModal({ isOpen, onClose, onSelect }: { isOpen: boolean, onClose: () => void, onSelect?: (item: any) => void }) {
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchHistory = async () => {
    setLoading(true);
    try {
      const res = await apiClient.getPredictionHistory({ limit: 50 });
      setHistory(Array.isArray(res) ? res : (res.histories || res.data || []));
    } catch (err: any) {
      toast.error('Không tải được lịch sử: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchHistory();
    }
  }, [isOpen]);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation(); // Avoid triggering selection
    if (!confirm('Bạn có chắc chắn muốn xóa lịch sử này?')) return;
    try {
      await apiClient.deletePredictionHistory(id);
      toast.success('Xóa lịch sử thành công');
      setHistory(prev => prev.filter(h => h.predictionId !== id && h._id !== id));
    } catch (err: any) {
      toast.error('Xóa thất bại: ' + err.message);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-primary" />
            Lịch sử dự đoán của tôi
          </DialogTitle>
        </DialogHeader>

        <div className="mt-4">
          {loading ? (
            <div className="flex justify-center p-8">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : history.length === 0 ? (
            <div className="text-center p-8 text-muted-foreground bg-muted/20 rounded-lg">
              <FileText className="w-10 h-10 mx-auto opacity-20 mb-2" />
              Chưa có lịch sử dự đoán nào
            </div>
          ) : (
            <div className="max-h-[60vh] overflow-y-auto space-y-2 pr-2 custom-scrollbar">
              {history.map((item, idx) => (
                <div
                  key={idx}
                  onClick={() => {
                    if (onSelect) {
                      onSelect(item);
                      onClose();
                    }
                  }}
                  className={cn(
                    "flex items-center justify-between p-3 bg-background border border-border rounded-lg transition-all",
                    onSelect ? "hover:border-primary/50 cursor-pointer hover:bg-secondary/30 group" : ""
                  )}
                >
                  <div className="flex-1">
                    <div className="text-sm font-semibold truncate max-w-[300px] group-hover:text-primary transition-colors">
                      {item.filename || item.fileName || item.name || item.metadata?.filename || 'Tài liệu không tên'}
                    </div>
                    <div className="text-[11px] text-muted-foreground flex gap-3 mt-1">
                      <span>Loại: {item.documentType || item.document_type || item.type || 'N/A'}</span>
                      <span>Confidence: {typeof item.confidence === 'number' ? item.confidence.toFixed(2) : (parseFloat(item.confidence) || 0).toFixed(2)}</span>
                      <span>{item.createdAt ? format(new Date(item.createdAt), 'dd/MM/yyyy HH:mm') : ''}</span>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:bg-destructive/10 relative z-10"
                    onClick={(e) => handleDelete(e, item.predictionId || item._id)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
