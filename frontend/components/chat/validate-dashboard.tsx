'use client';

import React, { useState, useEffect } from 'react';
import {
  FileText, User, Home, MapPin, Calendar,
  Plus, Trash2, Save, RotateCw, AlertTriangle, CheckCircle, ExternalLink
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { apiClient } from '@/lib/api/client';

interface ValidateDashboardProps {
  document: any; // ExtractedDocument
  onUpdateDocument: (updatedDoc: any) => void;
  onReValidate: () => Promise<void>;
  loading: boolean;
}

export default function ValidateDashboard({
  document,
  onUpdateDocument,
  onReValidate,
  loading
}: ValidateDashboardProps) {

  // Ultra-resilient extraction data resolver (exactly like ExtractionDashboard)
  const getExtractedData = (data: any) => {
    if (!data) return {};
    return (
      data.extractedData ||
      data.extracted_data ||
      data.metadata?.extractedData ||
      data.metadata?.extracted_data ||
      (data.metadata && (data.metadata.thong_tin_gcn || data.metadata.extracted_data) ? data.metadata : null) ||
      data.metadata ||
      data.data?.extractedData ||
      data.data?.extracted_data ||
      data.data ||
      {}
    );
  };

  const extractedData = getExtractedData(document);
  const coordTable = extractedData?.bang_toa_do_goc_ranh || {};
  const coordPoint =
    coordTable.wgs84_center ||
    extractedData?.thua_dat?.wgs84_pos ||
    coordTable.diem_chi_tiet?.find?.((point: any) => point?.wgs84 || point?.google_maps_url);
  const coordLat = coordPoint?.lat ?? coordPoint?.wgs84?.lat;
  const coordLng = coordPoint?.lng ?? coordPoint?.wgs84?.lng;
  const resolvedGoogleMapsUrl =
    coordTable.google_maps_url ||
    coordPoint?.google_maps_url ||
    (coordLat && coordLng ? `https://www.google.com/maps?q=${coordLat},${coordLng}` : null);

  // Helper to safely unwrap values from { value: x, confidence: y } format
  const resolveVal = (val: any): string => {
    if (val === undefined || val === null) return '';
    if (typeof val === 'object' && 'value' in val) {
      return val.value ?? '';
    }
    return String(val);
  };

  // Helper to wrap edited values while preserving metadata like confidence if originally present
  const wrapVal = (original: any, newVal: any) => {
    if (original && typeof original === 'object' && 'value' in original) {
      return { ...original, value: newVal };
    }
    return newVal;
  };

  // Form states
  const [soPhatHanh, setSoPhatHanh] = useState('');
  const [soVaoSoCap, setSoVaoSoCap] = useState('');
  const [ngayKyCap, setNgayKyCap] = useState('');
  const [coQuanCap, setCoQuanCap] = useState('');

  // PDF states & effect
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);

  useEffect(() => {
    let isMounted = true;

    console.log("%c[Veritas PDF Debug] FULL INPUT DOCUMENT OBJECT:", "color: #3b82f6; font-weight: bold; font-size: 13px;", document);

    // Resolve the PDF URL from document
    const mediaId =
      document?.mediaId ||
      document?.metadata?.mediaId ||
      document?.metadata?.media_id;
    const directPdfUrl =
      document?.mediaUrl ||
      document?.metadata?.mediaUrl ||
      document?.metadata?.fileUrl ||
      document?.fileUrl ||
      document?.url;
    const normalizePdfUrl = (inputUrl?: string) => {
      if (!inputUrl) return inputUrl;
      try {
        const urlObj = new URL(inputUrl);
        const pathname = urlObj.pathname;
        const pathSegments = pathname.split('/').filter(Boolean);
        if (pathSegments.length === 1 && !pathname.includes('public') && !pathname.includes('api')) {
          const filename = pathSegments[0];
          return `${urlObj.protocol}//${urlObj.host}/public/uploads/documents/${filename}`;
        }
        return inputUrl;
      } catch {
        return inputUrl;
      }
    };

    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
    const proxiedDirectPdfUrl =
      !mediaId && directPdfUrl?.includes('res.cloudinary.com')
        ? `${apiBaseUrl}/medias/cloudinary-file?url=${encodeURIComponent(directPdfUrl)}`
        : directPdfUrl;
    const pdfUrl = normalizePdfUrl(mediaId ? apiClient.getOriginalFileUrl(mediaId) : proxiedDirectPdfUrl);

    console.log("%c[Veritas PDF Debug] INITIAL RESOLVED PDF URL:", "color: #10b981; font-weight: bold; font-size: 13px;", pdfUrl);

    if (pdfUrl) {
      setLoadingPdf(true);

      const resolveAndFetchPdf = async () => {
        try {
          let targetUrl = pdfUrl;

          // `/api/medias/:id/file` is now a real backend proxy endpoint. Do not
          // resolve it back to raw storage URLs, because Cloudinary raw PDFs can
          // require backend signing/proxying and fail with 401 in an iframe.
          const isFallbackLocalFileUrl = false;

          if (isFallbackLocalFileUrl) {
            const parts = pdfUrl.split('/medias/');
            if (parts.length > 1) {
              const docId = parts[1].split('/')[0];
              console.log("%c[Veritas PDF Debug] DETECTED FALLBACK URL: FETCHING METADATA FOR ID:", "color: #a855f7; font-weight: bold;", docId);

              const mediaDoc = await apiClient.getDocument(docId);
              console.log("%c[Veritas PDF Debug] METADATA RESPONSE FROM SERVER:", "color: #a855f7; font-weight: bold;", mediaDoc);

              if (mediaDoc && (mediaDoc.mediaUrl || mediaDoc.url)) {
                targetUrl = mediaDoc.mediaUrl || mediaDoc.url;
                console.log("%c[Veritas PDF Debug] SUCCESSFULLY RESOLVED FROM METADATA TO URL:", "color: #10b981; font-weight: bold;", targetUrl);
              } else {
                console.warn("[Veritas PDF Debug] Media metadata response has no valid mediaUrl/url. It might be null or have different properties:", mediaDoc);
              }
            }
          }

          const isCloudinary = targetUrl.includes('cloudinary.com');
          const isAbsoluteUrl = targetUrl.startsWith('http://') || targetUrl.startsWith('https://');

          const isLocalBackend = targetUrl.includes('localhost') ||
            targetUrl.includes('127.0.0.1') ||
            targetUrl.includes('/medias/') ||
            targetUrl.includes('/api/');

          console.log("%c[Veritas PDF Debug] RESOLVED PATH ROUTING CHECKS:", "color: #3b82f6; font-weight: bold;", {
            targetUrl,
            isCloudinary,
            isAbsoluteUrl,
            isLocalBackend,
            documentId: document.id,
            documentMediaUrl: document.mediaUrl,
            metadataMediaId: document.metadata?.mediaId,
            metadataMediaUrl: document.metadata?.mediaUrl
          });

          if (isCloudinary || (isAbsoluteUrl && !isLocalBackend)) {
            console.log("%c[Veritas PDF Debug] REMOTE / CLOUDINARY FILE DETECTED. SKIPPING FETCH, LOADING DIRECTLY:", "color: #f59e0b; font-weight: bold; font-size: 12px;", targetUrl);
            if (isMounted) {
              setObjectUrl(targetUrl);
              setLoadingPdf(false);
            }
            return;
          }

          if (!isAbsoluteUrl) {
            const cleanRelativePath = targetUrl.startsWith('/') ? targetUrl.substring(1) : targetUrl;
            const backendBaseUrl = process.env.NEXT_PUBLIC_API_URL
              ? process.env.NEXT_PUBLIC_API_URL.replace('/api', '')
              : 'http://localhost:5000';
            targetUrl = `${backendBaseUrl}/${cleanRelativePath}`;
            console.log("%c[Veritas PDF Debug] RELATIVE PATH DETECTED. CONVERTED TO:", "color: #8b5cf6; font-weight: bold;", targetUrl);
          } else {
            console.log("%c[Veritas PDF Debug] LOCAL ABSOLUTE URL DETECTED. USING:", "color: #8b5cf6; font-weight: bold;", targetUrl);
          }

          targetUrl = normalizePdfUrl(targetUrl) || '';

          const token = localStorage.getItem('accessToken');
          const headers: Record<string, string> = {};
          if (token) {
            headers['Authorization'] = `Bearer ${token}`;
          }

          console.log("%c[Veritas PDF Debug] INITIATING SECURE FETCH TO PATH:", "color: #ec4899; font-weight: bold;", targetUrl, { hasToken: !!token });
          let response = await fetch(targetUrl, { headers });
          console.log("%c[Veritas PDF Debug] SECURE FETCH RESPONSE STATUS:", "color: #ec4899; font-weight: bold;", response.status, response.statusText);

          if (!response.ok && response.status === 404) {
            if (targetUrl.includes('/public/uploads/documents/')) {
              const fallbackUrl = targetUrl.replace('/public/uploads/documents/', '/public/uploads/images/');
              console.log("%c[Veritas PDF Debug] FETCH RECEIVED 404. ATTEMPTING DUAL-DIRECTORY FALLBACK (IMAGES):", "color: #f59e0b; font-weight: bold;", fallbackUrl);
              const fallbackRes = await fetch(fallbackUrl, { headers });
              console.log("%c[Veritas PDF Debug] FALLBACK IMAGES FETCH RESPONSE STATUS:", "color: #10b981; font-weight: bold;", fallbackRes.status, fallbackRes.statusText);
              if (fallbackRes.ok) {
                response = fallbackRes;
                targetUrl = fallbackUrl;
              }
            } else if (targetUrl.includes('/public/uploads/images/')) {
              const fallbackUrl = targetUrl.replace('/public/uploads/images/', '/public/uploads/documents/');
              console.log("%c[Veritas PDF Debug] FETCH RECEIVED 404. ATTEMPTING DUAL-DIRECTORY FALLBACK (DOCUMENTS):", "color: #f59e0b; font-weight: bold;", fallbackUrl);
              const fallbackRes = await fetch(fallbackUrl, { headers });
              console.log("%c[Veritas PDF Debug] FALLBACK DOCUMENTS FETCH RESPONSE STATUS:", "color: #10b981; font-weight: bold;", fallbackRes.status, fallbackRes.statusText);
              if (fallbackRes.ok) {
                response = fallbackRes;
                targetUrl = fallbackUrl;
              }
            }
          }

          if (!response.ok) throw new Error(`HTTP status: ${response.status} ${response.statusText}`);

          const blob = await response.blob();
          if (isMounted) {
            const url = URL.createObjectURL(blob);
            console.log("%c[Veritas PDF Debug] SUCCESS! GENERATED LOCAL BLOB URL FOR IFRAME:", "color: #10b981; font-weight: bold; font-size: 12px;", url);
            setObjectUrl(url);
            setLoadingPdf(false);
          }
        } catch (err: any) {
          console.error("%c[Veritas PDF Debug] INTERCEPTED RESOLUTION ERROR:", "color: #ef4444; font-weight: bold; font-size: 13px;", err);
          const safeFallbackUrl = normalizePdfUrl(pdfUrl);
          const fallbackIsLocalApiUrl = Boolean(
            safeFallbackUrl &&
            (
              safeFallbackUrl.includes('localhost') ||
              safeFallbackUrl.includes('127.0.0.1') ||
              safeFallbackUrl.includes('/medias/') ||
              safeFallbackUrl.includes('/api/')
            )
          );

          if (isMounted) {
            // Rendering a failed local/API URL directly in the iframe drops the
            // Authorization header and only repeats the original 401/404.
            setObjectUrl(fallbackIsLocalApiUrl ? null : safeFallbackUrl || null);
            setLoadingPdf(false);
          }
        }
      };

      resolveAndFetchPdf();
    } else {
      console.warn("%c[Veritas PDF Debug] ABORTED: document/pdfUrl IS UNDEFINED.", "color: #ef4444; font-weight: bold;");
      setObjectUrl(null);
      setLoadingPdf(false);
    }

    return () => {
      isMounted = false;
      if (objectUrl && objectUrl.startsWith('blob:')) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [document]);

  // Owners List
  const [owners, setOwners] = useState<any[]>([]);

  // Parcel Info
  const [thuaDatSo, setThuaDatSo] = useState('');
  const [toBanDoSo, setToBanDoSo] = useState('');
  const [diaChiParcel, setDiaChiParcel] = useState('');
  const [dienTichPhapLy, setDienTichPhapLy] = useState('');
  const [dienTichDoDacMoi, setDienTichDoDacMoi] = useState('');
  const [hinhThucSuDung, setHinhThucSuDung] = useState('');
  const [nguonGoc, setNguonGoc] = useState('');
  const [landUseDetails, setLandUseDetails] = useState<any[]>([]);
  const [wgs84Center, setWgs84Center] = useState<{ lat?: string; lng?: string } | null>(null);
  const [coordinateSystem, setCoordinateSystem] = useState('');
  const [coordinates, setCoordinates] = useState<Array<{ diem: string; x: string; y: string; canh: string }>>([]);
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [validationIssues, setValidationIssues] = useState<Array<{ type: string; field: string; message: string }>>([]);

  // Building Info
  const [loaiNha, setLoaiNha] = useState('');
  const [diaChiNha, setDiaChiNha] = useState('');
  const [dtXayDungCu, setDtXayDungCu] = useState('');
  const [dtSanCu, setDtSanCu] = useState('');
  const [dtXayDungMoi, setDtXayDungMoi] = useState('');
  const [dtSanMoi, setDtSanMoi] = useState('');
  const [capHang, setCapHang] = useState('');
  const [hinhThucSoHuu, setHinhThucSoHuu] = useState('');

  // History List
  const [historyList, setHistoryList] = useState<any[]>([]);

  // Initialize form with document data
  useEffect(() => {
    if (document) {
      const ext = getExtractedData(document);

      const gcn = ext.thong_tin_gcn || {};
      setSoPhatHanh(resolveVal(gcn.so_phat_hanh));
      setSoVaoSoCap(resolveVal(gcn.so_vao_so_cap));
      setNgayKyCap(resolveVal(gcn.ngay_ky_cap));
      setCoQuanCap(resolveVal(gcn.co_quan_cap));

      const ownersData = ext.chu_so_huu || [];
      if (Array.isArray(ownersData)) {
        setOwners(ownersData.map(owner => ({
          ho_ten: resolveVal(owner.ho_ten || owner.ho_va_ten),
          nam_sinh: resolveVal(owner.nam_sinh),
          cmnd_so: resolveVal(owner.cmnd_so || owner.so_cmnd),
          dia_chi_thuong_tru: resolveVal(owner.dia_chi_thuong_tru || owner.dia_chi)
        })));
      } else if (ownersData && typeof ownersData === 'object') {
        // Fallback for single owner wrapped in an object
        setOwners([{
          ho_ten: resolveVal(ownersData.ho_ten || ownersData.ho_va_ten),
          nam_sinh: resolveVal(ownersData.nam_sinh),
          cmnd_so: resolveVal(ownersData.cmnd_so || ownersData.so_cmnd),
          dia_chi_thuong_tru: resolveVal(ownersData.dia_chi_thuong_tru || ownersData.dia_chi)
        }]);
      } else {
        setOwners([]);
      }

      const parcel = ext.thua_dat || {};
      setThuaDatSo(resolveVal(parcel.thua_dat_so));
      setToBanDoSo(resolveVal(parcel.to_ban_do_so));
      setDiaChiParcel(resolveVal(parcel.dia_chi));
      setDienTichPhapLy(resolveVal(parcel.dien_tich_phap_ly));
      setDienTichDoDacMoi(resolveVal(parcel.dien_tich_do_dac_moi));
      setHinhThucSuDung(resolveVal(parcel.hinh_thuc_su_dung));
      setNguonGoc(resolveVal(parcel.nguon_goc));
      setLandUseDetails(Array.isArray(parcel.chi_tiet_su_dung) ? parcel.chi_tiet_su_dung : []);
      setWgs84Center(parcel.wgs84_pos || null);

      const nha = ext.nha_o || {};
      setLoaiNha(resolveVal(nha.loai_nha));
      setDiaChiNha(resolveVal(nha.dia_chi));
      setDtXayDungCu(resolveVal(nha.dien_tich_xay_dung_cu));
      setDtSanCu(resolveVal(nha.dien_tich_san_cu));
      setDtXayDungMoi(resolveVal(nha.dien_tich_xay_dung_moi));
      setDtSanMoi(resolveVal(nha.dien_tich_san_moi));
      setCapHang(resolveVal(nha.cap_hang));
      setHinhThucSoHuu(resolveVal(nha.hinh_thuc_so_huu));

      const historyData = ext.lich_su_bien_dong || [];
      if (Array.isArray(historyData)) {
        setHistoryList(historyData.map(h => ({
          ngay_ky: resolveVal(h.ngay_ky),
          noi_dung: resolveVal(h.noi_dung)
        })));
      } else {
        setHistoryList([]);
      }

      const coordinateData = ext.bang_toa_do_goc_ranh || {};
      setCoordinateSystem(resolveVal(coordinateData.he_toa_do || coordinateData.he_toa_do_wgs84));
      setGoogleMapsUrl(resolveVal(coordinateData.google_maps_url) || resolvedGoogleMapsUrl || '');
      const coordinatePoints = Array.isArray(coordinateData.diem_chi_tiet) ? coordinateData.diem_chi_tiet : [];
      setCoordinates(
        coordinatePoints.map((point: any) => ({
          diem: resolveVal(point.diem),
          x: resolveVal(point.x),
          y: resolveVal(point.y),
          canh: resolveVal(point.canh)
        }))
      );

      const issues = Array.isArray(ext.validation_state?.issues) ? ext.validation_state.issues : [];
      setValidationIssues(
        issues.map((issue: any) => ({
          type: resolveVal(issue.type || issue.level || issue.severity),
          field: resolveVal(issue.field || issue.path),
          message: resolveVal(issue.message || issue.description || issue.error)
        }))
      );
    }
  }, [document, resolvedGoogleMapsUrl]);

  // Handle owner operations
  const handleAddOwner = () => {
    setOwners([
      ...owners,
      { ho_ten: '', nam_sinh: '', cmnd_so: '', dia_chi_thuong_tru: '' }
    ]);
  };

  const handleUpdateOwner = (index: number, key: string, value: any) => {
    const updated = [...owners];
    updated[index] = { ...updated[index], [key]: value };
    setOwners(updated);
  };

  const handleRemoveOwner = (index: number) => {
    setOwners(owners.filter((_, i) => i !== index));
  };

  // Handle history operations
  const handleAddHistory = () => {
    setHistoryList([
      ...historyList,
      { ngay_ky: '', noi_dung: '' }
    ]);
  };

  const handleUpdateHistory = (index: number, key: string, value: any) => {
    const updated = [...historyList];
    updated[index] = { ...updated[index], [key]: value };
    setHistoryList(updated);
  };

  const handleRemoveHistory = (index: number) => {
    setHistoryList(historyList.filter((_, i) => i !== index));
  };

  // Handle Save
  const handleSaveAndRevalidate = async () => {
    try {
      const ext = getExtractedData(document);

      // Convert and normalize addresses asynchronously
      let parsedThuaDatMoi = ext.thua_dat?.dia_chi_moi || '';
      let parsedThuaDatGoc = diaChiParcel;
      if (diaChiParcel && diaChiParcel !== 'N/A') {
        try {
          const res = await apiClient.convertAddress(diaChiParcel);
          if (res && res.converted_address) {
            parsedThuaDatMoi = res.converted_address;
          }
        } catch (e) {
          console.warn("Failed to convert parcel address:", e);
        }
      }

      let parsedNhaMoi = ext.nha_o?.dia_chi_moi || '';
      let parsedNhaGoc = diaChiNha;
      if (diaChiNha && diaChiNha !== 'N/A') {
        try {
          const res = await apiClient.convertAddress(diaChiNha);
          if (res && res.converted_address) {
            parsedNhaMoi = res.converted_address;
          }
        } catch (e) {
          console.warn("Failed to convert building address:", e);
        }
      }

      const updatedOwners = await Promise.all(owners.map(async (owner, idx) => {
        const originalOwner = Array.isArray(ext.chu_so_huu) ? ext.chu_so_huu[idx] : {};
        let ownerMoi = originalOwner?.dia_chi_moi || '';
        let ownerGoc = owner.dia_chi_thuong_tru;
        if (owner.dia_chi_thuong_tru && owner.dia_chi_thuong_tru !== 'N/A') {
          try {
            const res = await apiClient.convertAddress(owner.dia_chi_thuong_tru);
            if (res && res.converted_address) {
              ownerMoi = res.converted_address;
            }
          } catch (e) {
            console.warn("Failed to convert owner address:", e);
          }
        }
        return {
          ...originalOwner,
          ho_ten: wrapVal(originalOwner?.ho_ten || originalOwner?.ho_va_ten, owner.ho_ten),
          nam_sinh: wrapVal(originalOwner?.nam_sinh, owner.nam_sinh),
          cmnd_so: wrapVal(originalOwner?.cmnd_so || originalOwner?.so_cmnd, owner.cmnd_so),
          dia_chi_thuong_tru: wrapVal(originalOwner?.dia_chi_thuong_tru || originalOwner?.dia_chi, owner.dia_chi_thuong_tru),
          dia_chi_goc: ownerGoc,
          dia_chi_moi: ownerMoi
        };
      }));

      const newExtractedData = {
        ...ext,
        thong_tin_gcn: {
          ...ext.thong_tin_gcn,
          so_phat_hanh: wrapVal(ext.thong_tin_gcn?.so_phat_hanh, soPhatHanh),
          so_vao_so_cap: wrapVal(ext.thong_tin_gcn?.so_vao_so_cap, soVaoSoCap),
          ngay_ky_cap: wrapVal(ext.thong_tin_gcn?.ngay_ky_cap, ngayKyCap),
          co_quan_cap: wrapVal(ext.thong_tin_gcn?.co_quan_cap, coQuanCap)
        },
        chu_so_huu: updatedOwners,
        thua_dat: {
          ...ext.thua_dat,
          thua_dat_so: wrapVal(ext.thua_dat?.thua_dat_so, thuaDatSo),
          to_ban_do_so: wrapVal(ext.thua_dat?.to_ban_do_so, toBanDoSo),
          dia_chi: wrapVal(ext.thua_dat?.dia_chi, diaChiParcel),
          dia_chi_goc: parsedThuaDatGoc,
          dia_chi_moi: parsedThuaDatMoi,
          dien_tich_phap_ly: wrapVal(ext.thua_dat?.dien_tich_phap_ly, dienTichPhapLy),
          dien_tich_do_dac_moi: wrapVal(ext.thua_dat?.dien_tich_do_dac_moi, dienTichDoDacMoi),
          hinh_thuc_su_dung: wrapVal(ext.thua_dat?.hinh_thuc_su_dung, hinhThucSuDung),
          nguon_goc: wrapVal(ext.thua_dat?.nguon_goc, nguonGoc)
        },
        nha_o: {
          ...ext.nha_o,
          loai_nha: wrapVal(ext.nha_o?.loai_nha, loaiNha),
          dia_chi: wrapVal(ext.nha_o?.dia_chi, diaChiNha),
          dia_chi_goc: parsedNhaGoc,
          dia_chi_moi: parsedNhaMoi,
          dien_tich_xay_dung_cu: wrapVal(ext.nha_o?.dien_tich_xay_dung_cu, dtXayDungCu),
          dien_tich_san_cu: wrapVal(ext.nha_o?.dien_tich_san_cu, dtSanCu),
          dien_tich_xay_dung_moi: wrapVal(ext.nha_o?.dien_tich_xay_dung_moi, dtXayDungMoi),
          dien_tich_san_moi: wrapVal(ext.nha_o?.dien_tich_san_moi, dtSanMoi),
          cap_hang: wrapVal(ext.nha_o?.cap_hang, capHang),
          hinh_thuc_so_huu: wrapVal(ext.nha_o?.hinh_thuc_so_huu, hinhThucSoHuu)
        },
        lich_su_bien_dong: historyList.map((hist, idx) => {
          const originalHist = Array.isArray(ext.lich_su_bien_dong) ? ext.lich_su_bien_dong[idx] : {};
          return {
            ...originalHist,
            ngay_ky: wrapVal(originalHist?.ngay_ky, hist.ngay_ky),
            noi_dung: wrapVal(originalHist?.noi_dung, hist.noi_dung)
          };
        }),
        bang_toa_do_goc_ranh: {
          ...ext.bang_toa_do_goc_ranh,
          he_toa_do: wrapVal(ext.bang_toa_do_goc_ranh?.he_toa_do, coordinateSystem),
          google_maps_url: wrapVal(ext.bang_toa_do_goc_ranh?.google_maps_url, googleMapsUrl),
          diem_chi_tiet: coordinates.map((point, idx) => {
            const originalPoint = Array.isArray(ext.bang_toa_do_goc_ranh?.diem_chi_tiet)
              ? ext.bang_toa_do_goc_ranh.diem_chi_tiet[idx]
              : {};
            return {
              ...originalPoint,
              diem: wrapVal(originalPoint?.diem, point.diem),
              x: wrapVal(originalPoint?.x, point.x),
              y: wrapVal(originalPoint?.y, point.y),
              canh: wrapVal(originalPoint?.canh, point.canh)
            };
          })
        },
        validation_state: {
          ...ext.validation_state,
          issues: validationIssues
        }
      };


      // Construct upgraded Document structure
      const updatedDoc = {
        ...document,
        metadata: {
          ...document.metadata,
          extractedData: newExtractedData
        },
        // Support directly nested property too
        extractedData: newExtractedData,
        extracted_data: newExtractedData
      };

      // Save changes to backend MongoDB database permanently
      if (document.id) {
        console.log("[Veritas PDF Debug] Saving updated extracted data to backend MongoDB for historyId:", document.id);
        try {
          await apiClient.updatePredictionHistory(document.id, newExtractedData);
        } catch (apiErr) {
          console.error("[Veritas PDF Debug] Failed to save to database:", apiErr);
          toast.error("Không thể lưu lên cơ sở dữ liệu backend. Thay đổi chỉ được lưu tạm thời trên trình duyệt.");
        }
      }

      onUpdateDocument(updatedDoc);
      toast.success('Đã lưu thay đổi dữ liệu trích xuất thành công!');

      // Run revalidation immediately
      setTimeout(() => {
        onReValidate();
      }, 300);

    } catch (err) {
      toast.error('Lưu thất bại. Vui lòng kiểm tra lại!');
    }
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-background h-full w-full">

      {/* Left Column - 50% split for Edit Forms */}
      <div className="flex-1 h-full flex flex-col overflow-hidden border-b lg:border-b-0 lg:border-r border-border bg-slate-50/50 dark:bg-slate-950/20">
        {/* Action Header Banner */}
        <div className="p-5 bg-gradient-to-r from-primary/10 via-indigo-500/5 to-transparent border-b border-border flex items-center justify-between gap-4 shrink-0 shadow-sm backdrop-blur-md">
          <div className="flex items-center gap-3">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-indigo-500"></span>
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-foreground tracking-tight flex items-center gap-2">
                Human-in-the-Loop Verification
              </h3>
              <p className="text-[11px] text-muted-foreground font-medium">Chỉnh sửa trực tiếp dữ liệu OCR/VLM để chuẩn hoá tối đa</p>
            </div>
          </div>
          <Button
            onClick={handleSaveAndRevalidate}
            disabled={loading}
            className="bg-gradient-to-r from-primary to-indigo-600 hover:from-primary/90 hover:to-indigo-600/90 text-white font-extrabold text-xs uppercase px-5 h-10 gap-2 shadow-lg shadow-indigo-500/20 hover:shadow-indigo-500/30 transition-all duration-300 rounded-xl hover:scale-[1.02] active:scale-[0.98]"
          >
            {loading ? (
              <RotateCw className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Cập nhật & Chạy đối soát
          </Button>
        </div>

        {/* Editable Grid Forms */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-8 custom-scrollbar">

          {/* Section 1: Thẻ GCN */}
          <div className="bg-card/75 backdrop-blur-md border border-border/80 rounded-2xl p-6 shadow-md shadow-slate-100/10 dark:shadow-none hover:border-primary/20 transition-all duration-300 group space-y-5">
            <h4 className="text-xs font-black uppercase tracking-widest text-primary flex items-center gap-2 border-b border-border/50 pb-3">
              <FileText className="w-4 h-4 text-indigo-500" /> I. Thông tin Giấy chứng nhận
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Số phát hành</label>
                <input
                  type="text"
                  value={soPhatHanh}
                  onChange={(e) => setSoPhatHanh(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Số vào sổ cấp</label>
                <input
                  type="text"
                  value={soVaoSoCap}
                  onChange={(e) => setSoVaoSoCap(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Ngày ký cấp</label>
                <input
                  type="text"
                  value={ngayKyCap}
                  onChange={(e) => setNgayKyCap(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Cơ quan cấp</label>
                <input
                  type="text"
                  value={coQuanCap}
                  onChange={(e) => setCoQuanCap(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Chủ sở hữu */}
          <div className="bg-card/75 backdrop-blur-md border border-border/80 rounded-2xl p-6 shadow-md shadow-slate-100/10 dark:shadow-none hover:border-primary/20 transition-all duration-300 space-y-5">
            <div className="flex items-center justify-between border-b border-border/50 pb-3">
              <h4 className="text-xs font-black uppercase tracking-widest text-primary flex items-center gap-2">
                <User className="w-4 h-4 text-indigo-500" /> II. Người sở hữu ({owners.length})
              </h4>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddOwner}
                className="h-8 text-[10px] font-extrabold uppercase gap-1.5 px-3 rounded-lg text-primary border-primary/20 hover:bg-primary/5 hover:scale-[1.01] transition-all duration-200"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm chủ sở hữu
              </Button>
            </div>

            <div className="space-y-4">
              {owners.length === 0 ? (
                <div className="py-8 text-center border-2 border-dashed border-border/80 rounded-2xl bg-background/40">
                  <p className="text-xs text-muted-foreground italic">Chưa có thông tin chủ sở hữu. Click "Thêm chủ sở hữu" để tạo mới.</p>
                </div>
              ) : (
                owners.map((owner, idx) => (
                  <div key={idx} className="p-5 bg-background/40 border border-border/50 rounded-xl space-y-4 relative group transition-all duration-200 hover:border-primary/25 border-l-4 border-l-indigo-500">
                    <button
                      type="button"
                      onClick={() => handleRemoveOwner(idx)}
                      className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pr-8">
                      <div className="sm:col-span-5 space-y-1.5">
                        <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Họ tên chủ sở hữu</label>
                        <input
                          type="text"
                          value={owner.ho_ten || ''}
                          onChange={(e) => handleUpdateOwner(idx, 'ho_ten', e.target.value)}
                          className="w-full bg-background border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-extrabold uppercase hover:border-muted-foreground/30"
                        />
                      </div>
                      <div className="sm:col-span-2 space-y-1.5">
                        <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Năm sinh</label>
                        <input
                          type="text"
                          value={owner.nam_sinh || ''}
                          onChange={(e) => handleUpdateOwner(idx, 'nam_sinh', e.target.value)}
                          className="w-full bg-background border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                        />
                      </div>
                      <div className="sm:col-span-5 space-y-1.5">
                        <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Số CMND/CCCD</label>
                        <input
                          type="text"
                          value={owner.cmnd_so || ''}
                          onChange={(e) => handleUpdateOwner(idx, 'cmnd_so', e.target.value)}
                          className="w-full bg-background border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Địa chỉ thường trú</label>
                      <input
                        type="text"
                        value={owner.dia_chi_thuong_tru || ''}
                        onChange={(e) => handleUpdateOwner(idx, 'dia_chi_thuong_tru', e.target.value)}
                        className="w-full bg-background border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-semibold hover:border-muted-foreground/30"
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Section 3: Thửa đất */}
          <div className="bg-card/75 backdrop-blur-md border border-border/80 rounded-2xl p-6 shadow-md shadow-slate-100/10 dark:shadow-none hover:border-primary/20 transition-all duration-300 space-y-5">
            <div className="flex items-center justify-between gap-3 border-b border-border/50 pb-3">
              <h4 className="text-xs font-black uppercase tracking-widest text-primary flex items-center gap-2">
                <MapPin className="w-4 h-4 text-indigo-500" /> III. Thông tin Thửa đất
              </h4>
              {googleMapsUrl && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => window.open(googleMapsUrl, '_blank')}
                  className="h-8 shrink-0 rounded-lg px-3 text-[10px] font-extrabold uppercase gap-1.5"
                >
                  Google Maps <ExternalLink className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Thửa đất số</label>
                <input
                  type="text"
                  value={thuaDatSo}
                  onChange={(e) => setThuaDatSo(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Tờ bản đồ số</label>
                <input
                  type="text"
                  value={toBanDoSo}
                  onChange={(e) => setToBanDoSo(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Diện tích pháp lý</label>
                <input
                  type="text"
                  value={dienTichPhapLy}
                  onChange={(e) => setDienTichPhapLy(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Diện tích đo đạc mới</label>
                <input
                  type="text"
                  value={dienTichDoDacMoi}
                  onChange={(e) => setDienTichDoDacMoi(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Địa chỉ thửa đất</label>
              <textarea
                rows={2}
                value={diaChiParcel}
                onChange={(e) => setDiaChiParcel(e.target.value)}
                className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30 leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Hình thức sử dụng</label>
                <input
                  type="text"
                  value={hinhThucSuDung}
                  onChange={(e) => setHinhThucSuDung(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Nguồn gốc sử dụng</label>
                <textarea
                  rows={2}
                  value={nguonGoc}
                  onChange={(e) => setNguonGoc(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30 leading-relaxed"
                />
              </div>
            </div>
          </div>

          {/* Section 4: Nhà ở */}
          <div className="bg-card/75 backdrop-blur-md border border-border/80 rounded-2xl p-6 shadow-md shadow-slate-100/10 dark:shadow-none hover:border-primary/20 transition-all duration-300 space-y-5">
            <h4 className="text-xs font-black uppercase tracking-widest text-primary flex items-center gap-2 border-b border-border/50 pb-3">
              <Home className="w-4 h-4 text-indigo-500" /> V. Thông tin Nhà ở / Tài sản khác
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Loại nhà</label>
                <input
                  type="text"
                  value={loaiNha}
                  onChange={(e) => setLoaiNha(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Hình thức sở hữu</label>
                <input
                  type="text"
                  value={hinhThucSoHuu}
                  onChange={(e) => setHinhThucSoHuu(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Địa chỉ nhà ở</label>
              <input
                type="text"
                value={diaChiNha}
                onChange={(e) => setDiaChiNha(e.target.value)}
                className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Diện tích XD cũ</label>
                <input
                  type="text"
                  value={dtXayDungCu}
                  onChange={(e) => setDtXayDungCu(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Diện tích Sàn cũ</label>
                <input
                  type="text"
                  value={dtSanCu}
                  onChange={(e) => setDtSanCu(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Diện tích XD mới</label>
                <input
                  type="text"
                  value={dtXayDungMoi}
                  onChange={(e) => setDtXayDungMoi(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Diện tích Sàn mới</label>
                <input
                  type="text"
                  value={dtSanMoi}
                  onChange={(e) => setDtSanMoi(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Cấp hạng nhà</label>
                <input
                  type="text"
                  value={capHang}
                  onChange={(e) => setCapHang(e.target.value)}
                  className="w-full bg-background/50 border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                />
              </div>
            </div>
          </div>

          {/* Section 5: Biến động */}
          <div className="bg-card/75 backdrop-blur-md border border-border/80 rounded-2xl p-6 shadow-md shadow-slate-100/10 dark:shadow-none hover:border-primary/20 transition-all duration-300 space-y-5">
            <div className="flex items-center justify-between border-b border-border/50 pb-3">
              <h4 className="text-xs font-black uppercase tracking-widest text-primary flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-500" /> VI. Lịch sử biến động ({historyList.length})
              </h4>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddHistory}
                className="h-8 text-[10px] font-extrabold uppercase gap-1.5 px-3 rounded-lg text-primary border-primary/20 hover:bg-primary/5 hover:scale-[1.01] transition-all duration-200"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm biến động
              </Button>
            </div>

            <div className="space-y-4">
              {historyList.length === 0 ? (
                <div className="py-8 text-center border-2 border-dashed border-border/80 rounded-2xl bg-background/40">
                  <p className="text-xs text-muted-foreground italic">Không ghi nhận lịch sử biến động. Click "Thêm biến động" để tạo mới.</p>
                </div>
              ) : (
                historyList.map((hist, idx) => (
                  <div key={idx} className="p-5 bg-background/40 border border-border/50 rounded-xl space-y-4 relative group transition-all duration-200 hover:border-primary/25 border-l-4 border-l-amber-500">
                    <button
                      type="button"
                      onClick={() => handleRemoveHistory(idx)}
                      className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pr-8">
                      <div className="sm:col-span-3 space-y-1.5">
                        <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Ngày ký biến động</label>
                        <input
                          type="text"
                          value={hist.ngay_ky || ''}
                          onChange={(e) => handleUpdateHistory(idx, 'ngay_ky', e.target.value)}
                          placeholder="VD: 30/05/2025"
                          className="w-full bg-background border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-bold hover:border-muted-foreground/30"
                        />
                      </div>
                      <div className="sm:col-span-9 space-y-1.5">
                        <label className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-wider">Nội dung chi tiết biến động</label>
                        <textarea
                          rows={2}
                          value={hist.noi_dung || ''}
                          onChange={(e) => handleUpdateHistory(idx, 'noi_dung', e.target.value)}
                          className="w-full bg-background border border-border/70 rounded-xl px-3.5 py-2.5 text-xs focus:ring-4 focus:ring-primary/10 focus:border-primary focus:shadow-sm outline-none transition-all duration-200 text-foreground font-semibold hover:border-muted-foreground/30 leading-relaxed"
                        />
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-card/75 backdrop-blur-md border border-border/80 rounded-2xl p-6 shadow-md shadow-slate-100/10 dark:shadow-none hover:border-primary/20 transition-all duration-300 space-y-5">
            <div className="flex items-center gap-2 border-b border-border/50 pb-3">
              <CheckCircle className="w-4 h-4 text-indigo-500" />
              <h4 className="text-xs font-black uppercase tracking-widest text-primary">
                VII. Cảnh báo kiểm chứng ({validationIssues.length})
              </h4>
            </div>

            {validationIssues.length === 0 ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-700">
                Chưa ghi nhận cảnh báo nào trong `validation_state.issues`.
              </div>
            ) : (
              <div className="space-y-3">
                {validationIssues.map((issue, idx) => (
                  <div key={idx} className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-700">
                        {issue.type || 'warning'}
                      </span>
                      {issue.field && (
                        <span className="rounded-full bg-background px-2.5 py-1 text-[10px] font-bold text-muted-foreground">
                          {issue.field}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-medium text-amber-900 leading-relaxed">
                      {issue.message || 'Chưa có mô tả cho cảnh báo này.'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>

      </div>

      {/* Right Column - 50% split for Embedded PDF Viewer */}
      <div className="flex-1 h-full bg-slate-900 relative flex items-center justify-center overflow-hidden border-t lg:border-t-0 border-slate-800">
        <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-3xl pointer-events-none" />
        {loadingPdf ? (
          <div className="flex flex-col items-center justify-center gap-4 relative z-10">
            <div className="animate-spin w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full shadow-inner shadow-indigo-500/20" />
            <p className="text-xs text-slate-300 font-extrabold tracking-widest uppercase animate-pulse">Đang tải tài liệu PDF...</p>
          </div>
        ) : objectUrl ? (
          <iframe
            src={objectUrl}
            className="w-full h-full border-0 relative z-10 bg-slate-950 shadow-2xl"
            title="PDF Viewer"
          />
        ) : (
          <div className="flex flex-col items-center justify-center p-8 text-center text-slate-400 relative z-10 max-w-sm">
            <AlertTriangle className="w-10 h-10 text-amber-500 mb-3 animate-bounce" />
            <p className="text-sm font-extrabold text-slate-200">Không thể nạp file PDF gốc</p>
            <p className="text-xs mt-2 text-slate-400 font-medium">Hệ thống đang tự chuẩn hoá hoặc tệp tin bị giới hạn quyền truy cập.</p>
          </div>
        )}
      </div>

    </div>
  );
}
