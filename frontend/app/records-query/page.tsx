'use client';

import { FormEvent, useMemo, useState } from 'react';
import {
  AlertCircle,
  ClipboardList,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Loader2,
  MapPin,
  RefreshCcw,
  Search,
  ShieldCheck,
  UserRound,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { apiClient } from '@/lib/api/client';
import { cn } from '@/lib/utils';

type QueryFilters = {
  query: string;
  docCode: string;
  ownerName: string;
  plotNumber: string;
  mapNumber: string;
  address: string;
};

type QueryResult = {
  doc_id?: string;
  id?: string;
  record_id?: string;
  filename?: string;
  doc_code?: string | null;
  status?: string;
  review_status?: string;
  uploaded_at?: string;
  search_projection?: Record<string, any> | null;
  extracted_data?: Record<string, any> | null;
  normalized_payload?: Record<string, any> | null;
  canonical_record?: Record<string, any> | null;
  [key: string]: any;
};

const initialFilters: QueryFilters = {
  query: '',
  docCode: '',
  ownerName: '',
  plotNumber: '',
  mapNumber: '',
  address: '',
};

function clean(value: any) {
  if (value === null || value === undefined || value === '' || value === 'Unclear') return '--';
  return String(value);
}

function firstValue(source: any, paths: string[]) {
  for (const path of paths) {
    const value = path.split('.').reduce((acc, key) => acc?.[key], source);
    if (value !== null && value !== undefined && value !== '' && value !== 'Unclear') return value;
  }
  return undefined;
}

function firstObject(...sources: any[]) {
  return sources.find(source => source && typeof source === 'object' && !Array.isArray(source)) || {};
}

function getDocId(doc: QueryResult) {
  return doc.doc_id
    || doc.source_doc_id
    || doc.id
    || doc._id
    || doc.record_id
    || doc.mediaId
    || doc.media_id
    || doc.metadata?.mediaId
    || doc.metadata?.media_id
    || '';
}

function getMediaId(doc: QueryResult) {
  return doc.mediaId
    || doc.media_id
    || doc.media?.id
    || doc.metadata?.mediaId
    || doc.metadata?.media_id
    || doc.metadata?.media?.id
    || doc.id
    || doc.doc_id
    || '';
}

function mergeHistoryIntoDoc(doc: QueryResult, historyData: any): QueryResult {
  if (!historyData || typeof historyData !== 'object') return doc;
  const metadata = firstObject(doc.metadata, historyData.metadata);

  return {
    ...doc,
    ...historyData,
    id: doc.id || historyData.id || historyData._id || historyData.predictionId,
    doc_id: doc.doc_id || historyData.doc_id || historyData.source_doc_id || historyData.mediaId,
    mediaId: doc.mediaId || doc.media_id || historyData.mediaId || historyData.media_id || metadata.mediaId,
    filename: doc.filename || doc.fileName || historyData.filename || historyData.fileName || metadata.filename,
    extracted_data: doc.extracted_data || doc.extractedData || historyData.extracted_data || historyData.extractedData || metadata.extracted_data,
    extractedData: doc.extractedData || doc.extracted_data || historyData.extractedData || historyData.extracted_data || metadata.extractedData,
    canonical_record: doc.canonical_record || doc.canonicalRecord || historyData.canonical_record || historyData.canonicalRecord || metadata.canonical_record,
    canonicalRecord: doc.canonicalRecord || doc.canonical_record || historyData.canonicalRecord || historyData.canonical_record || metadata.canonicalRecord,
    normalized_payload: doc.normalized_payload || doc.normalizedPayload || historyData.normalized_payload || historyData.normalizedPayload || metadata.normalized_payload,
    search_projection: doc.search_projection || doc.searchProjection || historyData.search_projection || historyData.searchProjection || metadata.search_projection,
    field_metadata: doc.field_metadata || historyData.field_metadata || metadata.field_metadata,
    metadata: {
      ...metadata,
      ...(historyData.metadata || {}),
    },
  };
}

async function hydrateDocForAudit(doc: QueryResult): Promise<QueryResult> {
  let hydrated = doc;
  const mediaId = getMediaId(doc);

  if (mediaId) {
    try {
      const historyRes: any = await apiClient.getLatestHistoryByMedia(mediaId);
      const historyData = historyRes?.data || historyRes?.history || historyRes;
      hydrated = mergeHistoryIntoDoc(hydrated, historyData);
    } catch {
      // Veritas records can exist without prediction history; keep falling back below.
    }
  }

  const vectorPointIds = hydrated.vectorPointIds
    || hydrated.vector_point_ids
    || hydrated.metadata?.vectorPointIds
    || hydrated.metadata?.vector_point_ids
    || [];
  if ((!hydrated.extracted_data && !hydrated.extractedData && !hydrated.canonical_record) && Array.isArray(vectorPointIds) && vectorPointIds.length > 0) {
    try {
      const pointRes: any = await apiClient.getPredictionByPointId(vectorPointIds[vectorPointIds.length - 1]);
      hydrated = mergeHistoryIntoDoc(hydrated, pointRes?.data || pointRes);
    } catch {
      // Qdrant lookup is best-effort for older imported media.
    }
  }

  if ((!hydrated.extracted_data && !hydrated.extractedData && !hydrated.canonical_record) && mediaId) {
    try {
      const detail = await apiClient.getDocument(mediaId);
      hydrated = mergeHistoryIntoDoc(hydrated, detail?.data || detail);
    } catch {
      // Media detail is best-effort; fallback audit will still show available fields.
    }
  }

  return hydrated;
}

function getDocProjection(doc: QueryResult) {
  const metadata = firstObject(doc.metadata);
  const prediction = firstObject(doc.prediction, metadata.prediction, metadata.analysis, metadata.extraction);
  const structured = firstObject(doc.structured_record, prediction.structured_record, metadata.structured_record);
  const projection = firstObject(doc.search_projection, doc.searchProjection, structured.search_projection, prediction.search_projection, metadata.search_projection);
  const normalized = firstObject(doc.normalized_payload, doc.normalizedPayload, structured.normalized_payload, prediction.normalized_payload, metadata.normalized_payload);
  const extracted = firstObject(doc.extracted_data, doc.extractedData, prediction.extracted_data, prediction.extractedData, metadata.extracted_data, metadata.extractedData);
  const canonical = firstObject(doc.canonical_record, doc.canonicalRecord, structured.canonical_record, prediction.canonical_record, metadata.canonical_record);
  const firstParty = normalized.parties?.[0] || {};
  const firstParcel = normalized.parcels?.[0] || {};

  return {
    docId: getDocId(doc),
    code: firstValue(doc, ['doc_code', 'docCode', 'filename', 'fileName', 'name'])
      || canonical.c003_original_dossier_code
      || canonical.c002_certificate_serial
      || projection.doc_code
      || projection.certificate_number,
    owner: projection.owner_name
      || canonical.c009_primary_party_full_name
      || firstParty.full_name
      || firstValue(extracted, ['chu_so_huu.ho_ten', 'owner_name']),
    parcel: projection.plot_number
      || canonical.c043_parcel_plot_number
      || firstParcel.plot_number_on_certificate
      || firstValue(extracted, ['thua_dat.thua_dat_so', 'plot_number']),
    map: projection.map_number
      || canonical.c044_parcel_map_sheet_number
      || firstParcel.map_sheet_number_on_certificate
      || firstValue(extracted, ['thua_dat.to_ban_do_so', 'map_number']),
    address: projection.address
      || canonical.c090_parcel_full_address
      || firstParcel.address
      || firstValue(extracted, ['thua_dat.dia_chi', 'address']),
    area: projection.area_sqm
      || canonical.c053_parcel_legal_area_sqm
      || firstParcel.area_sqm
      || firstValue(extracted, ['thua_dat.dien_tich_phap_ly', 'area_sqm']),
    issueDate: projection.issue_date
      || canonical.c098_certificate_issue_date
      || normalized.certificate?.issue_date,
  };
}

function escapeExcelCell(value: any) {
  return clean(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadVeritasExcel(rows: QueryResult[]) {
  const headers = [
    'Mã hồ sơ / GCN',
    'Chủ sở hữu',
    'Thửa đất',
    'Tờ bản đồ',
    'Địa chỉ',
    'Diện tích (m²)',
    'Trạng thái',
    'Review status',
    'Tên file',
  ];

  const bodyRows = rows.map(doc => {
    const projection = getDocProjection(doc);
    return [
      projection.code,
      projection.owner,
      projection.parcel,
      projection.map,
      projection.address,
      projection.area,
      doc.status,
      doc.review_status,
      doc.filename || projection.docId,
    ];
  });

  const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
      </head>
      <body>
        <table>
          <thead>
            <tr>${headers.map(header => `<th>${escapeExcelCell(header)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${bodyRows.map(row => `<tr>${row.map(cell => `<td>${escapeExcelCell(cell)}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </body>
    </html>
  `;

  const blob = new Blob([`\ufeff${html}`], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = rows.length === 1
    ? `veritas-record-${getDocProjection(rows[0]).docId || 'export'}.xls`
    : `veritas-records-${rows.length}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(downloadUrl);
}

function normalizeExcelValue(value: any): any {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && 'value' in value && Object.keys(value).length <= 6) {
    return normalizeExcelValue((value as any).value);
  }
  if (Array.isArray(value)) {
    return value.map(item => (typeof item === 'object' ? JSON.stringify(item) : item)).join(' | ');
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return value;
}

function flattenForExcel(source: any, prefix = '', target: Record<string, any> = {}) {
  if (!source || typeof source !== 'object') return target;

  Object.entries(source).forEach(([key, rawValue]) => {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    const value = rawValue as any;

    if (value === null || value === undefined) {
      target[nextKey] = '';
      return;
    }

    if (Array.isArray(value)) {
      target[nextKey] = normalizeExcelValue(value);
      return;
    }

    if (
      typeof value === 'object' &&
      'value' in value &&
      Object.keys(value).every(field =>
        ['value', 'confidence', 'source', 'status', 'evidence_pages', 'raw_excerpt'].includes(field)
      )
    ) {
      target[nextKey] = normalizeExcelValue(value.value);
      return;
    }

    if (typeof value === 'object') {
      flattenForExcel(value, nextKey, target);
      return;
    }

    target[nextKey] = value;
  });

  return target;
}

async function downloadVeritasExcelDetailed(rows: QueryResult[]) {
  const hydratedRows = await Promise.all(rows.map(row => hydrateDocForAudit(row)));
  const flattenedRows: Record<string, any>[] = hydratedRows.map(doc => {
    const projection = getDocProjection(doc);
    const metadata = firstObject(doc.metadata);
    const prediction = firstObject(doc.prediction, metadata.prediction, metadata.analysis, metadata.extraction);
    const structured = firstObject(doc.structured_record, prediction.structured_record, metadata.structured_record);
    const canonical = firstObject(doc.canonical_record, doc.canonicalRecord, structured.canonical_record, prediction.canonical_record, metadata.canonical_record);
    const extracted = firstObject(doc.extracted_data, doc.extractedData, prediction.extracted_data, prediction.extractedData, metadata.extracted_data, metadata.extractedData);
    const searchProjection = firstObject(doc.search_projection, doc.searchProjection, structured.search_projection, prediction.search_projection, metadata.search_projection);
    const normalizedPayload = firstObject(doc.normalized_payload, doc.normalizedPayload, structured.normalized_payload, prediction.normalized_payload, metadata.normalized_payload);

    return {
      'base.doc_id': projection.docId,
      'base.ma_ho_so_gcn': projection.code,
      'base.chu_so_huu': projection.owner,
      'base.thua_dat': projection.parcel,
      'base.to_ban_do': projection.map,
      'base.dia_chi': projection.address,
      'base.dien_tich_m2': projection.area,
      'base.issue_date': projection.issueDate,
      'base.status': doc.status,
      'base.review_status': doc.review_status,
      'base.filename': doc.filename || projection.docId,
      ...flattenForExcel(searchProjection, 'search_projection'),
      ...flattenForExcel(canonical, 'canonical_record'),
      ...flattenForExcel(extracted, 'extracted_data'),
      ...flattenForExcel(normalizedPayload, 'normalized_payload'),
    };
  });

  const dynamicHeaders = Array.from(new Set(flattenedRows.flatMap(row => Object.keys(row))));
  const preferredOrder = [
    'base.doc_id',
    'base.ma_ho_so_gcn',
    'base.chu_so_huu',
    'base.thua_dat',
    'base.to_ban_do',
    'base.dia_chi',
    'base.dien_tich_m2',
    'base.issue_date',
    'base.status',
    'base.review_status',
    'base.filename',
  ];
  const headers = [
    ...preferredOrder.filter(header => dynamicHeaders.includes(header)),
    ...dynamicHeaders.filter(header => !preferredOrder.includes(header)).sort(),
  ];

  const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:x="urn:schemas-microsoft-com:office:excel"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
      </head>
      <body>
        <table>
          <thead>
            <tr>${headers.map(header => `<th>${escapeExcelCell(header)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${flattenedRows.map(row => `<tr>${headers.map(header => `<td>${escapeExcelCell(normalizeExcelValue(row[header]))}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </body>
    </html>
  `;

  const blob = new Blob([`\ufeff${html}`], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = hydratedRows.length === 1
    ? `veritas-record-detailed-${getDocProjection(hydratedRows[0]).docId || 'export'}.xls`
    : `veritas-records-detailed-${hydratedRows.length}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(downloadUrl);
}

function buildFallbackAuditPayload(doc: QueryResult) {
  const metadata = firstObject(doc.metadata);
  const prediction = firstObject(doc.prediction, metadata.prediction, metadata.analysis, metadata.extraction);
  const structured = firstObject(doc.structured_record, prediction.structured_record, metadata.structured_record);
  const fieldMetadata = firstObject(
    doc.field_metadata,
    structured.field_metadata,
    prediction.field_metadata,
    metadata.field_metadata
  );

  if (Object.keys(fieldMetadata).length > 0) {
    return { field_metadata: fieldMetadata };
  }

  const canonical = firstObject(doc.canonical_record, doc.canonicalRecord, structured.canonical_record, prediction.canonical_record, metadata.canonical_record);
  const extracted = firstObject(doc.extracted_data, doc.extractedData, prediction.extracted_data, prediction.extractedData, metadata.extracted_data, metadata.extractedData);
  const projection = getDocProjection(doc);
  const rows: any[] = [];

  Object.entries(projection).forEach(([field, value]) => {
    if (field !== 'docId' && clean(value) !== '--') {
      rows.push({ field, value, status: 'resolved', source: 'search_projection' });
    }
  });

  Object.entries(canonical).slice(0, 120).forEach(([field, value]) => {
    rows.push({
      field,
      value,
      status: clean(value) === '--' ? 'unclear' : 'resolved',
      source: 'canonical_record',
    });
  });

  Object.entries(extracted).slice(0, 120).forEach(([field, value]) => {
    rows.push({
      field,
      value: typeof value === 'object' ? JSON.stringify(value) : value,
      status: clean(value) === '--' ? 'unclear' : 'resolved',
      source: 'extracted_data',
    });
  });

  if (rows.length === 0) {
    Object.entries(doc).slice(0, 80).forEach(([field, value]) => {
      if (field !== 'metadata') {
        rows.push({
          field,
          value: typeof value === 'object' ? JSON.stringify(value) : value,
          source: 'document',
        });
      }
    });
  }

  return {
    rows,
    message: rows.length > 0
      ? 'Audit API chưa có dữ liệu riêng, đang hiển thị dữ liệu hiện có của hồ sơ.'
      : 'Hồ sơ chưa có dữ liệu audit/canonical để hiển thị.',
  };
}

function normalizeSearchResponse(payload: any): { results: QueryResult[]; total: number } {
  if (Array.isArray(payload)) return { results: payload, total: payload.length };
  const results = payload?.results || payload?.items || payload?.documents || payload?.data || [];
  return {
    results: Array.isArray(results) ? results : [],
    total: Number(payload?.total ?? results.length ?? 0),
  };
}

function normalizeAuditRows(payload: any) {
  const rows = payload?.rows || payload?.fields || payload?.items || payload?.data;
  if (Array.isArray(rows)) return rows;

  const metadata = payload?.field_metadata || payload?.metadata;
  if (metadata && typeof metadata === 'object') {
    return Object.entries(metadata).map(([field, value]: [string, any]) => ({
      field,
      value: value?.value,
      status: value?.status,
      confidence: value?.confidence,
      source: value?.source,
      evidence_pages: value?.evidence_pages,
      raw_excerpt: value?.raw_excerpt,
    }));
  }

  if (payload && typeof payload === 'object') {
    return Object.entries(payload).map(([field, value]) => ({ field, value }));
  }

  return [];
}

export default function RecordsQueryPage() {
  const [filters, setFilters] = useState<QueryFilters>(initialFilters);
  const [results, setResults] = useState<QueryResult[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const [auditDoc, setAuditDoc] = useState<QueryResult | null>(null);
  const [auditPayload, setAuditPayload] = useState<any>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  const selectedCount = selectedIds.length;
  const visibleIds = useMemo(() => results.map(getDocId).filter(Boolean), [results]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedIds.includes(id));
  const auditRows = useMemo(() => normalizeAuditRows(auditPayload), [auditPayload]);

  const setFilter = (key: keyof QueryFilters, value: string) => {
    setFilters(prev => ({ ...prev, [key]: value }));
  };

  const buildSearchPayload = () => {
    const query = filters.query.trim();
    const apiFilters: Record<string, any> = {};

    if (filters.docCode.trim()) apiFilters.doc_code = filters.docCode.trim();
    if (filters.ownerName.trim()) apiFilters.owner_name = filters.ownerName.trim();
    if (filters.plotNumber.trim()) apiFilters.plot_number = filters.plotNumber.trim();
    if (filters.mapNumber.trim()) apiFilters.map_number = filters.mapNumber.trim();
    if (filters.address.trim()) apiFilters.address = filters.address.trim();

    return { query, filters: Object.keys(apiFilters).length ? apiFilters : null };
  };

  const handleSearch = async (event?: FormEvent) => {
    event?.preventDefault();
    setLoading(true);
    setError('');
    setSearched(true);

    try {
      const payload = buildSearchPayload();
      const response = await apiClient.search(payload.query, {
        page: 1,
        limit: 50,
        filters: payload.filters,
      });
      const normalized = normalizeSearchResponse(response);
      setResults(normalized.results);
      setTotal(normalized.total);
      setSelectedIds([]);
    } catch (err) {
      setResults([]);
      setTotal(0);
      setError(err instanceof Error ? err.message : 'Không truy vấn được hồ sơ.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setFilters(initialFilters);
    setResults([]);
    setTotal(0);
    setSelectedIds([]);
    setError('');
    setSearched(false);
  };

  const toggleSelected = (docId: string) => {
    setSelectedIds(prev => prev.includes(docId)
      ? prev.filter(id => id !== docId)
      : [...prev, docId]);
  };

  const toggleAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(prev => prev.filter(id => !visibleIds.includes(id)));
      return;
    }
    setSelectedIds(prev => Array.from(new Set([...prev, ...visibleIds])));
  };

  const exportExcel = async (docIds: string[]) => {
    if (docIds.length === 0) {
      setError('Chọn ít nhất một hồ sơ để xuất Excel.');
      return;
    }

    setExporting(true);
    setError('');
    try {
      if (apiClient.getMode() === 'veritas') {
        const selectedDocs = results.filter(doc => docIds.includes(getDocId(doc)));
        if (selectedDocs.length === 0) {
          throw new Error('Không tìm thấy dữ liệu hồ sơ để xuất Excel trong danh sách hiện tại.');
        }
        await downloadVeritasExcelDetailed(selectedDocs);
        return;
      }

      await apiClient.exportCanonicalRecordsExcel(docIds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xuất được Excel.');
    } finally {
      setExporting(false);
    }
  };

  const openAudit = async (doc: QueryResult) => {
    const docId = getDocId(doc);
    if (!docId) return;

    setAuditDoc(doc);
    setAuditPayload(null);
    setAuditLoading(true);
    setError('');

    let hydratedDoc = doc;
    try {
      hydratedDoc = await hydrateDocForAudit(doc);
      setAuditDoc(hydratedDoc);
      setResults(prev => prev.map(item => getDocId(item) === docId ? hydratedDoc : item));

      const payload = await apiClient.getCanonicalAuditGrid(docId);
      const hasAuditRows = normalizeAuditRows(payload).length > 0;
      setAuditPayload(hasAuditRows ? payload : buildFallbackAuditPayload(hydratedDoc));
    } catch (err) {
      setAuditPayload({
        ...buildFallbackAuditPayload(hydratedDoc),
        api_error: err instanceof Error ? err.message : 'Không tải được audit log.',
      });
    } finally {
      setAuditLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#f4f7fb] text-slate-950">
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-6 py-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-blue-700">
                <ClipboardList className="size-4" />
                Truy vấn hồ sơ địa chính
              </div>
              <h1 className="text-3xl font-black tracking-tight text-slate-950">
                Tìm kiếm, xuất Excel và xem audit log
              </h1>
              <p className="max-w-3xl text-sm leading-6 text-slate-600">
                Tìm theo mã hồ sơ, chủ sở hữu, số thửa, tờ bản đồ hoặc địa chỉ. Kết quả trả về từ canonical/search projection để phục vụ đối soát nhanh.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="h-8 border-blue-200 bg-blue-50 px-3 text-blue-700">
                {total || results.length} hồ sơ
              </Badge>
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-lg"
                onClick={handleReset}
              >
                <RefreshCcw className="size-4" />
                Làm mới
              </Button>
              <Button
                type="button"
                className="h-9 rounded-lg bg-blue-700 text-white hover:bg-blue-800"
                disabled={exporting || selectedCount === 0}
                onClick={() => exportExcel(selectedIds)}
              >
                {exporting ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />}
                Xuất Excel ({selectedCount})
              </Button>
            </div>
          </div>

          <form onSubmit={handleSearch} className="grid gap-3 lg:grid-cols-[1.5fr_repeat(4,1fr)_auto]">
            <div className="space-y-1.5">
              <Label htmlFor="query" className="text-xs font-bold text-slate-600">Từ khóa chung</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                <Input
                  id="query"
                  value={filters.query}
                  onChange={event => setFilter('query', event.target.value)}
                  placeholder="Mã hồ sơ, tên chủ, địa chỉ..."
                  className="h-11 rounded-lg border-slate-200 bg-white pl-9"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="docCode" className="text-xs font-bold text-slate-600">Mã hồ sơ</Label>
              <Input
                id="docCode"
                value={filters.docCode}
                onChange={event => setFilter('docCode', event.target.value)}
                placeholder="H49..."
                className="h-11 rounded-lg border-slate-200 bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ownerName" className="text-xs font-bold text-slate-600">Chủ sở hữu</Label>
              <Input
                id="ownerName"
                value={filters.ownerName}
                onChange={event => setFilter('ownerName', event.target.value)}
                placeholder="Phạm Văn..."
                className="h-11 rounded-lg border-slate-200 bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="plotNumber" className="text-xs font-bold text-slate-600">Số thửa</Label>
              <Input
                id="plotNumber"
                value={filters.plotNumber}
                onChange={event => setFilter('plotNumber', event.target.value)}
                placeholder="520"
                className="h-11 rounded-lg border-slate-200 bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="address" className="text-xs font-bold text-slate-600">Địa chỉ</Label>
              <Input
                id="address"
                value={filters.address}
                onChange={event => setFilter('address', event.target.value)}
                placeholder="Đông Ngũ..."
                className="h-11 rounded-lg border-slate-200 bg-white"
              />
            </div>

            <div className="flex items-end">
              <Button
                type="submit"
                disabled={loading}
                className="h-11 w-full rounded-lg bg-slate-950 px-5 text-white hover:bg-slate-800"
              >
                {loading ? <Loader2 className="size-4 animate-spin" /> : <Filter className="size-4" />}
                Truy vấn
              </Button>
            </div>

            <div className="space-y-1.5 lg:col-start-4">
              <Label htmlFor="mapNumber" className="text-xs font-bold text-slate-600">Tờ bản đồ</Label>
              <Input
                id="mapNumber"
                value={filters.mapNumber}
                onChange={event => setFilter('mapNumber', event.target.value)}
                placeholder="250"
                className="h-11 rounded-lg border-slate-200 bg-white"
              />
            </div>
          </form>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 py-6">
        {error && (
          <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Card className="rounded-lg border-slate-200 bg-white shadow-sm">
          <CardHeader className="border-b border-slate-100">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base font-black">
                  <FileText className="size-4 text-blue-700" />
                  Danh sách hồ sơ
                </CardTitle>
                <CardDescription>
                  {searched ? `Tìm thấy ${total || results.length} kết quả` : 'Nhập điều kiện và bấm Truy vấn để bắt đầu'}
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-lg"
                disabled={results.length === 0}
                onClick={toggleAllVisible}
              >
                <ShieldCheck className="size-4" />
                {allVisibleSelected ? 'Bỏ chọn trang này' : 'Chọn trang này'}
              </Button>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50 hover:bg-slate-50">
                  <TableHead className="w-10 px-4"></TableHead>
                  <TableHead className="px-4 text-xs font-black uppercase tracking-wide text-slate-500">Mã hồ sơ / GCN</TableHead>
                  <TableHead className="px-4 text-xs font-black uppercase tracking-wide text-slate-500">Chủ sở hữu</TableHead>
                  <TableHead className="px-4 text-xs font-black uppercase tracking-wide text-slate-500">Thửa đất</TableHead>
                  <TableHead className="px-4 text-xs font-black uppercase tracking-wide text-slate-500">Địa chỉ</TableHead>
                  <TableHead className="px-4 text-xs font-black uppercase tracking-wide text-slate-500">Diện tích</TableHead>
                  <TableHead className="px-4 text-right text-xs font-black uppercase tracking-wide text-slate-500">Tác vụ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && (
                  <TableRow>
                    <TableCell colSpan={7} className="h-52 text-center">
                      <div className="flex flex-col items-center gap-3 text-slate-500">
                        <Loader2 className="size-7 animate-spin text-blue-700" />
                        Đang truy vấn hồ sơ...
                      </div>
                    </TableCell>
                  </TableRow>
                )}

                {!loading && results.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="h-52 text-center">
                      <div className="mx-auto flex max-w-md flex-col items-center gap-3 text-slate-500">
                        <Search className="size-8 text-slate-300" />
                        <div className="font-semibold text-slate-700">
                          {searched ? 'Không tìm thấy hồ sơ phù hợp' : 'Chưa có dữ liệu truy vấn'}
                        </div>
                        <p className="text-sm">
                          Thử nhập mã hồ sơ, tên chủ sở hữu, số thửa hoặc địa chỉ để kiểm tra dữ liệu đã được OCR.
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                )}

                {!loading && results.map(doc => {
                  const projection = getDocProjection(doc);
                  const docId = projection.docId;
                  const selected = selectedIds.includes(docId);

                  return (
                    <TableRow key={docId || projection.code || doc.filename} className={cn(selected && 'bg-blue-50/60')}>
                      <TableCell className="px-4">
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={!docId}
                          onChange={() => toggleSelected(docId)}
                          className="size-4 rounded border-slate-300"
                          aria-label="Chọn hồ sơ"
                        />
                      </TableCell>
                      <TableCell className="max-w-[220px] px-4">
                        <div className="font-black text-blue-700">{clean(projection.code)}</div>
                        <div className="mt-1 truncate text-xs text-slate-500">{doc.filename || docId}</div>
                      </TableCell>
                      <TableCell className="px-4">
                        <div className="flex items-center gap-2">
                          <span className="flex size-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                            <UserRound className="size-4" />
                          </span>
                          <span className="font-semibold">{clean(projection.owner)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="px-4">
                        <div className="font-semibold">Thửa {clean(projection.parcel)}</div>
                        <div className="text-xs text-slate-500">Tờ {clean(projection.map)}</div>
                      </TableCell>
                      <TableCell className="max-w-[320px] px-4">
                        <div className="flex items-start gap-2 whitespace-normal text-sm leading-5">
                          <MapPin className="mt-0.5 size-4 shrink-0 text-slate-400" />
                          {clean(projection.address)}
                        </div>
                      </TableCell>
                      <TableCell className="px-4">
                        <Badge variant="outline" className="border-slate-200 bg-slate-50">
                          {clean(projection.area)} m²
                        </Badge>
                      </TableCell>
                      <TableCell className="px-4">
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-lg"
                            disabled={!docId || exporting}
                            onClick={() => exportExcel([docId])}
                          >
                            <Download className="size-4" />
                            Excel
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="rounded-lg bg-slate-950 text-white hover:bg-slate-800"
                            disabled={!docId}
                            onClick={() => openAudit(doc)}
                          >
                            <Eye className="size-4" />
                            Audit
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>

      <Sheet open={!!auditDoc} onOpenChange={open => !open && setAuditDoc(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
          <SheetHeader className="border-b border-slate-100">
            <SheetTitle className="flex items-center gap-2">
              <History className="size-5 text-blue-700" />
              Audit log hồ sơ
            </SheetTitle>
            <SheetDescription>
              Theo dõi trạng thái trường, nguồn trích xuất, độ tin cậy và trang bằng chứng.
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4 px-4 pb-6">
            {auditDoc && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Hồ sơ</div>
                <div className="mt-1 font-black text-slate-950">{clean(getDocProjection(auditDoc).code)}</div>
                <div className="mt-1 text-sm text-slate-600">{auditDoc.filename || getDocId(auditDoc)}</div>
              </div>
            )}

            {(auditPayload?.message || auditPayload?.api_error) && !auditLoading && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                {auditPayload?.message}
                {auditPayload?.api_error && (
                  <div className="mt-1 text-xs font-semibold text-amber-700">
                    API audit: {auditPayload.api_error}
                  </div>
                )}
              </div>
            )}

            {auditLoading ? (
              <div className="flex h-48 items-center justify-center gap-3 text-slate-500">
                <Loader2 className="size-6 animate-spin text-blue-700" />
                Đang tải audit grid...
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50 hover:bg-slate-50">
                      <TableHead className="px-3 text-xs font-black uppercase text-slate-500">Trường</TableHead>
                      <TableHead className="px-3 text-xs font-black uppercase text-slate-500">Trạng thái</TableHead>
                      <TableHead className="px-3 text-xs font-black uppercase text-slate-500">Nguồn</TableHead>
                      <TableHead className="px-3 text-xs font-black uppercase text-slate-500">Confidence</TableHead>
                      <TableHead className="px-3 text-xs font-black uppercase text-slate-500">Bằng chứng</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {auditRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-32 text-center text-slate-500">
                          Chưa có audit log cho hồ sơ này.
                        </TableCell>
                      </TableRow>
                    ) : auditRows.slice(0, 120).map((row: any, index: number) => (
                      <TableRow key={`${row.field || row.name || index}`}>
                        <TableCell className="max-w-[220px] whitespace-normal px-3 font-semibold">
                          {clean(row.field || row.name || row.key)}
                        </TableCell>
                        <TableCell className="px-3">
                          <Badge
                            variant="outline"
                            className={cn(
                              'border-slate-200',
                              row.status === 'resolved' && 'border-emerald-200 bg-emerald-50 text-emerald-700',
                              row.status === 'unclear' && 'border-amber-200 bg-amber-50 text-amber-700',
                            )}
                          >
                            {clean(row.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-3">{clean(row.source)}</TableCell>
                        <TableCell className="px-3">
                          {typeof row.confidence === 'number' ? `${Math.round(row.confidence * 100)}%` : clean(row.confidence)}
                        </TableCell>
                        <TableCell className="max-w-[260px] whitespace-normal px-3 text-xs leading-5 text-slate-600">
                          {Array.isArray(row.evidence_pages) && row.evidence_pages.length > 0 && (
                            <div className="font-semibold text-slate-800">Trang {row.evidence_pages.join(', ')}</div>
                          )}
                          <div>{clean(row.raw_excerpt || row.value || row.message)}</div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </main>
  );
}
