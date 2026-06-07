'use client';

import { useState, useEffect } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { X, Copy, Check, Download } from 'lucide-react';
import { ExtractionDashboard } from '@/components/features/extraction-dashboard';

interface RightSidebarProps {
  tool: string | null;
  content: any;
  loading?: boolean;
  onClose: () => void;
  pdfUrl?: string;
}

export default function RightSidebar({
  tool,
  content,
  loading = false,
  onClose,
  pdfUrl,
}: RightSidebarProps) {
  const { locale } = useI18n();
  const isVi = locale === 'vi';
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);

  useEffect(() => {
    let isMounted = true;
    
    if (pdfUrl) {
      const isCloudinary = pdfUrl.includes('cloudinary.com');
      const isAbsoluteUrl = pdfUrl.startsWith('http://') || pdfUrl.startsWith('https://');
      
      // Local if it points to local server endpoints (localhost, 127.0.0.1, /medias/, /api/)
      const isLocalBackend = pdfUrl.includes('localhost') || 
                             pdfUrl.includes('127.0.0.1') || 
                             pdfUrl.includes('/medias/') || 
                             pdfUrl.includes('/api/');

      if (isCloudinary || (isAbsoluteUrl && !isLocalBackend)) {
        if (isMounted) {
          setObjectUrl(pdfUrl);
          setLoadingPdf(false);
        }
        return;
      }

      setLoadingPdf(true);
      
      // Normalize relative path if needed
      let targetUrl = pdfUrl;
      if (!isAbsoluteUrl) {
        const filename = pdfUrl.substring(pdfUrl.lastIndexOf('/') + 1);
        const backendBaseUrl = process.env.NEXT_PUBLIC_API_URL 
          ? process.env.NEXT_PUBLIC_API_URL.replace('/api', '') 
          : 'http://localhost:5000';
        targetUrl = `${backendBaseUrl}/public/uploads/images/${filename}`;
      }
      
      const fetchPdf = async () => {
        try {
          const token = localStorage.getItem('accessToken');
          const headers: Record<string, string> = {};
          if (token) {
            headers['Authorization'] = `Bearer ${token}`;
          }
          
          const response = await fetch(targetUrl, { headers });
          if (!response.ok) throw new Error(`HTTP status: ${response.status}`);
          
          const blob = await response.blob();
          if (isMounted) {
            const url = URL.createObjectURL(blob);
            setObjectUrl(url);
            setLoadingPdf(false);
          }
        } catch (err) {
          console.warn("Error fetching protected PDF, trying direct fallback:", err);
          if (isMounted) {
            setObjectUrl(targetUrl);
            setLoadingPdf(false);
          }
        }
      };

      fetchPdf();
    } else {
      setObjectUrl(null);
      setLoadingPdf(false);
    }

    return () => {
      isMounted = false;
      if (objectUrl && objectUrl.startsWith('blob:')) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [pdfUrl]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (!tool) {
    return (
      <div className="w-96 border-l border-border bg-card flex flex-col items-center justify-center text-muted-foreground">
        <p className="text-sm">{isVi ? 'Chọn công cụ để xem kết quả' : 'Select a tool to view results'}</p>
      </div>
    );
  }

  return (
    <div className="w-[550px] border-l border-border bg-card flex flex-col overflow-hidden shadow-2xl transition-all duration-300">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-border bg-muted/10">
        <h2 className="font-bold text-xs uppercase tracking-widest text-primary flex items-center gap-2">
          {tool === 'extract-ocr' ? (isVi ? 'Kết quả trích xuất' : 'Extraction results') : tool.replace('-', ' ')}
        </h2>
        <button
          onClick={onClose}
          className="p-1.5 hover:bg-muted rounded-full transition-colors text-muted-foreground"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden h-full flex flex-col">
        {tool === 'validate' && (pdfUrl || objectUrl) ? (
          <div className="flex-1 h-full w-full bg-background relative border-t border-border flex items-center justify-center">
            {loadingPdf ? (
              <div className="flex flex-col items-center justify-center gap-4">
                <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
                <p className="text-xs text-muted-foreground animate-pulse">{isVi ? 'Đang tải tài liệu PDF...' : 'Loading PDF document...'}</p>
              </div>
            ) : objectUrl ? (
              <iframe
                src={objectUrl}
                className="w-full h-full border-0 bg-background"
                title="PDF Viewer"
              />
            ) : (
              <div className="flex flex-col items-center justify-center p-8 text-center text-muted-foreground">
                <p className="text-sm font-semibold">{isVi ? 'Không thể nạp file PDF gốc' : 'Unable to load the original PDF'}</p>
                <p className="text-xs mt-1">{isVi ? 'Vui lòng thử lại hoặc liên hệ quản trị viên' : 'Please try again or contact an administrator'}</p>
              </div>
            )}
          </div>
        ) : loading ? (
          <div className="flex flex-col items-center justify-center h-full gap-4">
            <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
            <p className="text-xs text-muted-foreground animate-pulse">{isVi ? 'Đang phân tích...' : 'Analyzing...'}</p>
          </div>
        ) : !content ? (
          <div className="flex flex-col items-center justify-center h-full p-8 text-center text-muted-foreground">
            <div className="w-16 h-16 bg-muted/50 rounded-full flex items-center justify-center mb-4">
               <Copy className="w-8 h-8 opacity-20" />
            </div>
            <p className="text-sm font-medium">{isVi ? 'Chưa có kết quả' : 'No results yet'}</p>
            <p className="text-xs mt-2">{isVi ? 'Vui lòng tải tài liệu lên để bắt đầu xử lý' : 'Upload a document to start processing'}</p>
          </div>
        ) : (
          <div className="flex-1 overflow-hidden h-full">
            {tool === 'extract-ocr' ? (
              <ExtractionDashboard data={content} />
            ) : (
              <div className="p-4 space-y-4 overflow-y-auto h-full">
                {/* Validation Results */}
                {tool === 'validate' && content.validationResult && (
                  <div className="space-y-4">
                    <div className={`p-3 rounded ${content.validationResult.isValid ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                      <p className="text-sm font-semibold">
                        {content.validationResult.isValid ? 'Valid Document' : 'Issues Found'}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Trust Score: {(content.validationResult.trustScore * 100).toFixed(1)}%
                      </p>
                    </div>

                    {content.validationResult.flags && content.validationResult.flags.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase">Flags</p>
                        {content.validationResult.flags.map((flag: any, idx: number) => (
                          <div
                            key={idx}
                            className={`p-2 rounded text-xs ${
                              flag.severity === 'error'
                                ? 'bg-red-500/10 border border-red-500/30'
                                : flag.severity === 'warning'
                                ? 'bg-yellow-500/10 border border-yellow-500/30'
                                : 'bg-blue-500/10 border border-blue-500/30'
                            }`}
                          >
                            <p className="font-semibold capitalize">{flag.severity}: {flag.rule}</p>
                            <p className="text-xs mt-1">{flag.message}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase mb-2">Summary</p>
                      <p className="text-xs leading-relaxed bg-secondary/50 p-2 rounded">
                        {content.validationResult.summary}
                      </p>
                    </div>
                  </div>
                )}

                {/* Compare Results */}
                {tool === 'compare' && content.compareResult && (
                  <div className="space-y-4">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase mb-2">Similarity</p>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 bg-secondary/50 rounded h-2">
                          <div
                            className="bg-primary h-full rounded"
                            style={{ width: `${(content.compareResult.similarity || 0) * 100}%` }}
                          />
                        </div>
                        <span className="text-sm font-medium">{((content.compareResult.similarity || 0) * 100).toFixed(1)}%</span>
                      </div>
                    </div>

                    {content.compareResult.diffHtml && (
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground uppercase mb-2">Diff Preview</p>
                        <div
                          className="text-xs bg-secondary/50 p-3 rounded overflow-x-auto max-h-48"
                          dangerouslySetInnerHTML={{ __html: content.compareResult.diffHtml.slice(0, 1000) }}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Chat Response */}
                {tool === 'vlm-chat' && content.chatResponse && (
                  <div className="space-y-4">
                    <div className="bg-secondary/50 p-3 rounded">
                      <p className="text-sm leading-relaxed">{content.chatResponse}</p>
                    </div>
                    <button
                      onClick={() => handleCopy(content.chatResponse, 'chat')}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded bg-primary text-primary-foreground hover:opacity-90 text-sm transition-opacity"
                    >
                      {copiedId === 'chat' ? (
                        <>
                          <Check className="w-4 h-4" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          Copy Response
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Metrics */}
                {tool === 'metrics' && content.metrics && (
                  <div className="space-y-3">
                    {[
                      { label: 'Uptime', value: `${(content.metrics.uptime / 3600).toFixed(1)}h` },
                      { label: 'Total Requests', value: content.metrics.totalRequests },
                      { label: 'Success Rate', value: `${(content.metrics.successRate * 100).toFixed(1)}%` },
                      { label: 'Avg Latency', value: `${content.metrics.avgLatency.toFixed(0)}ms` },
                    ].map((stat, idx) => (
                      <div key={idx} className="bg-secondary/50 p-3 rounded">
                        <p className="text-xs text-muted-foreground">{stat.label}</p>
                        <p className="text-lg font-semibold mt-1">{stat.value}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      {content && tool !== 'validate' && (
        <div className="border-t border-border p-3 bg-secondary/30">
          <button className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded bg-secondary hover:bg-secondary/80 text-foreground text-sm transition-colors">
            <Download className="w-4 h-4" />
            {isVi ? 'Xuất kết quả' : 'Export Results'}
          </button>
        </div>
      )}
    </div>
  );
}
