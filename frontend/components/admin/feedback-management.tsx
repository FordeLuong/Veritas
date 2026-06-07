'use client';
import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Search, CheckCircle, XCircle, RefreshCw, AlertCircle, FileImage } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';

export default function FeedbackManagement() {
  const [feedbacks, setFeedbacks] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  
  const [isApproveOpen, setIsApproveOpen] = useState(false);
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [selectedFeedback, setSelectedFeedback] = useState<any>(null);
  const [correctedLabel, setCorrectedLabel] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const fetchFeedbacks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.request<any>('/bff/admin/feedback?limit=50', { method: 'GET' });
      const lists = data.feedbacks?.data || [];
      setFeedbacks(lists);
    } catch (err: any) {
      setError(err.message || 'Không thể tải danh sách feedback');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFeedbacks();
  }, [fetchFeedbacks]);

  const handleApprove = async () => {
    if (!selectedFeedback) return;
    setActionLoading(true);
    try {
      await apiClient.request(`/bff/admin/feedback/${selectedFeedback.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ correctedLabel })
      });
      setIsApproveOpen(false);
      fetchFeedbacks();
    } catch (err: any) {
      alert(err.message || 'Duyệt thất bại');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!selectedFeedback) return;
    setActionLoading(true);
    try {
      await apiClient.request(`/bff/admin/feedback/${selectedFeedback.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason })
      });
      setIsRejectOpen(false);
      fetchFeedbacks();
    } catch (err: any) {
      alert(err.message || 'Từ chối thất bại');
    } finally {
      setActionLoading(false);
    }
  };

  const openApprove = (fb: any) => {
    setSelectedFeedback(fb);
    setCorrectedLabel(fb.feedbackContent?.userSubmittedLabel || '');
    setIsApproveOpen(true);
  };

  const openReject = (fb: any) => {
    setSelectedFeedback(fb);
    setRejectReason('');
    setIsRejectOpen(true);
  };

  const filtered = feedbacks.filter(fb => {
    const q = searchQuery.toLowerCase();
    const lbl = fb.feedbackContent?.userSubmittedLabel || '';
    const user = fb.user?.name || '';
    return lbl.toLowerCase().includes(q) || user.toLowerCase().includes(q) || fb.status.includes(q);
  });

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-foreground">Duyệt Feedback</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Duyệt dữ liệu để huấn luyện thuật toán AI</p>
        </div>
        <Button variant="outline" size="icon" onClick={fetchFeedbacks} disabled={loading} className="h-9 w-9">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 bg-destructive/10 border-destructive/20 text-destructive text-sm rounded">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Tìm theo nhãn, người gửi..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9 h-9"
        />
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b bg-background">
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase">Người gửi</th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase">AI Dự đoán</th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase">User Đề xuất</th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase">Trạng thái</th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase">Media</th>
                <th className="px-5 py-3 text-xs font-semibold text-muted-foreground uppercase">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading && feedbacks.length === 0 ? (
                <tr><td colSpan={6} className="text-center py-10">Đang tải...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={6} className="text-center py-10 text-muted-foreground">Không có dữ liệu</td></tr>
              ) : filtered.map(fb => (
                <tr key={fb.id} className="hover:bg-muted/40">
                  <td className="px-5 py-3 text-sm">{fb.user?.name || 'Guest'}</td>
                  <td className="px-5 py-3 text-sm">
                    <span className="text-primary">{fb.aiPrediction?.class || 'N/A'}</span>
                    {fb.aiPrediction?.confidence && <span className="text-xs text-muted-foreground ml-1">({(fb.aiPrediction.confidence * 100).toFixed(1)}%)</span>}
                  </td>
                  <td className="px-5 py-3 text-sm font-medium">{fb.feedbackContent?.userSubmittedLabel || 'Không có'}</td>
                  <td className="px-5 py-3 text-sm">
                    {fb.status === 'pending' && <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded text-xs dark:bg-amber-900/30 dark:text-amber-400">Chờ duyệt</span>}
                    {fb.status === 'approved_for_training' && <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded text-xs dark:bg-emerald-900/30 dark:text-emerald-400">Đã duyệt</span>}
                    {fb.status === 'rejected' && <span className="bg-red-100 text-red-800 px-2 py-0.5 rounded text-xs dark:bg-red-900/30 dark:text-red-400">Đã từ chối</span>}
                  </td>
                  <td className="px-5 py-3">
                    {fb.originalMediaUrl ? (
                      <a href={fb.originalMediaUrl} target="_blank" rel="noreferrer" className="text-blue-500 hover:text-blue-600">
                        <FileImage className="w-5 h-5" />
                      </a>
                    ) : 'Không có'}
                  </td>
                  <td className="px-5 py-3">
                    {fb.status === 'pending' && (
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" className="h-7 px-2 text-emerald-600 hover:text-emerald-700" onClick={() => openApprove(fb)}>
                          <CheckCircle className="w-3.5 h-3.5 mr-1" /> Duyệt
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 px-2 text-red-600 hover:text-red-700" onClick={() => openReject(fb)}>
                          <XCircle className="w-3.5 h-3.5 mr-1" /> Từ chối
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={isApproveOpen} onOpenChange={setIsApproveOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Duyệt dữ liệu đúng</DialogTitle></DialogHeader>
          <div className="py-4 space-y-3">
            <p className="text-sm text-foreground">Bạn đồng ý dùng dữ liệu này để đưa vào tệp huấn luyện.</p>
            <div>
              <label className="text-sm shadow-none font-medium mb-1 block">Nhãn (Label) chốt:</label>
              <Input
                value={correctedLabel}
                onChange={e => setCorrectedLabel(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsApproveOpen(false)}>Hủy</Button>
            <Button onClick={handleApprove} disabled={actionLoading}>Xác nhận & Duyệt</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isRejectOpen} onOpenChange={setIsRejectOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Từ chối dự đoán</DialogTitle></DialogHeader>
          <div className="py-4 space-y-3">
            <p className="text-sm text-foreground">Feedback này rác hoặc nhãn do user cung cấp bị sai.</p>
            <div>
              <label className="text-sm shadow-none font-medium mb-1 block">Lý do từ chối:</label>
              <Input
                value={rejectReason}
                onChange={e => setRejectReason(e.target.value)}
                placeholder="VD: Không đúng chuẩn..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsRejectOpen(false)}>Hủy</Button>
            <Button variant="destructive" onClick={handleReject} disabled={actionLoading}>Từ chối</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
