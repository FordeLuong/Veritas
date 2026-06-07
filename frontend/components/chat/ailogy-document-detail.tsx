'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { 
  X, 
  Download, 
  ChevronLeft, 
  ChevronRight, 
  ZoomIn, 
  ZoomOut, 
  RotateCw, 
  FileText, 
  MapPin, 
  Paperclip,
  Plus,
  ExternalLink,
  CheckCircle2,
  History as LucideHistory, 
  AlertCircle,
  Save,
  Table2,
  ClipboardCheck,
  Menu,
  Maximize2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { apiClient } from '@/lib/api/client';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

// Dynamically import ParcelMap to avoid SSR issues with Leaflet
const ParcelMap = dynamic(() => import('./parcel-map'), { 
  ssr: false,
  loading: () => (
    <div className="h-64 w-full bg-muted animate-pulse rounded-md border border-border flex items-center justify-center">
       <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Khởi tạo bản đồ...</span>
    </div>
  )
});

interface AilogyDocumentDetailProps {
  docId: string;
  onClose: () => void;
}

function getField(obj: any, keys: string[]): any {
  if (!obj) return null;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== "") {
      return obj[key];
    }
  }
  return null;
}

export default function AilogyDocumentDetail({ docId, onClose }: AilogyDocumentDetailProps) {
  const [document, setDocument] = useState<any>(null);
  const [ocrText, setOcrText] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [zoom, setZoom] = useState(100);
  
  const [isEditingCode, setIsEditingCode] = useState(false);
  const [newDocCode, setNewDocCode] = useState("");
  const [relatedFiles, setRelatedFiles] = useState<any[]>([]);
  const [uploadingRelated, setUploadingRelated] = useState(false);
  const [relatedDescription, setRelatedDescription] = useState("");
  const [convertingGeo, setConvertingGeo] = useState(false);
  const [geoResult, setGeoResult] = useState<any>(null);
  const [selectedCRS, setSelectedCRS] = useState("TP.HCM (VN-2000)");

  const [convertingAddress, setConvertingAddress] = useState(false);
  const [convertedAddress, setConvertedAddress] = useState<string | null>(null);

  const [imageSrc, setImageSrc] = useState<string>("");
  const [loadingImage, setLoadingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageReloadKey, setImageReloadKey] = useState(0);
  const [thumbnailUrls, setThumbnailUrls] = useState<Record<number, string>>({});
  const [showThumbnails, setShowThumbnails] = useState(true);
  const [structuredResult, setStructuredResult] = useState<any>(null);
  const [canonicalRecord, setCanonicalRecord] = useState<Record<string, any> | null>(null);
  const [canonicalDraft, setCanonicalDraft] = useState("");
  const [canonicalAudit, setCanonicalAudit] = useState<any>(null);
  const [handwritingReview, setHandwritingReview] = useState<any>(null);
  const [ocrPages, setOcrPages] = useState<any>(null);
  const [savingCanonical, setSavingCanonical] = useState(false);
  const [savingReview, setSavingReview] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);

  useEffect(() => {
    setThumbnailUrls({});
    setImageSrc("");
    setImageError(null);
  }, [docId]);

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    const controller = new AbortController();
    const loadImage = async () => {
      if (!docId) return;
      try {
        setLoadingImage(true);
        setImageError(null);
        setImageSrc("");
        const url = await apiClient.getPageImageBlob(docId, currentPage, controller.signal, 12000);
        if (!active) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        if (!url) {
          setImageError("Không thể tải ảnh trang này.");
        }
        setImageSrc(url);
      } catch (err) {
        console.error("Failed to load page image:", err);
        if (active) setImageError("Không thể tải ảnh trang này.");
      } finally {
        if (active) setLoadingImage(false);
      }
    };
    loadImage();

    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [docId, currentPage, imageReloadKey]);

  useEffect(() => {
    if (!docId || pageCount <= 0) return;
    let cancelled = false;

    const loadThumbnails = async () => {
      const nearby = [currentPage - 1, currentPage + 1].filter((page) => page >= 1 && page <= pageCount);
      const firstPages = Array.from({ length: Math.min(pageCount, 6) }, (_, index) => index + 1);
      const pages = Array.from(new Set([...nearby, ...firstPages])).filter((page) => page !== currentPage);

      for (const pageNumber of pages) {
        if (cancelled) continue;
        try {
          const url = await apiClient.getPageImageBlob(docId, pageNumber, undefined, 5000);
          if (cancelled) {
            if (url) URL.revokeObjectURL(url);
            return;
          }
          if (url) {
            setThumbnailUrls((prev) => {
              if (prev[pageNumber]) {
                URL.revokeObjectURL(url);
                return prev;
              }
              return { ...prev, [pageNumber]: url };
            });
          }
        } catch {
          // Thumbnail failures should not block the main page image.
        }
      }
    };

    loadThumbnails();
    return () => {
      cancelled = true;
    };
  }, [docId, pageCount, currentPage]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const [docData, ocrData, pagesData, structuredData, canonicalData, auditData, handwritingData, ocrPagesData] = await Promise.all([
          apiClient.getDocument(docId, undefined, true),
          apiClient.getOcrText(docId),
          apiClient.getPageCount(docId),
          apiClient.getStructuredResult(docId),
          apiClient.getCanonicalRecord(docId),
          apiClient.getCanonicalAuditGrid(docId),
          apiClient.getHandwritingReview(docId),
          apiClient.getOcrPages(docId, 5000)
        ]);
        
        setDocument(docData);
        setOcrText(ocrData.raw_text || "");
        setPageCount(pagesData.page_count || 1);
        setNewDocCode(docData.doc_code || "");
        const firstStructuredRecord = Array.isArray(structuredData)
          ? structuredData[0]
          : structuredData?.records?.[0];
        const effectiveCanonical = canonicalData || firstStructuredRecord?.canonical_record || {};
        setStructuredResult(structuredData);
        setCanonicalRecord(effectiveCanonical || null);
        setCanonicalDraft(JSON.stringify(effectiveCanonical || {}, null, 2));
        setCanonicalAudit(auditData);
        setHandwritingReview(handwritingData);
        setOcrPages(ocrPagesData);
        setRelatedFiles([
          ...((docData.attachments || []) as any[]),
          ...((docData.related_documents || []) as any[]),
        ]);
      } catch (error) {
        console.error("Error fetching document details:", error);
      } finally {
        setLoading(false);
      }
    };

    if (docId) fetchData();
  }, [docId]);

  useEffect(() => {
    const extractedData = document?.extracted_data || {};
    const sourceAddress = extractedData?.thua_dat?.dia_chi_goc || extractedData?.thua_dat?.dia_chi || getField(extractedData, ["dia_chi_goc", "dia_chi", "address"]);
    const hasConverted = extractedData?.thua_dat?.dia_chi_moi || convertedAddress;
    
    if (sourceAddress && !hasConverted && !convertingAddress) {
      let isMounted = true;
      const convert = async () => {
        try {
          setConvertingAddress(true);
          const res = await apiClient.convertAddress(sourceAddress, 'CADASTRAL');
          if (!isMounted) return;
          let newAddr = '';
          if (typeof res === 'string') {
            newAddr = res;
          } else if (res && typeof res === 'object') {
            newAddr = res.converted_address || res.dia_chi_moi || res.address || res.result || res.name || '';
          }
          setConvertedAddress(newAddr || null);
        } catch (err) {
          console.error("Failed to convert address:", err);
        } finally {
          if (isMounted) setConvertingAddress(false);
        }
      };
      convert();
      return () => { isMounted = false; };
    }
  }, [document, convertedAddress, convertingAddress]);

  const handleUpdateCode = async () => {
    try {
      await apiClient.patchDocument(docId, { doc_code: newDocCode });
      setDocument({ ...document, doc_code: newDocCode });
      setIsEditingCode(false);
    } catch (err) {
      console.error("Failed to update doc code:", err);
    }
  };

  const handleUploadRelated = async (file: File) => {
    try {
      setUploadingRelated(true);
      const result = await apiClient.addRelatedFile(docId, file, relatedDescription);
      setRelatedFiles(prev => [...prev, result]);
      setRelatedDescription("");
    } catch (err) {
      console.error("Failed to upload related file:", err);
    } finally {
      setUploadingRelated(false);
    }
  };

  const handleConvertGeo = async (pt: any) => {
    try {
      setConvertingGeo(true);
      const crsMap: any = { "TP.HCM (VN-2000)": "2000_48_3_HCM" };
      const result = await apiClient.convertVN2000({ 
        x: parseFloat(pt.x), 
        y: parseFloat(pt.y), 
        crs: crsMap[selectedCRS] || "2000_48_3_HCM" 
      });
      setGeoResult({ pt, result });
    } catch (err) {
      console.error("Geo conversion failed:", err);
    } finally {
      setConvertingGeo(false);
    }
  };

  const handleSaveCanonical = async () => {
    try {
      setSavingCanonical(true);
      const parsed = JSON.parse(canonicalDraft || "{}");
      const updated = await apiClient.updateCanonicalRecord(docId, {
        canonical_record: parsed,
        change_note: "Updated from AILOGY document detail",
      });
      setCanonicalRecord(parsed);
      if (updated?.normalized_payload || updated?.extracted_data) {
        setDocument(updated);
      }
    } catch (err) {
      console.error("Failed to save canonical record:", err);
    } finally {
      setSavingCanonical(false);
    }
  };

  const handleMarkReviewed = async () => {
    try {
      setSavingReview(true);
      const updated = await apiClient.updateReviewStatus(docId, 'reviewed');
      if (updated) setDocument(updated);
    } catch (err) {
      console.error("Failed to update review status:", err);
    } finally {
      setSavingReview(false);
    }
  };

  const handleExport = async (kind: 'canonical' | 'batch' | 'zip' | 'pl03') => {
    try {
      setExporting(kind);
      if (kind === 'canonical') await apiClient.downloadCanonicalRecordExcel(docId);
      if (kind === 'batch') await apiClient.downloadCanonicalRecordsExcel([docId]);
      if (kind === 'zip') await apiClient.downloadHsqComponentsZip(docId);
      if (kind === 'pl03') await apiClient.exportPL03({ filters: { doc_code: document?.doc_code || undefined } });
    } catch (err) {
      console.error("Export failed:", err);
    } finally {
      setExporting(null);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
          <p className="text-muted-foreground text-xs font-bold uppercase tracking-widest">Đang tải chi tiết hồ sơ...</p>
        </div>
      </div>
    );
  }

  if (!document) return null;

  const extracted = document.extracted_data || {};
  const structuredRecord = Array.isArray(structuredResult)
    ? structuredResult[0]
    : structuredResult?.records?.[0];
  const canonical = canonicalRecord || structuredRecord?.canonical_record || {};
  const normalizedPayload = structuredRecord?.normalized_payload || document.normalized_payload || {};
  const searchProjection = structuredRecord?.search_projection || document.extracted_data || {};
  const primaryParty = normalizedPayload?.parties?.[0] || {};
  const secondaryParty = normalizedPayload?.parties?.[1] || {};
  const primaryParcel = normalizedPayload?.parcels?.[0] || {};
  const primaryLandUse = primaryParcel?.land_uses?.[0] || {};
  const coordTable = extracted.bang_toa_do_goc_ranh || {};
  const normalizedPoints = Array.isArray(primaryParcel?.vn2000_points) ? primaryParcel.vn2000_points : [];
  const coordPoints = Array.isArray(coordTable.diem_chi_tiet) && coordTable.diem_chi_tiet.length > 0
    ? coordTable.diem_chi_tiet
    : normalizedPoints.map((pt: any, index: number) => ({ diem: index + 1, x: pt.x, y: pt.y }));
  const coordCenter = coordTable.wgs84_center || extracted.thua_dat?.wgs84_pos || null;
  const coordMapsUrl = coordTable.google_maps_url || coordCenter?.google_maps_url || (
    coordCenter?.lat && coordCenter?.lng ? `https://www.google.com/maps?q=${coordCenter.lat},${coordCenter.lng}` : null
  );
  
  const nameKeys = ["ho_ten", "fullname", "owner_name", "ten_chu_ho_so", "ten", "chu_ho_so", "ho_va_ten"];
  const idKeys = ["cmnd_so", "cccd_so", "id_number", "passport_number", "so_cccd", "so_cmnd", "so_dinh_danh", "so_id", "so_ho_chieu", "so_giay_to", "so_passport", "passport_no", "id_card_number", "identity_card_no", "id_card", "ident", "number"];
  const dobKeys = ["ngay_sinh", "dob", "date_of_birth", "nam_sinh"];
  const hometownKeys = ["que_quan", "hometown", "nguyen_quan", "noi_sinh", "pob", "place_of_birth", "quê_quán", "nguyên_quán"];
  const addressKeys = ["dia_chi_goc", "dia_chi", "dia_chi_thuong_tru", "noi_thuong_tru", "dia_chi_cu_tru", "address", "residence"];

  const legacyOwnerName = Array.isArray(extracted.chu_so_huu)
    ? extracted.chu_so_huu.map((o: any) => getField(o, nameKeys)).filter(Boolean).join(" & ")
    : (getField(extracted.chu_so_huu, nameKeys) || getField(extracted, nameKeys));
  const legacyOwnerId = Array.isArray(extracted.chu_so_huu)
    ? extracted.chu_so_huu.map((o: any) => getField(o, idKeys)).filter(Boolean).join(", ")
    : (getField(extracted.chu_so_huu, idKeys) || getField(extracted, idKeys));

  const ownerName = canonical.c009_primary_party_full_name || primaryParty.full_name || searchProjection.owner_name || legacyOwnerName || "---";
  const ownerId = canonical.c014_primary_party_identity_number || primaryParty.personal_id || searchProjection.personal_id || legacyOwnerId || "---";
  const dob = canonical.c011_thong_tin_chu_su_dung_ngay_thang_nam_sinh || primaryParty.date_of_birth || getField(extracted, dobKeys) || (extracted.chu_so_huu && getField(extracted.chu_so_huu, dobKeys)) || "---";
  const hometown = canonical.c021_thong_tin_chu_su_dung_xa_huyen_tinh || canonical.c022_thong_tin_chu_su_dung_ia_chi_ay_u || primaryParty.permanent_address || getField(extracted, hometownKeys) || (extracted.chu_so_huu && getField(extracted.chu_so_huu, hometownKeys)) || "---";
  const spouseName = canonical.c026_thong_tin_vo_chong_thuc_hien_ieu_chinh_tuong_tu_nhu_nhom_thong_tin_chu_su_dung_ho_va_ten || secondaryParty.full_name || "";
  const spouseId = canonical.c031_thong_tin_vo_chong_thuc_hien_ieu_chinh_tuong_tu_nhu_nhom_thong_tin_chu_su_dung_so_giay_to || secondaryParty.personal_id || "";
  const plotNumber = canonical.c043_parcel_plot_number || primaryParcel.plot_number_on_certificate || searchProjection.plot_number || extracted.thua_dat?.thua_dat_so || "---";
  const mapNumber = canonical.c044_parcel_map_sheet_number || primaryParcel.map_sheet_number_on_certificate || searchProjection.map_number || extracted.thua_dat?.to_ban_do_so || "---";
  const legalArea = canonical.c053_parcel_legal_area_sqm || primaryParcel.area_sqm || searchProjection.area_sqm || extracted.thua_dat?.dien_tich_phap_ly || "---";
  const landPurpose = primaryLandUse.purpose || searchProjection.land_use_purpose || canonical.c060_thong_tin_thua_at_chi_tiet || extracted.thua_dat?.muc_dich_su_dung || "---";
  const landPurposeCode = primaryLandUse.purpose_code || canonical.c054_land_use_purpose_code_1 || "";
  const parcelAddress = canonical.c090_parcel_full_address || primaryParcel.address || searchProjection.address || extracted.thua_dat?.dia_chi_goc || extracted.thua_dat?.dia_chi || getField(extracted, addressKeys) || "";
  const normalizedParcelAddress = primaryParcel.standardized_address || searchProjection.suggested_address || extracted.thua_dat?.dia_chi_moi || convertedAddress || "";
  const certificateSerial = canonical.c002_certificate_serial || normalizedPayload?.certificate?.certificate_serial || searchProjection.certificate_number || "";
  const issueDate = canonical.c098_certificate_issue_date || normalizedPayload?.certificate?.issue_date || searchProjection.issue_date || "";

  const isIdentityBundle = document.doc_type === 'identity_bundle' || (
    (!plotNumber || plotNumber === "---") &&
    (ownerName !== "---" || ownerId !== "---" || ocrText.includes("Citizen Identity Card") || ocrText.includes("Identity Card") || ocrText.includes("passport"))
  );

  return (
    <div className="fixed inset-0 z-50 bg-[#f6f8fb] flex flex-col font-sans selection:bg-primary/20 selection:text-primary">
      {/* Professional Header */}
      <header className="h-16 bg-slate-950 text-white border-b border-slate-800 flex items-center justify-between px-5 shrink-0 z-20 shadow-lg">
        <div className="flex items-center gap-4 flex-1 min-w-0">
          <div className="w-10 h-10 rounded-lg border border-white/10 bg-white/10 flex items-center justify-center text-blue-300 shrink-0 shadow-sm">
            <FileText size={18} />
          </div>
          <div className="min-w-0">
            <h1 className="font-black text-white truncate max-w-[460px] tracking-tight text-[15px]">
              {document.filename}
            </h1>
            <div className="flex items-center gap-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">
              <span className="flex items-center gap-1"><MapPin size={10} className="text-primary/60" /> {plotNumber}/{mapNumber}</span>
              <span className="opacity-30">•</span>
              <span>{(document.file_size / 1024 / 1024).toFixed(1)} MB</span>
              {certificateSerial && (
                <>
                  <span className="opacity-30">â€¢</span>
                  <span>{certificateSerial}</span>
                </>
              )}
              <span className="opacity-30">•</span>
              <span className="text-blue-300 tracking-normal font-black uppercase">OCR Complete</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="hidden lg:flex items-center gap-3 border-r border-white/10 pr-4 mr-1">
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest opacity-50">MÃ HỒ SƠ</span>
            {isEditingCode ? (
              <div className="flex items-center gap-2">
                <input 
                  autoFocus
                  className="w-36 h-8 text-[11px] px-3 bg-white border border-slate-200 rounded-md focus:ring-2 focus:ring-blue-100 focus:border-primary outline-none font-bold text-primary transition-pro"
                  value={newDocCode}
                  onChange={(e) => setNewDocCode(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleUpdateCode()}
                />
                <Button size="sm" className="h-8 bg-primary hover:bg-primary/90 font-bold px-3 rounded-md text-[10px] uppercase transition-pro" onClick={handleUpdateCode}>Lưu</Button>
                <Button size="sm" variant="ghost" className="h-8 font-bold text-slate-500 rounded-md text-[10px] uppercase" onClick={() => setIsEditingCode(false)}>Huỷ</Button>
              </div>
            ) : (
              <div 
                className="flex items-center gap-2 cursor-pointer group bg-blue-500/15 border border-blue-400/20 hover:border-blue-300/50 px-3 py-1.5 rounded-md transition-pro shadow-sm"
                onClick={() => setIsEditingCode(true)}
              >
                <span className="text-[11px] font-black text-blue-200 tracking-tight uppercase font-mono">
                  {document.doc_code || "CHƯA GÁN MÃ"}
                </span>
                <Plus size={10} className="text-primary/40 opacity-0 group-hover:opacity-100 transition-pro" />
              </div>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} className="text-slate-300 hover:text-white hover:bg-white/10 font-bold rounded-md px-4 h-9 uppercase text-[10px] tracking-widest transition-pro">
            <X size={16} className="mr-2" /> Đóng
          </Button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 flex flex-col xl:flex-row overflow-hidden bg-[#f6f8fb]">
        {/* Left: Original File Viewer */}
        <section className="w-full xl:w-[52%] 2xl:w-[50%] min-h-0 flex flex-col border-b xl:border-b-0 xl:border-r border-slate-800 bg-[#202020] h-[50vh] xl:h-full shrink-0">
          <div className="h-13 border-b border-black/40 bg-[#3a3a3a] flex items-center justify-between px-4 shrink-0 shadow-md">
            <div className="flex items-center gap-3 min-w-0">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded text-slate-200 hover:text-white hover:bg-white/10"
                onClick={() => setShowThumbnails((value) => !value)}
              >
                <Menu size={18} />
              </Button>
              <span className="text-sm font-bold text-white truncate max-w-[220px]">{document.filename}</span>
            </div>

            <div className="flex items-center gap-3 text-white">
              <input
                aria-label="Current page"
                value={currentPage}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) setCurrentPage(Math.min(Math.max(value, 1), pageCount));
                }}
                className="h-7 w-10 bg-black text-white text-center text-sm font-mono outline-none"
              />
              <span className="text-sm font-bold text-slate-200">/ {pageCount}</span>
              <div className="h-6 w-px bg-white/20 mx-1" />
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded text-slate-200 hover:text-white hover:bg-white/10" onClick={() => setZoom(z => Math.max(25, z - 10))}>
                <ZoomOut size={16} />
              </Button>
              <span className="h-7 min-w-14 bg-black px-2 flex items-center justify-center text-sm font-bold font-mono">{zoom}%</span>
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded text-slate-200 hover:text-white hover:bg-white/10" onClick={() => setZoom(z => Math.min(220, z + 10))}>
                <ZoomIn size={16} />
              </Button>
              <div className="h-6 w-px bg-white/20 mx-1" />
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded text-slate-200 hover:text-white hover:bg-white/10" onClick={() => setZoom(100)}>
                <Maximize2 size={15} />
              </Button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex overflow-hidden bg-[#242424]">
            {showThumbnails && (
              <aside className="hidden md:flex w-40 shrink-0 flex-col border-r border-black/50 bg-[#272727]">
                <ScrollArea className="flex-1 min-h-0">
                  <div className="py-5 space-y-5">
                    {Array.from({ length: Math.min(pageCount, 24) }, (_, index) => index + 1).map((pageNumber) => (
                      <button
                        key={pageNumber}
                        type="button"
                        onClick={() => setCurrentPage(pageNumber)}
                        className="w-full flex flex-col items-center gap-2 group"
                      >
                        <span className="text-xs font-bold text-white/90">{pageNumber}</span>
                        <div
                          className={cn(
                            "w-24 aspect-[0.72] bg-white border-4 overflow-hidden shadow-md transition-pro",
                            currentPage === pageNumber ? "border-blue-400" : "border-transparent group-hover:border-white/30"
                          )}
                        >
                          {thumbnailUrls[pageNumber] ? (
                            <img src={thumbnailUrls[pageNumber]} alt={`Page ${pageNumber}`} className="w-full h-full object-cover object-top" />
                          ) : (
                            <div className="w-full h-full bg-slate-100 animate-pulse" />
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </ScrollArea>
              </aside>
            )}

            <ScrollArea className="flex-1 min-h-0">
              <div className="min-h-full px-8 py-10 flex flex-col items-center">
                <div
                  className="bg-white border border-slate-500 shadow-2xl transition-pro origin-top overflow-hidden"
                  style={{ width: `${zoom}%`, maxWidth: '96%' }}
                >
                  {loadingImage ? (
                    <div className="w-full h-96 flex items-center justify-center bg-white">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Đang tải ảnh...</span>
                    </div>
                  ) : imageError ? (
                    <div className="w-full h-96 flex flex-col items-center justify-center gap-3 bg-white px-8 text-center">
                      <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">{imageError}</span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-[10px] font-bold uppercase"
                        onClick={() => {
                          setImageError(null);
                          setImageReloadKey((key) => key + 1);
                        }}
                      >
                        Tải lại
                      </Button>
                    </div>
                  ) : !imageSrc ? (
                    <div className="w-full h-96 flex items-center justify-center bg-white">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Chưa có ảnh trang</span>
                    </div>
                  ) : (
                    <img
                      src={imageSrc}
                      alt={`Page ${currentPage}`}
                      className="w-full h-auto selection:bg-transparent"
                      onError={() => {
                        setImageError("Không thể hiển thị ảnh trang này.");
                        setImageSrc("");
                      }}
                    />
                  )}
                </div>
              </div>
            </ScrollArea>
          </div>
        </section>

        {/* Middle: Extraction Info */}
        <section className="flex-1 min-h-0 flex flex-col bg-[#eef3f8] overflow-hidden min-w-0">
          <ScrollArea className="flex-1 min-h-0 xl:border-r border-slate-200">
            <div className="p-5 md:p-7 xl:p-8 space-y-6 max-w-5xl mx-auto w-full">
              {/* Extraction Header */}
              <Tabs defaultValue="overview" className="space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
              <div className="space-y-1">
                 <div className="flex items-center gap-2 mb-2">
                    <div className="w-1.5 h-4 bg-primary rounded-full shadow-sm shadow-blue-200" />
                    <span className="text-[10px] font-black text-primary uppercase tracking-widest">Trình phân tích thông minh</span>
                 </div>
                 <h2 className="text-2xl font-black tracking-tight text-slate-950 uppercase">Thông tin trích xuất hồ sơ</h2>
              </div>

                <TabsList className="h-12 w-full justify-start overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-1 shadow-sm">
                  <TabsTrigger value="overview" className="h-10 px-6 text-[10px] font-black uppercase tracking-widest rounded-lg">Overview</TabsTrigger>
                  <TabsTrigger value="canonical" className="h-10 px-6 text-[10px] font-black uppercase tracking-widest rounded-lg">Canonical</TabsTrigger>
                  <TabsTrigger value="audit" className="h-10 px-6 text-[10px] font-black uppercase tracking-widest rounded-lg">Audit</TabsTrigger>
                  <TabsTrigger value="ocr-pages" className="h-10 px-6 text-[10px] font-black uppercase tracking-widest rounded-lg">OCR Pages</TabsTrigger>
                  <TabsTrigger value="review" className="h-10 px-6 text-[10px] font-black uppercase tracking-widest rounded-lg">Review</TabsTrigger>
                  <TabsTrigger value="exports" className="h-10 px-6 text-[10px] font-black uppercase tracking-widest rounded-lg">Exports</TabsTrigger>
                </TabsList>

                </div>

                <TabsContent value="overview" className="space-y-5">
                {isIdentityBundle ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-7 shadow-sm ring-1 ring-black/[0.02] space-y-7 overflow-hidden">
                     <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                        <div className="space-y-8">
                           <div className="space-y-1.5">
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">HỌ VÀ TÊN CHỦ HỒ SƠ</p>
                              <p className="text-2xl font-black text-slate-950 uppercase tracking-tight font-sans">
                                 {ownerName}
                              </p>
                           </div>
                           <div className="space-y-1.5">
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">SỐ CCCD / ĐỊNH DANH / HỘ CHIẾU</p>
                              <p className="text-base font-black text-primary font-mono tracking-tight">{ownerId}</p>
                           </div>
                        </div>
                        <div className="space-y-8 md:text-right">
                           <div className="space-y-1.5">
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">NGÀY SINH</p>
                              <p className="text-base font-bold text-slate-950 font-sans">
                                 {dob}
                              </p>
                           </div>
                           <div className="space-y-1.5">
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">QUÊ QUÁN / NƠI SINH</p>
                              <p className="text-sm font-bold text-slate-700 uppercase tracking-tight bg-slate-100 px-2 py-1 rounded-md inline-block">
                                 {hometown}
                              </p>
                           </div>
                        </div>
                     </div>

                     <Separator className="opacity-40" />

                     <div className="flex items-start gap-4">
                        <div className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-400 shrink-0 shadow-sm">
                           <MapPin size={16} />
                        </div>
                        <div className="space-y-1">
                           <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">Địa chỉ cư trú / Nơi thường trú</p>
                           <p className="text-[13px] font-bold text-foreground leading-relaxed max-w-2xl font-sans">
                              {parcelAddress || extracted.address || "Dữ liệu địa chỉ chưa được cập nhật"}
                           </p>
                        </div>
                     </div>
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-2xl p-7 shadow-sm ring-1 ring-black/[0.02] space-y-7 overflow-hidden">
                     <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                        <div className="space-y-8">
                           <div className="space-y-1.5">
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">THỬA ĐẤT / TỜ BẢN ĐỒ</p>
                              <p className="text-lg font-black text-slate-950 tracking-tight">
                                 Thửa {plotNumber} <span className="opacity-20 px-2">/</span> Tờ {mapNumber}
                              </p>
                           </div>
                           <div className="space-y-1.5">
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">CHỦ SỞ HỮU</p>
                              <p className="text-xl font-black text-slate-950 uppercase tracking-tight font-sans">{ownerName}</p>
                              <div className="flex flex-wrap items-center gap-2 mt-2">
                                 <Badge variant="outline" className="text-[9px] font-bold bg-muted/30 border-border text-muted-foreground px-2 rounded uppercase tracking-widest h-5">CCCD: {ownerId}</Badge>
                                 {spouseName && (
                                   <Badge variant="outline" className="text-[9px] font-bold bg-blue-50 border-blue-100 text-blue-700 px-2 rounded uppercase tracking-widest h-5">
                                     Vợ/chồng: {spouseName}{spouseId ? ` - ${spouseId}` : ""}
                                   </Badge>
                                 )}
                              </div>
                           </div>
                        </div>
                        <div className="space-y-8 md:text-right">
                           <div className="space-y-1.5">
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">DIỆN TÍCH PHÁP LÝ</p>
                              <p className="text-3xl font-black text-primary tracking-tighter font-sans">
                                 {legalArea} m²
                              </p>
                           </div>
                           <div className="space-y-1.5">
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">MỤC ĐÍCH SỬ DỤNG</p>
                              <p className="text-sm font-bold text-slate-700 uppercase tracking-tight bg-slate-100 px-2 py-1 rounded-md inline-block">
                                {landPurposeCode ? `${landPurposeCode} - ` : ""}{landPurpose}
                              </p>
                           </div>
                        </div>
                     </div>

                     <Separator className="opacity-40" />

                     <div className="flex items-start gap-4">
                        <div className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-400 shrink-0 shadow-sm">
                           <MapPin size={16} />
                        </div>
                        <div className="space-y-1">
                           <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">Địa chỉ thửa đất (Gốc)</p>
                           <p className="text-[13px] font-bold text-foreground leading-relaxed max-w-2xl font-sans">
                              {parcelAddress || "Dữ liệu địa chỉ chưa được cập nhật"}
                           </p>
                        </div>
                      </div>

                      {normalizedParcelAddress ? (
                         <>
                            <Separator className="opacity-40" />
                            <div className="flex items-start gap-4">
                               <div className="w-10 h-10 rounded-lg border border-primary/20 bg-primary/5 flex items-center justify-center text-primary shrink-0">
                                  <MapPin size={16} />
                               </div>
                               <div className="space-y-1 flex-1">
                                  <p className="text-[10px] font-bold text-primary uppercase tracking-widest">Địa chỉ thửa đất (Mới)</p>
                                  <p className="text-[13px] font-bold text-primary leading-relaxed max-w-2xl font-sans">
                                     {normalizedParcelAddress}
                                  </p>
                                </div>
                             </div>
                          </>
                       ) : convertingAddress ? (
                         <>
                            <Separator className="opacity-40" />
                            <div className="flex items-start gap-4 animate-pulse">
                               <div className="w-9 h-9 rounded-md border border-border border-dashed bg-background flex items-center justify-center text-muted-foreground/40 shrink-0">
                                  <MapPin size={16} />
                               </div>
                               <div className="space-y-2 flex-1">
                                  <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50 tracking-widest">Địa chỉ thửa đất (Mới)</p>
                                  <div className="h-4 bg-muted/60 rounded w-2/3"></div>
                               </div>
                            </div>
                         </>
                       ) : null}
                  </div>
                )}

                {/* Spatial Section */}
                {coordPoints.length > 0 && (
                  <div className="bg-card border border-border rounded-xl overflow-hidden surface-raised">
                    <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/10">
                       <div className="flex items-center gap-2">
                          <MapPin size={14} className="text-primary/60" />
                          <h4 className="text-[10px] font-bold text-foreground uppercase tracking-widest">Tọa độ ranh đất & Phản hồi không gian</h4>
                       </div>
                       <div className="flex items-center gap-3">
                          {coordMapsUrl && (
                            <Button
                              size="sm"
                              onClick={() => window.open(coordMapsUrl, '_blank')}
                              className="h-7 rounded px-3 text-[10px] font-bold uppercase gap-1.5"
                            >
                              Google Maps <ExternalLink size={11} />
                            </Button>
                          )}
                          <select 
                            className="text-[10px] bg-transparent border-none font-bold text-muted-foreground outline-none cursor-pointer hover:text-primary transition-pro uppercase"
                            value={selectedCRS}
                            onChange={(e) => setSelectedCRS(e.target.value)}
                          >
                             <option>TP.HCM (VN-2000)</option>
                             <option>Hà Nội (VN-2000)</option>
                             <option>Đà Nẵng (VN-2000)</option>
                          </select>
                          <div className="w-px h-3 bg-border" />
                          <span className="text-[9px] font-bold text-primary uppercase font-mono tracking-tighter">CRS:VN2000</span>
                       </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 lg:h-80 overflow-hidden">
                       {/* Table Side */}
                       <div className="border-r border-border bg-background/30">
                          <ScrollArea className="h-full">
                             <table className="w-full text-left text-[11px] border-collapse">
                                <thead className="sticky top-0 bg-card border-b border-border z-10">
                                   <tr>
                                      <th className="px-6 py-2.5 font-bold text-muted-foreground uppercase text-[9px] tracking-widest opacity-60">ĐIỂM</th>
                                      <th className="px-3 py-2.5 font-bold text-muted-foreground uppercase text-[9px] tracking-widest text-center opacity-60">X (m)</th>
                                      <th className="px-3 py-2.5 font-bold text-muted-foreground uppercase text-[9px] tracking-widest text-center opacity-60">Y (m)</th>
                                      <th className="px-6 py-2.5 text-right"></th>
                                   </tr>
                                </thead>
                                <tbody className="divide-y divide-border/40">
                                   {coordPoints.map((pt: any, idx: number) => (
                                     <tr key={idx} className="group hover:bg-primary/5 transition-pro">
                                        <td className="px-6 py-3 font-bold text-foreground font-mono">{pt.diem}</td>
                                        <td className="px-3 py-3 font-bold text-muted-foreground/80 text-center font-mono tracking-tighter">{pt.x}</td>
                                        <td className="px-3 py-3 font-bold text-muted-foreground/80 text-center font-mono tracking-tighter">{pt.y}</td>
                                        <td className="px-6 py-3 text-right">
                                           <Button 
                                             variant="ghost" 
                                             size="icon" 
                                             className="h-7 w-7 rounded opacity-0 group-hover:opacity-100 transition-pro text-primary hover:bg-primary/10"
                                             onClick={() => {
                                               const wgs84 = pt.wgs84 || (pt.lat && pt.lng ? { lat: pt.lat, lng: pt.lng } : null);
                                               if (pt.google_maps_url) {
                                                 window.open(pt.google_maps_url, '_blank');
                                               } else if (wgs84) {
                                                 window.open(`https://www.google.com/maps?q=${wgs84.lat},${wgs84.lng}`, '_blank');
                                               } else {
                                                 handleConvertGeo(pt);
                                               }
                                             }}
                                             disabled={convertingGeo}
                                           >
                                              <ExternalLink size={12} />
                                           </Button>
                                        </td>
                                     </tr>
                                   ))}
                                </tbody>
                             </table>
                          </ScrollArea>
                       </div>

                       {/* Map Side */}
                       <div className="h-80 lg:h-full flex flex-col bg-background relative surface-inset">
                          {geoResult ? (
                            <ParcelMap 
                              lat={geoResult.result.lat} 
                              lng={geoResult.result.lng} 
                              className="h-full w-full rounded-none"
                            />
                          ) : coordCenter?.lat && coordCenter?.lng ? (
                            <ParcelMap
                              lat={Number(coordCenter.lat)}
                              lng={Number(coordCenter.lng)}
                              className="h-full w-full rounded-none"
                            />
                          ) : (
                            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-4 opacity-30">
                               <div className="w-12 h-12 rounded-lg border border-dashed border-border flex items-center justify-center">
                                  <MapPin size={22} className="text-muted-foreground" />
                                </div>
                               <p className="text-[10px] font-bold uppercase tracking-[0.2em] max-w-[200px] leading-relaxed">
                                  Lựa chọn tọa độ chi tiết <br /> để mô phỏng trên bản đồ
                               </p>
                            </div>
                          )}

                          {geoResult && (
                            <div className="absolute bottom-4 left-4 right-4 bg-card border border-border p-4 rounded-lg shadow-xl z-20 animate-slide-up surface-raised flex items-center justify-between">
                               <div className="flex items-center gap-6">
                                  <div className="space-y-1">
                                     <p className="text-[8px] font-bold uppercase opacity-50 tracking-widest leading-none">LAT (WGS84)</p>
                                     <p className="text-[13px] font-bold font-mono tracking-tighter">{geoResult.result.lat.toFixed(7)}</p>
                                  </div>
                                  <div className="w-px h-6 bg-border" />
                                  <div className="space-y-1">
                                     <p className="text-[8px] font-bold uppercase opacity-50 tracking-widest leading-none">LNG (WGS84)</p>
                                     <p className="text-[13px] font-bold font-mono tracking-tighter">{geoResult.result.lng.toFixed(7)}</p>
                                  </div>
                               </div>
                               <Button 
                                 size="sm" 
                                 onClick={() => window.open(`https://www.google.com/maps?q=${geoResult.result.lat},${geoResult.result.lng}`, '_blank')}
                                 className="bg-primary hover:bg-primary/90 text-white rounded font-bold px-4 h-8 text-[10px] shadow-sm uppercase transition-pro"
                               >
                                  Maps <ExternalLink size={12} className="ml-2" />
                               </Button>
                            </div>
                          )}
                       </div>
                    </div>
                  </div>
                )}

                {/* Lịch sử biến động Section */}
                {Array.isArray(extracted.lich_su_bien_dong) && extracted.lich_su_bien_dong.length > 0 && (
                  <div className="space-y-4">
                     <div className="flex items-center gap-3 opacity-60">
                        <LucideHistory size={14} className="text-primary/60" />
                        <h4 className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Lịch sử thay đổi & Biến động địa chính</h4>
                     </div>
                     <div className="bg-card border border-border rounded-xl p-6 md:p-8 space-y-6 surface-raised">
                        <div className="space-y-4 divide-y divide-border/40">
                           {extracted.lich_su_bien_dong.map((item: any, idx: number) => (
                             <div key={idx} className="pt-4 first:pt-0 space-y-2">
                                <div className="flex items-center gap-3">
                                   <Badge className="bg-primary/10 text-primary border border-primary/20 hover:bg-primary/15 text-[9px] font-mono font-bold px-2.5 h-5 rounded">
                                      {item.ngay_ky || "Biến động"}
                                   </Badge>
                                </div>
                                <p className="text-[13px] font-bold text-foreground/90 leading-relaxed font-sans whitespace-pre-line">
                                   {item.noi_dung}
                                </p>
                             </div>
                           ))}
                        </div>
                     </div>
                  </div>
                )}

                {/* OCR Section */}
                <div className="hidden">
                   <div className="flex items-center gap-3 opacity-60">
                      <FileText size={14} className="text-primary/60" />
                      <h4 className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Nội dung văn bản nhận diện (Raw Text)</h4>
                   </div>
                   <div className="bg-white border border-slate-200 rounded-2xl p-5 group relative shadow-sm ring-1 ring-black/[0.02]">
                      <div className="max-h-[280px] overflow-auto custom-scrollbar rounded-xl bg-slate-50 border border-slate-100 p-4">
                        <pre className="text-[12px] font-mono leading-relaxed text-slate-500 font-medium whitespace-pre-wrap break-words [overflow-wrap:anywhere] selection:bg-primary/10">
                           {ocrText || "Hệ thống đang tải dữ liệu văn bản..."}
                        </pre>
                      </div>
                      <Button variant="ghost" size="icon" className="absolute top-4 right-4 h-8 w-8 rounded opacity-0 group-hover:opacity-100 transition-pro text-primary hover:bg-primary/5">
                         <RotateCw size={14} />
                      </Button>
                   </div>
                </div>

                {/* Debug JSON Payload Section */}
                <div className="space-y-4">
                   <Accordion type="single" collapsible className="w-full">
                      <AccordionItem value="raw-json" className="border-none">
                         <AccordionTrigger className="hover:no-underline py-2 opacity-50 hover:opacity-100 transition-pro">
                            <div className="flex items-center gap-3">
                               <RotateCw size={12} className="animate-spin-slow text-muted-foreground" />
                               <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Dữ liệu cấu trúc gốc (Debug JSON)</span>
                            </div>
                         </AccordionTrigger>
                         <AccordionContent className="pt-2">
                            <div className="bg-slate-50 border border-slate-100 rounded-xl p-4 max-h-[300px] overflow-auto custom-scrollbar">
                               <pre className="text-[11px] font-mono leading-relaxed text-slate-500 whitespace-pre-wrap break-words [overflow-wrap:anywhere] selection:bg-primary/10">
                                  {JSON.stringify(extracted, null, 2)}
                               </pre>
                            </div>
                         </AccordionContent>
                      </AccordionItem>
                   </Accordion>
                </div>
                </TabsContent>

                <TabsContent value="canonical" className="space-y-4">
                  <div className="bg-card border border-border rounded-xl p-5 surface-raised space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Table2 size={15} className="text-primary" />
                        <h3 className="text-[11px] font-bold uppercase tracking-widest text-foreground">Canonical record</h3>
                      </div>
                      <Button size="sm" className="h-8 text-[10px] font-bold uppercase gap-2" onClick={handleSaveCanonical} disabled={savingCanonical}>
                        <Save size={13} />
                        {savingCanonical ? "Saving" : "Save JSON"}
                      </Button>
                    </div>
                    <Textarea
                      value={canonicalDraft}
                      onChange={(event) => setCanonicalDraft(event.target.value)}
                      className="min-h-[360px] resize-y font-mono text-[12px] leading-relaxed"
                      spellCheck={false}
                    />
                  </div>

                  <div className="bg-card border border-border rounded-xl overflow-hidden surface-raised">
                    <div className="px-5 py-3 border-b border-border flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Structured result</span>
                      <Badge variant="outline" className="rounded text-[9px] font-bold">
                        {structuredResult?.records?.length || 0} records
                      </Badge>
                    </div>
                    <div className="p-4 max-h-[320px] overflow-auto">
                      <pre className="text-[11px] font-mono text-muted-foreground whitespace-pre-wrap">
                        {JSON.stringify(structuredResult?.records || canonicalRecord || {}, null, 2)}
                      </pre>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="audit" className="space-y-4">
                  <div className="bg-card border border-border rounded-xl overflow-hidden surface-raised">
                    <div className="px-5 py-3 border-b border-border flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Canonical audit grid</span>
                      <Badge variant="outline" className="rounded text-[9px] font-bold">
                        {canonicalAudit?.total_rows || canonicalAudit?.rows?.length || 0} rows
                      </Badge>
                    </div>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-14 text-[10px] uppercase">STT</TableHead>
                          <TableHead className="text-[10px] uppercase">Field</TableHead>
                          <TableHead className="text-[10px] uppercase">Status</TableHead>
                          <TableHead className="text-[10px] uppercase">Value</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(canonicalAudit?.rows || []).length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={4} className="py-10 text-center text-xs text-muted-foreground">
                              No audit rows returned.
                            </TableCell>
                          </TableRow>
                        ) : (
                          canonicalAudit.rows.map((row: any) => (
                            <TableRow key={`${row.stt}-${row.field_key}`}>
                              <TableCell className="font-mono text-[11px]">{row.stt}</TableCell>
                              <TableCell className="min-w-[180px]">
                                <div className="font-bold text-[12px] text-foreground">{row.label || row.field_key}</div>
                                <div className="text-[10px] text-muted-foreground font-mono">{row.field_key}</div>
                              </TableCell>
                              <TableCell>
                                <Badge variant={row.status === 'resolved' ? 'default' : 'outline'} className="rounded text-[9px] font-bold uppercase">
                                  {row.status}
                                </Badge>
                              </TableCell>
                              <TableCell className="max-w-[360px] whitespace-normal text-[12px] text-muted-foreground">
                                {typeof row.extracted_value === 'object' ? JSON.stringify(row.extracted_value) : String(row.extracted_value ?? '')}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </TabsContent>

                <TabsContent value="ocr-pages" className="space-y-4">
                  <div className="bg-card border border-border rounded-xl overflow-hidden surface-raised">
                    <div className="px-5 py-3 border-b border-border flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">OCR by page</span>
                      <Badge variant="outline" className="rounded text-[9px] font-bold">
                        confidence {Math.round((ocrPages?.confidence || 0) * 100)}%
                      </Badge>
                    </div>
                    <div className="divide-y divide-border/60">
                      {(ocrPages?.pages || []).map((page: any) => (
                        <button
                          key={page.page_number}
                          type="button"
                          onClick={() => setCurrentPage(page.page_number)}
                          className="w-full text-left p-5 hover:bg-muted/40 transition-pro"
                        >
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <Badge className="rounded text-[9px] font-bold">Page {page.page_number}</Badge>
                              <span className="text-[10px] font-bold uppercase text-muted-foreground">{page.classification || 'unclassified'}</span>
                            </div>
                            {page.truncated && <Badge variant="outline" className="rounded text-[9px] font-bold">truncated</Badge>}
                          </div>
                          <p className="line-clamp-4 whitespace-pre-wrap text-[12px] leading-relaxed text-muted-foreground font-mono">
                            {page.raw_text || "No OCR text."}
                          </p>
                        </button>
                      ))}
                      {(ocrPages?.pages || []).length === 0 && (
                        <div className="py-10 text-center text-xs text-muted-foreground">No OCR pages returned.</div>
                      )}
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="review" className="space-y-4">
                  <div className="bg-card border border-border rounded-xl p-5 surface-raised space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <ClipboardCheck size={15} className="text-primary" />
                        <h3 className="text-[11px] font-bold uppercase tracking-widest text-foreground">Handwriting review</h3>
                      </div>
                      <Button size="sm" variant="outline" className="h-8 text-[10px] font-bold uppercase gap-2" onClick={handleMarkReviewed} disabled={savingReview}>
                        <CheckCircle2 size={13} />
                        {savingReview ? "Saving" : "Mark reviewed"}
                      </Button>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="border border-border rounded-md p-3">
                        <div className="text-[9px] font-bold uppercase text-muted-foreground">Document</div>
                        <div className="text-sm font-bold text-foreground">{document.review_status || 'not_reviewed'}</div>
                      </div>
                      <div className="border border-border rounded-md p-3">
                        <div className="text-[9px] font-bold uppercase text-muted-foreground">Items</div>
                        <div className="text-sm font-bold text-foreground">{handwritingReview?.total_items || handwritingReview?.items?.length || 0}</div>
                      </div>
                      <div className="border border-border rounded-md p-3">
                        <div className="text-[9px] font-bold uppercase text-muted-foreground">Filename</div>
                        <div className="truncate text-sm font-bold text-foreground">{handwritingReview?.filename || document.filename}</div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {(handwritingReview?.items || []).map((item: any) => (
                      <div key={item.item_id} className="bg-card border border-border rounded-xl p-5 surface-raised">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <div className="text-sm font-bold text-foreground">{item.title}</div>
                            <div className="text-[10px] font-bold uppercase text-muted-foreground">{item.category} - {item.confidence}</div>
                          </div>
                          <Badge variant="outline" className="rounded text-[9px] font-bold uppercase">{item.review_status}</Badge>
                        </div>
                        <p className="mt-4 whitespace-pre-wrap text-[12px] leading-relaxed text-muted-foreground font-mono">
                          {item.corrected_text || item.ocr_text || "No text."}
                        </p>
                      </div>
                    ))}
                    {(handwritingReview?.items || []).length === 0 && (
                      <div className="bg-card border border-border rounded-xl p-10 text-center text-xs text-muted-foreground">
                        No handwriting review items returned.
                      </div>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="exports" className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { key: 'canonical', title: 'Canonical record Excel', desc: 'Single current document workbook.' },
                      { key: 'batch', title: 'Batch canonical Excel', desc: 'Batch export with the current document id.' },
                      { key: 'zip', title: 'HSQ components ZIP', desc: 'Download OCR/component artifacts.' },
                      { key: 'pl03', title: 'PL03 report', desc: 'Backend PL03 export filtered by document code.' },
                    ].map((item) => (
                      <div key={item.key} className="bg-card border border-border rounded-xl p-5 surface-raised flex items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-bold text-foreground">{item.title}</div>
                          <div className="text-[11px] text-muted-foreground mt-1">{item.desc}</div>
                        </div>
                        <Button
                          size="sm"
                          className="h-8 text-[10px] font-bold uppercase gap-2 shrink-0"
                          onClick={() => handleExport(item.key as 'canonical' | 'batch' | 'zip' | 'pl03')}
                          disabled={exporting === item.key}
                        >
                          <Download size={13} />
                          {exporting === item.key ? "Exporting" : "Export"}
                        </Button>
                      </div>
                    ))}
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          </ScrollArea>
        </section>

        {/* Right: Sidebar Attachments */}
        <aside className="hidden">
          <div className="flex items-center justify-between mb-6">
             <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Tài liệu phụ</h3>
             <Badge variant="secondary" className="rounded-md font-bold px-2 h-5 bg-slate-50 border border-slate-200 text-slate-500 text-[9px]">{relatedFiles.length}</Badge>
          </div>

          <ScrollArea className="flex-1 mb-6">
             <div className="space-y-2">
                {relatedFiles.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-36 text-center border border-dashed border-slate-200 rounded-2xl bg-slate-50">
                     <Paperclip className="w-7 h-7 text-slate-300 mb-3" />
                     <p className="text-[9px] font-black text-slate-300 uppercase tracking-widest">Chưa có tệp đính kèm</p>
                  </div>
                ) : (
                  relatedFiles.map((file, idx) => (
                    <div key={idx} className="group bg-slate-50 p-3 rounded-xl border border-slate-200 hover:border-primary/30 hover:bg-white transition-pro cursor-pointer shadow-sm">
                       <div className="flex items-start gap-3">
                          <div className="shrink-0 w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-400 transition-pro group-hover:text-primary group-hover:border-primary/20">
                             <FileText size={13} />
                          </div>
                          <div className="overflow-hidden space-y-0.5">
                             <p className="text-[11px] font-bold text-foreground truncate">{file.filename || "Untitled"}</p>
                             <p className="text-[9px] font-bold text-muted-foreground line-clamp-2 uppercase tracking-tighter opacity-50">
                                {file.description || "Phụ lục bổ sung"}
                             </p>
                          </div>
                       </div>
                    </div>
                  ))
                )}
             </div>
          </ScrollArea>

          <div className="space-y-4 pt-5 border-t border-slate-200">
             <div className="space-y-1.5 px-1">
                <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Ghi chú upload</p>
                <input 
                  value={relatedDescription}
                  onChange={(e) => setRelatedDescription(e.target.value)}
                  placeholder="Mô tả ngắn..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 h-9 text-[11px] font-bold outline-none focus:ring-2 focus:ring-blue-100 focus:border-primary transition-pro"
                />
             </div>
             
             <label className="block cursor-pointer">
                <div className={cn(
                  "w-full h-24 rounded-2xl border border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center gap-2 hover:border-primary/40 hover:bg-primary/5 transition-pro active:scale-[0.98]",
                  uploadingRelated && "opacity-50 pointer-events-none"
                )}>
                   <div className="w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center shadow-sm">
                      <Plus className="text-primary/60" size={16} />
                   </div>
                   <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest opacity-60">
                      {uploadingRelated ? "Đang tải..." : "Tải lên tài liệu"}
                   </span>
                   <input 
                     type="file" 
                     className="hidden" 
                     onChange={(e) => e.target.files?.[0] && handleUploadRelated(e.target.files[0])}
                   />
                </div>
             </label>
          </div>
        </aside>
      </main>
    </div>
  );
}
