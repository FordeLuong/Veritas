'use client';
import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { RefreshCw, AlertCircle, Folder, FileImage, FileVideo, Trash2, ChevronRight, Home } from 'lucide-react';
import { apiClient } from '@/lib/api/client';

export default function MediaBrowser() {
  const [currentPath, setCurrentPath] = useState<string>('');
  const [directories, setDirectories] = useState<any[]>([]);
  const [medias, setMedias] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchContent = useCallback(async (path: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.request<any>(`/bff/admin/media/browse?path=${encodeURIComponent(path)}`, { method: 'GET' });
      setDirectories(data.directories || []);
      setMedias(data.media || []);
      setCurrentPath(path);
    } catch (err: any) {
      setError(err.message || 'Không thể tải Media');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchContent('');
  }, [fetchContent]);

  const handleDelete = async (id: string) => {
    if (!confirm('Xóa vĩnh viễn media này và các History liên quan?')) return;
    try {
      await apiClient.request(`/bff/admin/media/${id}`, { method: 'DELETE' });
      fetchContent(currentPath);
    } catch (err: any) {
      alert(err.message || 'Xóa media thất bại');
    }
  };

  const breadcrumbs = currentPath.split('/').filter(Boolean);

  const navigateTo = (path: string) => {
    fetchContent(path);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-foreground">Media Browser</h2>
          <p className="text-sm text-muted-foreground mt-0.5">Duyệt toàn bộ files trên hệ thống</p>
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
      <div className="bg-card border border-border rounded-lg" style={{ boxShadow: 'var(--shadow-surface)' }}>
        {loading && directories.length === 0 && medias.length === 0 ? (
           <div className="p-10 text-center text-muted-foreground text-sm">Đang tải cấu trúc thư mục...</div>
        ) : (
          <div className="divide-y divide-border">
            {directories.map((dir, idx) => (
              <div 
                key={`dir-${idx}`} 
                className="flex items-center gap-3 p-3 hover:bg-muted/40 cursor-pointer transition-colors"
                onClick={() => navigateTo(dir.id)}
              >
                <div className="p-2 bg-blue-500/10 text-blue-500 rounded"><Folder className="w-5 h-5 fill-current" /></div>
                <div className="flex-1 font-medium text-sm">{dir.name}</div>
              </div>
            ))}
            
            {medias.map((media) => (
              <div key={`media-${media.id}`} className="flex items-center justify-between p-3 hover:bg-muted/40 transition-colors">
                <div className="flex items-center gap-3 flex-1 overflow-hidden">
                  <div className={`p-2 rounded ${media.type.includes('video') ? 'bg-purple-500/10 text-purple-500' : 'bg-emerald-500/10 text-emerald-500'}`}>
                    {media.type.includes('video') ? <FileVideo className="w-5 h-5" /> : <FileImage className="w-5 h-5" />}
                  </div>
                  <div className="truncate">
                    <a href={media.url} target="_blank" rel="noreferrer" className="font-medium text-sm hover:underline text-foreground">
                      {media.name}
                    </a>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {(media.size / 1024).toFixed(1)} KB • {new Date(media.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                </div>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="text-muted-foreground hover:text-destructive"
                  onClick={(e) => { e.stopPropagation(); handleDelete(media.id); }}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}

            {directories.length === 0 && medias.length === 0 && !loading && (
              <div className="p-10 text-center text-muted-foreground text-sm">Thư mục trống</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
