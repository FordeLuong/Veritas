'use client';
import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { RefreshCw, AlertCircle, Folder, FileText, ChevronRight, Home, ShieldAlert } from 'lucide-react';
import { apiClient } from '@/lib/api/client';

export default function HistoryBrowser() {
  const [currentPath, setCurrentPath] = useState<string>('');
  const [directories, setDirectories] = useState<any[]>([]);
  const [histories, setHistories] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchContent = useCallback(async (path: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.request<any>(`/bff/admin/histories/browse?path=${encodeURIComponent(path)}`, { method: 'GET' });
      setDirectories(data.directories || []);
      setHistories(data.histories || []);
      setCurrentPath(path);
    } catch (err: any) {
      setError(err.message || 'Không thể tải Lịch sử');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchContent('');
  }, [fetchContent]);

  const breadcrumbs = currentPath.split('/').filter(Boolean);

  const navigateTo = (path: string) => {
    fetchContent(path);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-foreground">History Browser</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Duyệt dữ liệu trích xuất theo người dùng / chuyên mục</p>
        </div>
        <Button variant="outline" size="icon" onClick={() => fetchContent(currentPath)} disabled={loading} className="h-9 w-9">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 bg-destructive/10 border-destructive/20 text-destructive text-sm rounded">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm px-4 py-2 bg-muted/30 rounded-md border border-border">
        <button onClick={() => navigateTo('')} className="text-muted-foreground hover:text-foreground">
          <Home className="w-4 h-4" />
        </button>
        {breadcrumbs.map((part, index) => {
          const pathSoFar = breadcrumbs.slice(0, index + 1).join('/');
          return (
            <div key={index} className="flex items-center gap-2">
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
              <button 
                onClick={() => navigateTo(pathSoFar)}
                className="hover:text-primary transition-colors hover:underline"
              >
                {part}
              </button>
            </div>
          )
        })}
      </div>

      {/* Files List */}
      <div className="bg-card border border-border rounded-lg overflow-hidden" style={{ boxShadow: 'var(--shadow-surface)' }}>
        {loading && directories.length === 0 && histories.length === 0 ? (
           <div className="p-10 text-center text-muted-foreground text-sm">Đang tải cấu trúc dữ liệu...</div>
        ) : (
          <div className="overflow-x-auto w-full">
            <table className="w-full text-left border-collapse min-w-[600px]">
              {histories.length > 0 && (
                <thead>
                  <tr className="border-b bg-background text-muted-foreground text-xs uppercase">
                     <th className="px-5 py-3 font-semibold">Tài liệu</th>
                     <th className="px-5 py-3 font-semibold">Kết quả AI</th>
                     <th className="px-5 py-3 font-semibold">Độ tin cậy</th>
                     <th className="px-5 py-3 font-semibold">Ngày tạo</th>
                  </tr>
                </thead>
              )}
              <tbody className="divide-y divide-border">
                {directories.map((dir, idx) => (
                  <tr key={`dir-${idx}`} className="hover:bg-muted/40 cursor-pointer transition-colors" onClick={() => navigateTo(dir.id)}>
                    <td colSpan={4} className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-amber-500/10 text-amber-500 rounded"><Folder className="w-5 h-5 fill-current" /></div>
                        <div className="font-medium text-sm">{dir.name}</div>
                      </div>
                    </td>
                  </tr>
                ))}
                
                {histories.map((history) => (
                  <tr key={`history-${history.id}`} className="hover:bg-muted/40 transition-colors">
                    <td className="px-5 py-3 align-top max-w-[200px]">
                      <div className="flex items-start gap-3">
                        <div className="p-2 bg-primary/10 text-primary rounded mt-1">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="overflow-hidden">
                           <a href={history.media?.url} target="_blank" rel="noreferrer" className="font-medium text-sm hover:underline text-foreground block truncate" title={history.media?.name}>
                             {history.media?.name || 'Tài liệu không tên'}
                           </a>
                           <div className="text-xs text-muted-foreground mt-0.5">{history.user?.name || 'Guest'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 align-top">
                      <div className="space-y-1">
                        {history.predictions?.slice(0,2).map((p:any, i:number) => (
                          <div key={i} className="text-sm"><span className="text-primary font-medium">{p.class}</span></div>
                        ))}
                        {history.predictions?.length > 2 && <div className="text-xs text-muted-foreground">+{history.predictions.length - 2} nhãn khác</div>}
                        {(!history.predictions || history.predictions.length === 0) && <span className="text-muted-foreground text-xs italic">Không có nhãn</span>}
                      </div>
                    </td>
                    <td className="px-5 py-3 align-top">
                      <div className="space-y-1">
                        {history.predictions?.slice(0,2).map((p:any, i:number) => (
                          <div key={i} className="text-sm">{(p.confidence * 100).toFixed(1)}%</div>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-sm text-muted-foreground align-top whitespace-nowrap">
                       {new Date(history.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}

                {directories.length === 0 && histories.length === 0 && !loading && (
                  <tr><td colSpan={4} className="p-10 text-center text-muted-foreground text-sm">Thư mục trống</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
