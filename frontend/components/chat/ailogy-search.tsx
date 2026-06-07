'use client';

import { useState, useEffect, Fragment, useRef } from 'react';
import {
  Search, FileText, LayoutGrid, SearchCode,
  AlertCircle, ChevronDown, Download, ChevronRight
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { apiClient } from '@/lib/api/client';
import {
  Table, TableBody, TableCell,
  TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { 
  Filter, 
  RotateCcw, 
  FileDown, 
  History,
  Map as MapIcon,
  Tag,
  Calendar as CalendarIcon,
  User as UserIconSmall
} from 'lucide-react';

/* ─────────────────────────── CSS tokens ─────────────────────────── */


/* ─────────────────────────── helpers ─────────────────────────── */
const FILTER_GROUPS = [
  { label: 'Tờ / Thửa', items: ['Tìm theo thửa đất', 'Tìm theo bản đồ'] },
  { label: 'Số GCN', items: ['Tìm theo số phát hành', 'Tìm theo mã hồ sơ'] },
];

/* ─────────────────────────── component ─────────────────────────── */
interface AilogySearchProps {
  onSearch: (query: string, filters?: any) => void;
  onSelectDoc: (id: string) => void;
  loading?: boolean;
  searchResults?: any[];
}

export default function AilogySearch({
  onSearch, onSelectDoc, loading, searchResults = [],
}: AilogySearchProps) {
  const [query, setQuery] = useState('');
  const [recentDocs, setRecentDocs] = useState<any[]>([]);
  const [isReranking, setIsReranking] = useState(false);
  const [headerExpanded, setHeaderExpanded] = useState(true);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const lastScrollTopRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Advanced Filter State
  const initialFilters = {
    doc_type: '',
    date_from: '',
    date_to: '',
    owner_name: '',
    gender: '',
    id_number: '',
    organization: '',
    org_code: '',
    parcel_number: '',
    map_number: '',
    address: '',
    commune_code: '',
    land_purpose: '',
    has_attachment: '',
    status: '',
    area_from: '',
    area_to: '',
    doc_id: '',
  };
  const [filters, setFilters] = useState(initialFilters);

  /* Auto-collapse/expand on scroll */
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const currentScrollTop = container.scrollTop;
      const delta = currentScrollTop - lastScrollTopRef.current;
      
      // Expand: At the top OR scrolling up strongly
      if (currentScrollTop <= 10 || delta < -15) {
        setHeaderExpanded(true);
      } 
      // Collapse: Scrolled past initial zone AND scrolling down
      else if (currentScrollTop > 80 && delta > 15) {
        setHeaderExpanded(false);
      }
      
      lastScrollTopRef.current = currentScrollTop <= 0 ? 0 : currentScrollTop;
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, []);

  /* collapse header when results arrive */
  useEffect(() => {
    if (searchResults && searchResults.length > 0) setHeaderExpanded(false);
  }, [searchResults]);

  /* fetch recent docs on mount */
  useEffect(() => {
    apiClient.listRecentDocuments(8)
      .then(setRecentDocs)
      .catch(console.error);
  }, []);

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    onSearch(query, filters);
  };

  const handleReset = () => {
    setQuery('');
    setFilters(initialFilters);
    onSearch('', initialFilters);
  };

  const handleRerank = async () => {
    if (!query || searchResults.length < 2) return;
    setIsReranking(true);
    try {
      const docs = searchResults.map(d => JSON.stringify(d.extracted_data || d.filename));
      await apiClient.rerank(query, docs);
      onSearch(query, filters);
    } catch { /* silent */ } finally {
      setIsReranking(false);
    }
  };

  const handleExport = (doc: any) => {
    // Professional PL03 Export (Simulated PDF download style)
    const d = doc.extracted_data || {};
    const txt = [
      'BÁO CÁO TRÍCH LỤC THÔNG TIN ĐỊA CHÍNH (VERITAS AI) - PHỤ LỤC 03',
      '═'.repeat(60),
      `MÃ HỒ SƠ: ${doc.doc_code || doc.id}`,
      `NGÀY CẤP: ${d.thong_tin_gcn?.ngay_ky_cap || 'N/A'}`,
      `TÊN FILE GỐC: ${doc.filename}`,
      `THỜI ĐIỂM TRÍCH XUẤT: ${new Date().toLocaleString('vi-VN')}`,
      '═'.repeat(60),
      '',
      'I. THÔNG TIN CHỦ SỞ HỮU',
      `  - Họ và tên:      ${d.chu_so_huu?.ho_ten || 'N/A'}`,
      `  - Năm sinh:       ${d.chu_so_huu?.nam_sinh || 'N/A'}`,
      `  - CMND/CCCD/Hộ chiếu: ${d.chu_so_huu?.cmnd_so || 'N/A'}`,
      `  - Địa chỉ thường trú:  ${d.chu_so_huu?.dia_chi_thuong_tru || 'N/A'}`,
      '',
      'II. THÔNG TIN THỬA ĐẤT',
      `  - Thửa đất số:    ${d.thua_dat?.thua_dat_so || 'N/A'}`,
      `  - Tờ bản đồ số:   ${d.thua_dat?.to_ban_do_so || 'N/A'}`,
      `  - Địa chỉ thửa đất: ${d.thua_dat?.dia_chi || 'N/A'}`,
      `  - Diện tích pháp lý: ${d.thua_dat?.dien_tich_phap_ly || 'N/A'}`,
      `  - Hình thức sử dụng: ${d.thua_dat?.hinh_thuc_su_dung || 'N/A'}`,
      `  - Mục đích sử dụng:  ${d.thua_dat?.muc_dich_su_dung || 'N/A'}`,
      `  - Thời hạn sử dụng:  ${d.thua_dat?.thoi_han_su_dung || 'N/A'}`,
      `  - Nguồn gốc:      ${d.thua_dat?.nguon_goc || 'N/A'}`,
      '',
      'III. TÀI SẢN GẮN LIỀN VỚI ĐẤT',
      `  - Loại nhà ở:     ${d.nha_o?.loai_nha || 'N/A'}`,
      `  - Diện tích xây dựng: ${d.nha_o?.dien_tich_xay_dung_cu || 'N/A'}`,
      `  - Diện tích sàn:   ${d.nha_o?.dien_tich_san_cu || 'N/A'}`,
      `  - Cấp (Hạng):     ${d.nha_o?.cap_hang || 'N/A'}`,
      '',
      'IV. GHI CHÚ VÀ BIẾN ĐỘNG',
      `${d.lich_su_bien_dong?.map((b:any) => `  [${b.ngay_ky}] ${b.noi_dung}`).join('\n') || '  Không có thông tin biến động'}`,
      '',
      '═'.repeat(60),
      'TRÍCH XUẤT BỞI HỆ THỐNG VERITAS LAND INTELLIGENCE V2.0',
      'Cơ quan: AILOGY Digital Command Center',
      '═'.repeat(60),
    ].join('\n');

    const url = URL.createObjectURL(new Blob([txt], { type: 'application/pdf' })); // Faking PDF type for browser download behavior if possible
    Object.assign(document.createElement('a'), {
      href: url, 
      download: `PL03_TRICH_LUC_${doc.doc_code || doc.id}.pdf`,
    }).click();
    URL.revokeObjectURL(url);
  };

  /* display list – prefer search results, fall back to recents */
  const displayDocs = searchResults.length > 0 ? searchResults : recentDocs;
  const hasResults = displayDocs.length > 0;
  const isSearch = searchResults.length > 0;

  return (
    <>


      <div className="search-root h-full overflow-y-auto custom-scrollbar" ref={scrollContainerRef}>
        {/* ── HERO ── */}
        <div className={cn('search-hero', headerExpanded ? 'search-hero--expanded' : 'search-hero--collapsed')}>
          <div className="search-hero__inner">

            {/* Heading */}
            <div className={cn('search-heading', !headerExpanded && 'search-heading--collapsed')}>
              <div className="search-heading__eyebrow text-accent-warm">
                Veritas Engine
              </div>
              <h1 className="search-heading__title font-serif">
                Tra cứu hồ sơ <em>Địa Chính</em>
              </h1>
              <p className="search-heading__sub">
                Hệ thống AI trích xuất dữ liệu đất đai thời gian thực
              </p>
            </div>

            {/* Bar */}
            <form className="w-full flex flex-col gap-3" onSubmit={handleSearch}>
              {/* Primary Search Row */}
              <div className="search-bar relative">
                <div className="search-bar__input-wrap">
                  <Search className="w-4 h-4 text-primary/40" />
                  <input
                    className="search-bar__input"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Tìm theo số phát hành, số vào sổ, tên chủ sử dụng..."
                  />
                </div>

                <div className="flex items-center gap-2 pr-2">
                  <Sheet open={isFilterOpen} onOpenChange={setIsFilterOpen}>
                    <SheetTrigger asChild>
                      <Button variant="ghost" className="h-9 px-3 rounded-full flex items-center gap-2 text-[10px] font-black text-slate-500 hover:bg-slate-100 uppercase tracking-widest">
                        <Filter className="w-3.5 h-3.5" /> Bộ lọc
                      </Button>
                    </SheetTrigger>
                    {/* ... sheet content stays same ... */}
                    <SheetContent side="right" className="w-[450px] sm:max-w-[450px] p-0 border-l border-border bg-background custom-scrollbar overflow-y-auto">
                      <SheetHeader className="p-6 border-b border-border bg-muted/30">
                        <SheetTitle className="text-xl font-black text-foreground font-serif flex items-center gap-3">
                          <Filter className="w-5 h-5 text-primary" /> BỘ LỌC NÂNG CAO
                        </SheetTitle>
                        <SheetDescription className="text-xs font-bold text-muted-foreground uppercase tracking-widest mt-2">
                          Thu hẹp tập hồ sơ địa chính
                        </SheetDescription>
                      </SheetHeader>
                      
                      <div className="p-6 space-y-6">
                        {/* Filters Content mapping from the provided HTML */}
                        <div className="space-y-4">
                          <div className="grid grid-cols-1 gap-4">
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Loại hồ sơ</Label>
                              <select 
                                className="w-full h-11 rounded-xl border border-border bg-input px-3 text-xs font-bold outline-none ring-primary/5 focus:ring-4 focus:border-primary transition-all text-foreground"
                                value={filters.doc_type}
                                onChange={e => setFilters({...filters, doc_type: e.target.value})}
                              >
                                <option value="">Tất cả loại hồ sơ</option>
                                <option value="gcn">GCN</option>
                                <option value="mixed_profile">Hồ sơ hỗn hợp</option>
                                <option value="identity_bundle">Bộ định danh</option>
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Ngày cấp từ</Label>
                              <Input 
                                type="date" 
                                className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                                value={filters.date_from}
                                onChange={e => setFilters({...filters, date_from: e.target.value})}
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Ngày cấp đến</Label>
                              <Input 
                                type="date" 
                                className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                                value={filters.date_to}
                                onChange={e => setFilters({...filters, date_to: e.target.value})}
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Tên chủ sử dụng</Label>
                            <Input 
                              placeholder="Nguyễn Văn A" 
                              className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                              value={filters.owner_name}
                              onChange={e => setFilters({...filters, owner_name: e.target.value})}
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Giới tính</Label>
                              <select 
                                className="w-full h-11 rounded-xl border border-border bg-input px-3 text-xs font-bold outline-none ring-primary/5 focus:ring-4 focus:border-primary transition-all text-foreground"
                                value={filters.gender}
                                onChange={e => setFilters({...filters, gender: e.target.value})}
                              >
                                <option value="">Tất cả</option>
                                <option value="Nam">Nam</option>
                                <option value="Nữ">Nữ</option>
                              </select>
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Số định danh</Label>
                              <Input 
                                placeholder="0123..." 
                                className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                                value={filters.id_number}
                                onChange={e => setFilters({...filters, id_number: e.target.value})}
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Tổ chức</Label>
                            <Input 
                              placeholder="Tên tổ chức" 
                              className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                              value={filters.organization}
                              onChange={e => setFilters({...filters, organization: e.target.value})}
                            />
                          </div>
                          
                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Mã / MST tổ chức</Label>
                            <Input 
                              placeholder="Mã tổ chức" 
                              className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                              value={filters.org_code}
                              onChange={e => setFilters({...filters, org_code: e.target.value})}
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Số thửa</Label>
                              <Input 
                                className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                                value={filters.parcel_number}
                                onChange={e => setFilters({...filters, parcel_number: e.target.value})}
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Số tờ</Label>
                              <Input 
                                className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                                value={filters.map_number}
                                onChange={e => setFilters({...filters, map_number: e.target.value})}
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Địa chỉ</Label>
                            <Input 
                              placeholder="Địa chỉ chuẩn hoá hoặc địa chỉ cũ" 
                              className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                              value={filters.address}
                              onChange={e => setFilters({...filters, address: e.target.value})}
                            />
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Mã ĐVHC cấp xã</Label>
                            <Input 
                              placeholder="Mã xã/phường" 
                              className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                              value={filters.commune_code}
                              onChange={e => setFilters({...filters, commune_code: e.target.value})}
                            />
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Mục đích sử dụng đất</Label>
                            <Input 
                              placeholder="ONT, CLN..." 
                              className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                              value={filters.land_purpose}
                              onChange={e => setFilters({...filters, land_purpose: e.target.value})}
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Có đính kèm</Label>
                              <select 
                                className="w-full h-11 rounded-xl border border-border bg-input px-3 text-xs font-bold outline-none ring-primary/5 focus:ring-4 focus:border-primary transition-all text-foreground"
                                value={filters.has_attachment}
                                onChange={e => setFilters({...filters, has_attachment: e.target.value})}
                              >
                                <option value="">Tất cả</option>
                                <option value="yes">Có</option>
                                <option value="no">Không</option>
                              </select>
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Trạng thái</Label>
                              <select 
                                className="w-full h-11 rounded-xl border border-border bg-input px-3 text-xs font-bold outline-none ring-primary/5 focus:ring-4 focus:border-primary transition-all text-foreground"
                                value={filters.status}
                                onChange={e => setFilters({...filters, status: e.target.value})}
                              >
                                <option value="">Tất cả</option>
                                <option value="pending">Chờ xử lý</option>
                                <option value="uploading">Đang tải lên</option>
                                <option value="processing">Đang OCR</option>
                                <option value="extracting">Đang trích xuất</option>
                                <option value="completed">Hoàn thành</option>
                                <option value="failed">Lỗi</option>
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Diện tích từ</Label>
                              <Input 
                                type="number" 
                                className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                                value={filters.area_from}
                                onChange={e => setFilters({...filters, area_from: e.target.value})}
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Diện tích đến</Label>
                              <Input 
                                type="number" 
                                className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                                value={filters.area_to}
                                onChange={e => setFilters({...filters, area_to: e.target.value})}
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-wider">Mã hồ sơ</Label>
                            <Input 
                              placeholder="HS-..." 
                              className="rounded-xl h-11 border-border bg-input text-xs font-bold" 
                              value={filters.doc_id}
                              onChange={e => setFilters({...filters, doc_id: e.target.value})}
                            />
                          </div>
                        </div>

                      </div>

                      <div className="sticky bottom-0 p-6 bg-background border-t border-border flex gap-3">
                         <Button 
                           variant="outline" 
                           className="flex-1 h-12 rounded-xl text-xs font-bold uppercase tracking-widest border-border text-muted-foreground hover:bg-muted"
                           onClick={() => setFilters(initialFilters)}
                         >
                           Làm mới
                         </Button>
                         <Button 
                           className="flex-1 h-12 rounded-xl text-xs font-bold uppercase tracking-widest btn-elite bg-primary text-primary-foreground"
                           onClick={() => {
                             setIsFilterOpen(false);
                             handleSearch();
                           }}
                         >
                           Áp dụng
                         </Button>
                      </div>
                    </SheetContent>
                  </Sheet>

                  <div className="search-bar__divider h-6" />

                  <Button 
                    onClick={() => handleSearch()}
                    disabled={!!loading}
                    className="search-bar__submit"
                  >
                    {loading ? <SearchCode className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4 font-black" />}
                    TÌM KIẾM
                  </Button>
                </div>
              </div>

              {/* Secondary Utility Row */}
              <div className="flex items-center justify-between px-2">
                <div className="flex items-center gap-6">
                  {/* Quick Filters / Tips as Breadcrumbs */}
                  <div className="flex items-center gap-3">
                    <span className="text-[9px] font-black text-muted-foreground uppercase tracking-widest">Gợi ý:</span>
                    <div className="flex flex-wrap gap-2">
                       <button type="button" onClick={() => setQuery('Số phát hành')} className="text-[9px] font-bold text-muted-foreground hover:text-primary transition-colors underline decoration-border underline-offset-4">Tra cứu đa trường</button>
                       <button type="button" onClick={() => setIsFilterOpen(true)} className="text-[9px] font-bold text-muted-foreground hover:text-primary transition-colors underline decoration-border underline-offset-4">Lọc chuyên sâu</button>
                       <button type="button" onClick={() => displayDocs[0] && handleExport(displayDocs[0])} className="text-[9px] font-bold text-primary/70 hover:text-primary transition-colors underline decoration-primary/20 underline-offset-4">Xuất báo cáo PL03</button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button 
                    variant="ghost" 
                    size="sm"
                    onClick={handleReset}
                    className="h-8 px-3 rounded-full text-[10px] font-bold text-muted-foreground hover:text-foreground transition-pro active:scale-95"
                  >
                    <RotateCcw className="w-3 h-3" /> Làm mới
                  </Button>

                  <div className="w-1 h-1 rounded-full bg-border" />

                  <Button 
                    variant="ghost" 
                    size="sm"
                    onClick={() => displayDocs[0] && handleExport(displayDocs[0])}
                    className="h-8 px-3 rounded-full text-[10px] font-bold text-primary/60 hover:text-primary transition-pro active:scale-95"
                  >
                    <FileDown className="w-3.5 h-3.5" /> Xuất dữ liệu
                  </Button>
                </div>
              </div>
          </form>
        </div>

          {/* Collapse toggle */}
          <button
            type="button"
            className="search-hero__toggle"
            onClick={() => setHeaderExpanded(v => !v)}
          >
            Thu gọn
            <ChevronDown
              size={14}
              style={{ transform: headerExpanded ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.35s ease' }}
            />
          </button>
        </div>

        {/* ── BODY ── */}
        <div className="search-body">
          <div className="search-body__inner">

            {/* Empty state */}
            {!hasResults && !query && (
              <div className="search-empty">
                <div className="search-empty__icon text-accent-warm">
                  <SearchCode size={28} />
                </div>
                <h2 className="search-empty__title text-accent-warm">Search Database</h2>
                <p className="search-empty__sub">
                  Nhập thông tin tra cứu để hệ thống Veritas Engine trích xuất
                  dữ liệu địa chính chính xác.
                </p>
              </div>
            )}

            {/* Results / Recent */}
            {hasResults && (
              <div className="search-results">
                {/* Header */}
                <div className="search-results__header">
                  <div className="search-results__meta">
                    <div className="search-results__icon">
                      <LayoutGrid size={17} />
                    </div>
                    <div>
                      <span className="search-results__label">
                        {isSearch ? 'Kết quả tìm kiếm' : 'Hồ sơ gần đây'}
                      </span>
                      <span className="search-results__count">
                        Hiển thị {displayDocs.length} tài liệu
                      </span>
                    </div>
                  </div>

                  {isSearch && searchResults.length > 1 && (
                    <button
                      type="button"
                      className="search-results__rerank"
                      onClick={handleRerank}
                      disabled={isReranking}
                    >
                      {isReranking ? 'Đang tối ưu…' : 'Tối ưu AI Rerank'}
                    </button>
                  )}
                </div>

                {/* Table */}
                <div style={{ overflowX: 'auto' }}>
                  <table className="search-table">
                    <thead>
                      <tr>
                        <th>Mã GCN / Hồ sơ</th>
                        <th>Người sở hữu</th>
                        <th>Địa chỉ thửa đất</th>
                        <th style={{ textAlign: 'center' }}>Diện tích</th>
                        <th style={{ textAlign: 'center' }}>Tùy chọn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayDocs.map(doc => {
                        const d = doc.extracted_data || {};
                        const id = doc.doc_id || doc.id;
                        const name = d.chu_so_huu?.ho_ten || '?';
                        return (
                          <tr key={id}>
                            <td>
                              <div className="search-table__code">{doc.doc_code || 'CHƯA CÓ MÃ'}</div>
                              <div className="search-table__sub">
                                <FileText size={10} />
                                {doc.hs_code || id?.slice(0, 8)}
                              </div>
                            </td>
                            <td>
                              <div className="search-table__avatar">
                                <div className="search-table__initials">{name.charAt(0)}</div>
                                <span className="search-table__name">{name === '?' ? 'N/A' : name}</span>
                              </div>
                            </td>
                            <td>
                              <div className="search-table__addr">
                                {d.thua_dat?.dia_chi || 'Dữ liệu địa chỉ chưa cập nhật'}
                              </div>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <span className="search-table__badge">
                                {d.thua_dat?.dien_tich_phap_ly || '0 m²'}
                              </span>
                            </td>
                            <td>
                              <div className="search-table__actions">
                                <button
                                  type="button"
                                  className="search-table__btn-primary"
                                  onClick={() => onSelectDoc(id)}
                                >
                                  Chi tiết <ChevronRight size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="search-table__btn-icon"
                                  title="Tải trích lục"
                                  onClick={() => handleExport(doc)}
                                >
                                  <Download size={15} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* No search results (after a search with 0 hits) */}
            {!hasResults && query && (
              <div className="search-results">
                <div className="search-nodata">
                  <AlertCircle size={36} style={{ opacity: 0.25 }} />
                  <p className="search-nodata__text">Không tìm thấy kết quả phù hợp</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}