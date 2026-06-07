'use client';
import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { RefreshCw, AlertCircle, PlayCircle, Settings, CheckCircle2 } from 'lucide-react';
import { apiClient } from '@/lib/api/client';

export default function AiModelsManagement() {
  const [models, setModels] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchModels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.request<any[]>('/bff/admin/ai-models', { method: 'GET' });
      setModels(data || []);
    } catch (err: any) {
      setError(err.message || 'Không thể tải danh sách AI Models');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchModels();
  }, [fetchModels]);

  const handleActivate = async (modelId: string) => {
    if (!confirm('Bạn có chắc muốn kích hoạt model này làm mặc định? Các request trích xuất mới sẽ đi qua model này.')) return;
    
    setActionLoading(modelId);
    try {
      await apiClient.request(`/bff/admin/ai-models/${modelId}/activate`, {
        method: 'POST'
      });
      alert('Kích hoạt Model và config reload thành công!');
      fetchModels();
    } catch (err: any) {
      alert(err.message || 'Kích hoạt thất bại');
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-foreground">AI Models & Engines</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Quản lý các AI Model Core (Paddle, Tesseract, OCR-VLM...)</p>
        </div>
        <Button variant="outline" size="icon" onClick={fetchModels} disabled={loading} className="h-9 w-9">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 bg-destructive/10 border-destructive/20 text-destructive text-sm rounded">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading && models.length === 0 ? (
          <div className="col-span-full py-12 text-center text-muted-foreground">Đang tải cấu hình AI...</div>
        ) : models.length === 0 ? (
          <div className="col-span-full py-12 text-center text-muted-foreground">Không tìm thấy Model nào trong Database</div>
        ) : (
          models.map((model) => {
            // Normalize ID field depending on Mongo return formats
            const mId = model._id || model.id;
            const isActive = model.isActive;
            const isProcessing = actionLoading === mId;

            return (
              <div key={mId} className={`bg-card border rounded-lg p-5 flex flex-col justify-between transition-all ${isActive ? 'border-primary ring-1 ring-primary/20' : 'border-border'}`} style={{ boxShadow: 'var(--shadow-surface)' }}>
                <div>
                  <div className="flex justify-between items-start mb-3">
                    <div className="flex items-center gap-2">
                       <div className={`p-2 rounded-md ${isActive ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground'}`}>
                         {isActive ? <CheckCircle2 className="w-5 h-5" /> : <Settings className="w-5 h-5" />}
                       </div>
                       <h3 className="font-semibold text-foreground">{model.name}</h3>
                    </div>
                    {isActive && (
                      <span className="bg-primary/10 text-primary text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground mb-4 line-clamp-2">
                    {model.description || 'Không có mô tả chi tiết cho engine này.'}
                  </p>
                  
                  <div className="space-y-1 mb-6">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Phiên bản:</span>
                      <span className="font-mono">{model.version || 'unknown'}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Framework:</span>
                      <span>{model.framework || 'N/A'}</span>
                    </div>
                  </div>
                </div>

                <Button 
                  onClick={() => handleActivate(mId)} 
                  disabled={isActive || isProcessing}
                  variant={isActive ? "secondary" : "default"}
                  className="w-full"
                >
                  {isProcessing ? (
                    <><RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Đang kích hoạt...</>
                  ) : isActive ? (
                    'Đang sử dụng'
                  ) : (
                    <><PlayCircle className="w-4 h-4 mr-2" /> Chọn Active</>
                  )}
                </Button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
