'use client';

import { useState, useEffect } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { 
  Calendar, 
  Search, 
  Trash2, 
  FileText, 
  Eye, 
  Loader2, 
  RefreshCw, 
  Map, 
  Briefcase, 
  FileSpreadsheet, 
  TrendingUp, 
  CheckCircle,
  X,
  Database
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { apiClient } from '@/lib/api/client';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

interface HistoryPanelProps {
  onSelect: (item: any) => void;
  onClose: () => void;
}

export default function HistoryPanel({ onSelect, onClose }: HistoryPanelProps) {
  const { t, locale } = useI18n();
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('ALL');

  const fetchHistory = async () => {
    setLoading(true);
    try {
      const res = await apiClient.getPredictionHistory({ limit: 100 });
      const items = Array.isArray(res) ? res : (res.histories || res.data || []);
      setHistory(items);
    } catch (err: any) {
      toast.error(
        locale === 'vi' 
          ? 'Không tải được lịch sử trích xuất: ' + err.message 
          : 'Failed to load extraction history: ' + err.message
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const confirmMsg = locale === 'vi'
      ? 'Bạn có chắc chắn muốn xóa bản ghi lịch sử này khỏi hệ thống?'
      : 'Are you sure you want to delete this history record from the system?';
    if (!confirm(confirmMsg)) return;
    
    try {
      await apiClient.deletePredictionHistory(id);
      toast.success(locale === 'vi' ? 'Đã xóa bản ghi thành công!' : 'Record deleted successfully!');
      setHistory(prev => prev.filter(h => h.predictionId !== id && h._id !== id));
    } catch (err: any) {
      toast.error(
        locale === 'vi' 
          ? 'Xóa bản ghi thất bại: ' + err.message 
          : 'Delete failed: ' + err.message
      );
    }
  };

  // Filter logic
  const filteredHistory = history.filter(item => {
    const defaultName = locale === 'vi' ? 'Tài liệu không tên' : 'Unnamed Document';
    const filename = (item.filename || item.fileName || item.name || item.metadata?.filename || defaultName).toLowerCase();
    const docType = (item.documentType || item.document_type || item.type || 'OTHER').toUpperCase();
    
    const matchesSearch = filename.includes(searchTerm.toLowerCase());
    const matchesType = docTypeFilter === 'ALL' || docType.includes(docTypeFilter);
    
    return matchesSearch && matchesType;
  });

  // Calculate quick stats
  const totalProcessed = history.length;
  const cadastralCount = history.filter(h => {
    const tVal = (h.documentType || h.document_type || h.type || 'OTHER').toUpperCase();
    return tVal.includes('CADASTRAL') || tVal.includes('SỔ ĐỎ') || tVal.includes('SO_DO');
  }).length;
  
  const averageConfidence = history.length > 0
    ? (history.reduce((acc, curr) => acc + (curr.confidence || 1.0), 0) / history.length) * 100
    : 100;

  const getDocIcon = (type: string) => {
    const tVal = type.toUpperCase();
    if (tVal.includes('CADASTRAL') || tVal.includes('SỔ ĐỎ') || tVal.includes('LAND')) {
      return <Map className="w-5 h-5 text-primary" />;
    } else if (tVal.includes('CONTRACT') || tVal.includes('HỢP ĐỒNG')) {
      return <Briefcase className="w-5 h-5 text-accent-warm" />;
    } else if (tVal.includes('INVOICE') || tVal.includes('HÓA ĐƠN')) {
      return <FileSpreadsheet className="w-5 h-5 text-green-500" />;
    }
    return <FileText className="w-5 h-5 text-muted-foreground" />;
  };

  const getDocTypeLabel = (type: string) => {
    const tVal = type.toUpperCase();
    if (tVal.includes('CADASTRAL') || tVal.includes('SỔ ĐỎ') || tVal.includes('LAND')) {
      return locale === 'vi' ? 'Sổ đỏ / Bản đồ' : 'Land Certificate';
    }
    if (tVal.includes('CONTRACT')) {
      return locale === 'vi' ? 'Hợp đồng pháp lý' : 'Legal Contract';
    }
    if (tVal.includes('INVOICE')) {
      return locale === 'vi' ? 'Hóa đơn tài chính' : 'Financial Invoice';
    }
    return locale === 'vi' ? 'Tài liệu khác' : 'Other Document';
  };

  return (
    <div className="flex-1 flex flex-col h-full w-full bg-background overflow-hidden relative">
      {/* Header */}
      <header className="h-20 shrink-0 border-b border-border flex items-center justify-between px-8 bg-card/50 backdrop-blur-md z-10">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center border border-primary/20 shadow-inner">
            <Database className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-base md:text-xl font-black text-foreground tracking-wider uppercase font-serif">
              {t('history.title')}
            </h1>
            <p className="text-xs text-muted-foreground font-semibold uppercase tracking-widest opacity-85 mt-1">
              {t('history.subtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button 
            variant="outline" 
            size="icon" 
            onClick={fetchHistory}
            className="h-10 w-10 rounded-xl text-muted-foreground hover:text-foreground border-border hover:bg-muted"
            title={locale === 'vi' ? 'Tải lại lịch sử' : 'Reload History'}
          >
            <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
          </Button>

          <Button 
            variant="ghost" 
            size="icon" 
            onClick={onClose}
            className="h-10 w-10 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            <X className="w-5 h-5" />
          </Button>
        </div>
      </header>

      {/* Content body */}
      <div className="flex-1 overflow-y-auto p-8 md:p-12 space-y-10 custom-scrollbar">
        
        {/* Quick Stats Grid */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          
          {/* Stat 1: Total Digitized */}
          <div className="bg-card border border-border/60 rounded-3xl p-6 shadow-sm flex items-center gap-5 surface-elite relative overflow-hidden">
            <div className="absolute top-0 right-0 w-[120px] h-[120px] bg-primary/5 rounded-full blur-[40px] pointer-events-none" />
            <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
              <FileText className="w-7 h-7 text-primary" />
            </div>
            <div>
              <p className="text-xs md:text-sm font-bold text-muted-foreground uppercase tracking-widest">
                {t('history.total_docs')}
              </p>
              <h3 className="text-2xl md:text-3xl font-black text-foreground font-mono mt-1">{totalProcessed}</h3>
            </div>
          </div>

          {/* Stat 2: Cadastral Docs */}
          <div className="bg-card border border-border/60 rounded-3xl p-6 shadow-sm flex items-center gap-5 surface-elite relative overflow-hidden">
            <div className="absolute top-0 right-0 w-[120px] h-[120px] bg-emerald-500/5 rounded-full blur-[40px] pointer-events-none" />
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
              <Map className="w-7 h-7 text-emerald-500" />
            </div>
            <div>
              <p className="text-xs md:text-sm font-bold text-muted-foreground uppercase tracking-widest">
                {t('history.red_books')}
              </p>
              <h3 className="text-2xl md:text-3xl font-black text-foreground font-mono mt-1">{cadastralCount}</h3>
            </div>
          </div>

          {/* Stat 3: Avg Accuracy */}
          <div className="bg-card border border-border/60 rounded-3xl p-6 shadow-sm flex items-center gap-5 surface-elite relative overflow-hidden">
            <div className="absolute top-0 right-0 w-[120px] h-[120px] bg-accent-warm/5 rounded-full blur-[40px] pointer-events-none" />
            <div className="w-14 h-14 rounded-2xl bg-accent-warm/10 border border-accent-warm/20 flex items-center justify-center">
              <TrendingUp className="w-7 h-7 text-accent-warm" />
            </div>
            <div>
              <p className="text-xs md:text-sm font-bold text-muted-foreground uppercase tracking-widest">
                {t('history.avg_trust')}
              </p>
              <h3 className="text-2xl md:text-3xl font-black text-foreground font-mono mt-1">{averageConfidence.toFixed(1)}%</h3>
            </div>
          </div>

        </section>

        {/* Search & Filter Toolbar */}
        <section className="bg-card border border-border/50 rounded-2xl p-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-sm">
          {/* Search bar */}
          <div className="relative w-full md:w-96">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-muted-foreground" />
            <Input
              type="text"
              placeholder={t('history.search_placeholder')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-11 h-11 text-sm bg-background border-border rounded-xl w-full focus:ring-2 focus:ring-primary/20"
            />
          </div>

          {/* Type filters */}
          <div className="flex gap-2 w-full md:w-auto overflow-x-auto">
            {[
              { id: 'ALL', label: t('history.filter_all') },
              { id: 'CADASTRAL', label: t('history.filter_red') },
              { id: 'CONTRACT', label: t('history.filter_contract') },
              { id: 'INVOICE', label: t('history.filter_invoice') },
            ].map((btn) => (
              <Button
                key={btn.id}
                type="button"
                variant={docTypeFilter === btn.id ? 'default' : 'outline'}
                onClick={() => setDocTypeFilter(btn.id)}
                className={cn(
                  "h-10 px-5 text-xs font-black uppercase tracking-wider rounded-xl transition-pro border-border whitespace-nowrap",
                  docTypeFilter === btn.id 
                    ? "bg-primary text-white" 
                    : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                {btn.label}
              </Button>
            ))}
          </div>
        </section>

        {/* History List Table / Grid */}
        <section className="bg-card border border-border/60 rounded-3xl overflow-hidden shadow-sm surface-elite">
          {loading ? (
            <div className="flex flex-col items-center justify-center p-24 gap-3 text-muted-foreground">
              <Loader2 className="w-10 h-10 animate-spin text-primary" />
              <p className="text-sm font-bold uppercase tracking-widest mt-2">{t('history.loading')}</p>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-24 text-muted-foreground">
              <FileText className="w-16 h-16 opacity-15 mb-4" />
              <p className="text-sm font-black uppercase tracking-wider">{t('history.no_records')}</p>
              <p className="text-xs text-muted-foreground opacity-70 mt-1">{t('history.no_records_sub')}</p>
            </div>
          ) : (
            <div className="divide-y divide-border/40">
              {filteredHistory.map((item, idx) => {
                const defaultName = locale === 'vi' ? 'Tài liệu không tên' : 'Unnamed Document';
                const name = item.filename || item.fileName || item.name || item.metadata?.filename || defaultName;
                const type = item.documentType || item.document_type || item.type || 'OTHER';
                const confidence = item.confidence || 1.0;
                const timestamp = item.createdAt;

                return (
                  <div
                    key={idx}
                    onClick={() => onSelect(item)}
                    className="flex items-center justify-between p-6 hover:bg-muted/30 cursor-pointer group transition-all"
                  >
                    {/* Document Icon & Details */}
                    <div className="flex items-center gap-5 flex-1 min-w-0 pr-4">
                      <div className="w-12 h-12 rounded-xl bg-muted border border-border/50 flex items-center justify-center shrink-0 group-hover:bg-primary/10 group-hover:border-primary/20 transition-all shadow-sm">
                        {getDocIcon(type)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm md:text-base font-bold text-foreground truncate group-hover:text-primary transition-colors max-w-[600px]">
                          {name}
                        </h4>
                        <div className="flex flex-wrap gap-x-5 gap-y-1.5 items-center mt-1.5 text-xs text-muted-foreground font-semibold">
                          <span className="flex items-center gap-1">
                            <Badge variant="outline" className="text-[10px] font-black uppercase border-border/65 bg-background">
                              {getDocTypeLabel(type)}
                            </Badge>
                          </span>
                          <span className="flex items-center gap-1">
                            {locale === 'vi' ? 'Độ tự tin: ' : 'Confidence: '}
                            <span className={cn(
                              "font-mono font-bold",
                              confidence >= 0.85 ? "text-emerald-500" : (confidence >= 0.7 ? "text-accent-warm" : "text-destructive")
                            )}>
                              {(confidence * 100).toFixed(1)}%
                            </span>
                          </span>
                          {timestamp && (
                            <span className="flex items-center gap-1 opacity-75">
                              <Calendar className="w-3.5 h-3.5" />
                              {format(new Date(timestamp), 'dd/MM/yyyy HH:mm')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-10 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 border-border text-muted-foreground group-hover:border-primary/30 group-hover:text-primary transition-pro"
                      >
                        <Eye className="w-4 h-4" /> {t('history.open_record')}
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={(e) => handleDelete(e, item.predictionId || item._id)}
                        className="h-10 w-10 rounded-xl text-destructive hover:bg-destructive/10 shrink-0"
                        title={t('history.delete_record')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>

                  </div>
                );
              })}
            </div>
          )}
        </section>

      </div>
    </div>
  );
}
