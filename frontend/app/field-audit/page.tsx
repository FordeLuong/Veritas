'use client';

import type { ReactNode } from 'react';
import { startTransition, useDeferredValue, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Database, ExternalLink, FileCheck2, FileImage, FileJson, FileText, Loader2, RefreshCw, Search, Sparkles, Target } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { apiClient } from '@/lib/api/client';
import type { FieldEvalGroundTruthEntry, FieldEvalResponse, FieldEvalRow, FieldEvalSampleResponse, FieldEvalSummary } from '@/lib/api/schemas';
import type { ExtractedDocument } from '@/hooks/use-document-extract';

const ROOT_KEY_DEFAULT = 'data.extractedData';
const DRAFT_KEY = 'veritas.field_audit.draft';
const OWNER_CORE_FIELD_KEYS = ['ho_ten', 'nam_sinh', 'cmnd_so', 'dia_chi_thuong_tru'] as const;
const BASE_CORE_FIELD_PATHS = [
  'thong_tin_gcn.so_phat_hanh',
  'thong_tin_gcn.so_vao_so_cap',
  'thong_tin_gcn.co_quan_cap',
  'thong_tin_gcn.ngay_ky_cap',
  'thua_dat.thua_dat_so',
  'thua_dat.to_ban_do_so',
  'thua_dat.dia_chi',
  'thua_dat.dien_tich_phap_ly',
  'thua_dat.dien_tich_do_dac_moi',
  'thua_dat.hinh_thuc_su_dung',
  'thua_dat.nguon_goc',
  'bang_toa_do_goc_ranh.he_toa_do',
] as const;
const USAGE_CORE_FIELD_KEYS = ['muc_dich', 'dien_tich', 'thoi_han'] as const;
const EVAL_SCOPE_OPTIONS = [
  { id: 'core20', label: 'Core', description: 'Chỉ chấm nhóm field trọng yếu của sổ đỏ' },
  { id: 'all', label: 'Toàn bộ', description: 'Chấm toàn bộ leaf fields trong JSON' },
] as const;

type StatusFilter = 'all' | 'correct' | 'incorrect' | 'missing' | 'unexpected' | 'filled' | 'empty';
type EvalScope = (typeof EVAL_SCOPE_OPTIONS)[number]['id'];

interface FieldAuditPageProps {
  selectedDocument?: (ExtractedDocument & Record<string, unknown>) | null;
}

function prettyJson(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function displayValue(value: unknown) {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function parseLooseValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed === 'null') return null;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return raw;
}

function buildExpectedFlatMap(rowExpectedMap: Record<string, string>) {
  const out: Record<string, unknown> = {};
  for (const [path, raw] of Object.entries(rowExpectedMap)) {
    const parsed = parseLooseValue(raw);
    if (parsed !== undefined) out[path] = parsed;
  }
  return out;
}

function looksLikeFlatPathMap(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && Object.keys(value).some((key) => key.includes('.') || key.includes('['));
}

function setNestedPath(target: Record<string, any>, path: string, value: unknown) {
  const parts = path.split('.');
  let current: any = target;
  for (let i = 0; i < parts.length; i += 1) {
    const match = parts[i].match(/^([^\[]+)(?:\[(\d+)\])?$/);
    if (!match) return;
    const key = match[1];
    const index = match[2] === undefined ? undefined : Number(match[2]);
    const isLast = i === parts.length - 1;

    if (index === undefined) {
      if (isLast) current[key] = value;
      else current = current[key] ?? (current[key] = {});
      continue;
    }

    const nextPart = parts[i + 1] || '';
    if (!Array.isArray(current[key])) current[key] = [];
    if (current[key][index] === undefined) current[key][index] = nextPart.includes('[') ? [] : {};
    if (isLast) current[key][index] = value;
    else current = current[key][index];
  }
}

function expandFlatPathMap(value: unknown) {
  if (!looksLikeFlatPathMap(value)) return value;
  const nested: Record<string, any> = {};
  for (const [path, child] of Object.entries(value)) {
    setNestedPath(nested, path, child);
  }
  return nested;
}

function statusTone(status: string) {
  switch (status) {
    case 'correct':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'incorrect':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'missing':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    case 'unexpected':
      return 'bg-sky-100 text-sky-800 border-sky-200';
    case 'filled':
      return 'bg-indigo-100 text-indigo-800 border-indigo-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function countByStatus(rows: FieldEvalRow[]) {
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
  return counts;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEmptyValue(value: unknown) {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (isPlainObject(value)) return Object.keys(value).length === 0;
  return false;
}

function valuesEqual(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function flattenLeafFields(value: unknown, path = '', out: Record<string, unknown> = {}) {
  if (Array.isArray(value)) {
    if (value.length === 0 && path) out[path] = [];
    value.forEach((item, index) => flattenLeafFields(item, path ? `${path}[${index}]` : `[${index}]`, out));
    return out;
  }

  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0 && path) out[path] = {};
    for (const [key, child] of entries) {
      flattenLeafFields(child, path ? `${path}.${key}` : key, out);
    }
    return out;
  }

  if (path) out[path] = value;
  return out;
}

function ownerIndexesFromFlatMaps(...flatMaps: Record<string, unknown>[]) {
  const indexes = new Set<number>();
  for (const flatMap of flatMaps) {
    for (const path of Object.keys(flatMap)) {
      const match = path.match(/^chu_so_huu\[(\d+)\]\./);
      if (match) indexes.add(Number(match[1]));
    }
  }
  if (indexes.size === 0) indexes.add(0);
  return Array.from(indexes).sort((a, b) => a - b);
}

function usageIndexesFromFlatMaps(...flatMaps: Record<string, unknown>[]) {
  const indexes = new Set<number>();
  for (const flatMap of flatMaps) {
    for (const path of Object.keys(flatMap)) {
      const match = path.match(/^thua_dat\.chi_tiet_su_dung\[(\d+)\]\./);
      if (match) indexes.add(Number(match[1]));
    }
  }
  if (indexes.size === 0) indexes.add(0);
  return Array.from(indexes).sort((a, b) => a - b);
}

function buildCoreFieldPaths(...flatMaps: Record<string, unknown>[]) {
  const ownerPaths = ownerIndexesFromFlatMaps(...flatMaps).flatMap((index) =>
    OWNER_CORE_FIELD_KEYS.map((key) => `chu_so_huu[${index}].${key}`)
  );
  const usagePaths = usageIndexesFromFlatMaps(...flatMaps).flatMap((index) =>
    USAGE_CORE_FIELD_KEYS.map((key) => `thua_dat.chi_tiet_su_dung[${index}].${key}`)
  );
  return [
    ...BASE_CORE_FIELD_PATHS.slice(0, 4),
    ...ownerPaths,
    ...BASE_CORE_FIELD_PATHS.slice(4, 11),
    ...usagePaths,
    ...BASE_CORE_FIELD_PATHS.slice(11),
  ];
}

function pickCoreFields(flatMap: Record<string, unknown>, corePaths = buildCoreFieldPaths(flatMap)) {
  const picked: Record<string, unknown> = {};
  for (const path of corePaths) {
    picked[path] = Object.prototype.hasOwnProperty.call(flatMap, path) ? flatMap[path] : null;
  }
  return picked;
}

function pickFieldScope(flatMap: Record<string, unknown>, scope: EvalScope, corePaths?: string[]) {
  return scope === 'core20' ? pickCoreFields(flatMap, corePaths) : flatMap;
}

function buildScopedDisplayPayload({
  payload,
  rootKey,
  scope,
}: {
  payload: unknown;
  rootKey: string;
  scope: EvalScope;
}) {
  const resolved = resolveRootValue(payload, rootKey);
  if (resolved === undefined) {
    throw new Error(`Không tìm thấy root key "${rootKey}" trong JSON.`);
  }

  if (scope === 'all') {
    return resolved;
  }

  return pickCoreFields(flattenLeafFields(resolved));
}

function resolveRootValue(payload: unknown, rootKey: string) {
  if (!rootKey.trim()) return payload;

  return rootKey
    .split('.')
    .filter(Boolean)
    .reduce<unknown>((current, key) => {
      if (current && typeof current === 'object' && key in (current as Record<string, unknown>)) {
        return (current as Record<string, unknown>)[key];
      }
      return undefined;
    }, payload);
}

function resolveExpectedRootValue(payload: unknown, rootKey: string) {
  if (!rootKey.trim()) return payload;
  const resolved = resolveRootValue(payload, rootKey);
  return resolved === undefined ? payload : resolved;
}

function evaluateFieldMappingLocal({
  predicted,
  expected,
  rootKey,
  scope,
}: {
  predicted: unknown;
  expected?: unknown;
  rootKey?: string;
  scope: EvalScope;
}): FieldEvalResponse {
  const predictedRoot = resolveRootValue(predicted, rootKey || '');
  if (predictedRoot === undefined) {
    throw new Error(`Không tìm thấy root key "${rootKey}" trong predicted JSON.`);
  }

  const expectedRoot = expected === undefined ? undefined : resolveExpectedRootValue(expected, rootKey || '');
  const predictedFullFlat = flattenLeafFields(predictedRoot);
  const expectedFullFlat = expectedRoot === undefined ? {} : flattenLeafFields(expectedRoot);
  const corePaths = buildCoreFieldPaths(predictedFullFlat, expectedFullFlat);
  const predictedFlat = pickFieldScope(predictedFullFlat, scope, corePaths);
  const expectedFlat = expectedRoot === undefined ? {} : pickFieldScope(expectedFullFlat, scope, corePaths);

  const predictedPaths = new Set(Object.keys(predictedFlat));
  const expectedPaths = new Set(Object.keys(expectedFlat));
  const allPaths =
    scope === 'core20'
      ? corePaths
      : Array.from(new Set([...predictedPaths, ...expectedPaths])).sort((a, b) => a.localeCompare(b));

  const fields: FieldEvalRow[] = allPaths.map((path) => {
    const predictedHas = Object.prototype.hasOwnProperty.call(predictedFlat, path);
    const expectedHas = Object.prototype.hasOwnProperty.call(expectedFlat, path);
    const predictedValue = predictedFlat[path];
    const expectedValue = expectedFlat[path];
    const predictedEmpty = predictedHas ? isEmptyValue(predictedValue) : true;
    const expectedEmpty = expectedHas ? isEmptyValue(expectedValue) : true;

    let status = 'empty';
    if (expected === undefined) {
      status = predictedEmpty ? 'empty' : 'filled';
    } else if (predictedHas && expectedHas) {
      status = valuesEqual(predictedValue, expectedValue) ? 'correct' : 'incorrect';
    } else if (predictedHas) {
      status = 'unexpected';
    } else {
      status = 'missing';
    }

    return {
      path,
      predicted: predictedHas ? predictedValue : undefined,
      expected: expectedHas ? expectedValue : undefined,
      predicted_empty: predictedEmpty,
      expected_empty: expectedEmpty,
      status,
    };
  });

  const correctPaths = fields.filter((row) => row.status === 'correct').map((row) => row.path);
  const incorrectPaths = fields.filter((row) => row.status === 'incorrect').map((row) => row.path);
  const missingPaths = fields.filter((row) => row.status === 'missing').map((row) => row.path);
  const unexpectedPaths = fields.filter((row) => row.status === 'unexpected').map((row) => row.path);

  const correctFields = correctPaths.length;
  const incorrectSharedFields = incorrectPaths.length;
  const missingFields = missingPaths.length;
  const unexpectedFields = unexpectedPaths.length;
  const matchedPaths = correctFields + incorrectSharedFields;
  const predictedTotal = Object.keys(predictedFlat).length;
  const expectedTotal = Object.keys(expectedFlat).length;
  const predictedNonEmpty = Object.values(predictedFlat).filter((value) => !isEmptyValue(value)).length;
  const expectedNonEmpty = Object.values(expectedFlat).filter((value) => !isEmptyValue(value)).length;

  let precision = 0;
  let recall = 0;
  let f1 = 0;

  if (expected !== undefined) {
    precision = correctFields / (correctFields + incorrectSharedFields + unexpectedFields || 1);
    recall = correctFields / (correctFields + incorrectSharedFields + missingFields || 1);
    f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  }

  const summary: FieldEvalSummary = {
    predicted_total_leaf_fields: predictedTotal,
    predicted_non_empty_fields: predictedNonEmpty,
    expected_total_leaf_fields: expectedTotal,
    expected_non_empty_fields: expectedNonEmpty,
    matched_paths: matchedPaths,
    correct_fields: correctFields,
    incorrect_shared_fields: incorrectSharedFields,
    unexpected_fields: unexpectedFields,
    missing_fields: missingFields,
    precision,
    recall,
    f1,
    correct_paths: correctPaths,
    incorrect_paths: incorrectPaths,
    missing_paths: missingPaths,
    unexpected_paths: unexpectedPaths,
  };

  return {
    success: true,
    summary,
    fields,
    predicted_flat: predictedFlat,
    expected_flat: expectedFlat,
  };
}

async function evaluateFieldMappingRemote({
  predicted,
  expected,
  rootKey,
  scope,
}: {
  predicted: unknown;
  expected?: unknown;
  rootKey?: string;
  scope: EvalScope;
}): Promise<FieldEvalResponse> {
  const predictedRoot = resolveRootValue(predicted, rootKey || '');
  if (predictedRoot === undefined) {
    throw new Error(`KhÃ´ng tÃ¬m tháº¥y root key "${rootKey}" trong predicted JSON.`);
  }

  const expectedRoot = expected === undefined ? undefined : resolveExpectedRootValue(expected, rootKey || '');
  return apiClient.evaluateFieldMapping({
    predicted: expandFlatPathMap(predictedRoot),
    expected: expectedRoot === undefined ? undefined : expandFlatPathMap(expectedRoot),
    profile: scope === 'core20' ? 'redbook_soft' : 'all_exact',
  });
}

function getSelectedDocumentExtractedData(selectedDocument?: (ExtractedDocument & Record<string, unknown>) | null) {
  if (!selectedDocument) return null;
  const doc = selectedDocument as Record<string, any>;
  return doc.extractedData || doc.extracted_data || doc.metadata?.extractedData || doc.metadata?.extracted_data || null;
}

function resolveSelectedDocumentFileSource(selectedDocument?: (ExtractedDocument & Record<string, unknown>) | null) {
  if (!selectedDocument) return null;

  const doc = selectedDocument as Record<string, any>;
  const directUrl = doc.mediaUrl || doc.mediaPath || doc.metadata?.mediaUrl || doc.metadata?.mediaPath || doc.metadata?.fileUrl || doc.fileUrl || doc.url;
  const explicitMediaId = doc.mediaId || doc.media_id || doc.metadata?.mediaId || doc.metadata?.media_id;
  const fallbackMediaId = !explicitMediaId && (doc.mediaPath || doc.mediaUrl || doc.type) ? doc._id || doc.id : undefined;
  const mediaId = explicitMediaId || fallbackMediaId;

  return {
    mediaId: typeof mediaId === 'string' ? mediaId : undefined,
    url: typeof directUrl === 'string' ? directUrl : undefined,
    name: typeof doc.name === 'string' ? doc.name : 'document',
    documentType: typeof doc.documentType === 'string' ? doc.documentType : undefined,
  };
}

function normalizeDocumentUrl(inputUrl?: string) {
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
}

function buildDocumentPreviewUrl(source: ReturnType<typeof resolveSelectedDocumentFileSource>) {
  if (!source) return undefined;
  if (source.mediaId) return apiClient.getOriginalFileUrl(source.mediaId);

  const directUrl = source.url;
  if (!directUrl) return undefined;

  if (directUrl.includes('res.cloudinary.com')) {
    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
    return `${apiBaseUrl}/medias/cloudinary-file?url=${encodeURIComponent(directUrl)}`;
  }

  return directUrl;
}

function detectDocumentKind(name?: string, url?: string, documentType?: string) {
  const haystack = `${name || ''} ${url || ''} ${documentType || ''}`.toLowerCase();
  if (/\.pdf(\?|$)/.test(haystack) || haystack.includes('application/pdf')) return 'pdf';
  if (/\.(png|jpe?g|webp|bmp|tiff?|gif)(\?|$)/.test(haystack) || haystack.includes('image')) return 'image';
  return 'pdf';
}

export default function FieldAuditPage({ selectedDocument = null }: FieldAuditPageProps) {
  const [predictedText, setPredictedText] = useState('');
  const [expectedText, setExpectedText] = useState('');
  const [rootKey, setRootKey] = useState(ROOT_KEY_DEFAULT);
  const [evalScope, setEvalScope] = useState<EvalScope>('core20');
  const [result, setResult] = useState<FieldEvalResponse | null>(null);
  const [sampleMeta, setSampleMeta] = useState<FieldEvalSampleResponse | null>(null);
  const [groundTruthSamples, setGroundTruthSamples] = useState<FieldEvalGroundTruthEntry[]>([]);
  const [selectedGroundTruthId, setSelectedGroundTruthId] = useState('');
  const [groundTruthMeta, setGroundTruthMeta] = useState<FieldEvalGroundTruthEntry | null>(null);
  const [rowExpectedMap, setRowExpectedMap] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingGroundTruth, setLoadingGroundTruth] = useState(false);
  const deferredSearch = useDeferredValue(search);
  const selectedDocumentExtractedData = getSelectedDocumentExtractedData(selectedDocument);
  const selectedDocumentName = selectedDocument?.name || 'Tài liệu hiện tại';

  useEffect(() => {
    const saved = localStorage.getItem(DRAFT_KEY);
    if (!saved) return;
    try {
      const draft = JSON.parse(saved);
      setPredictedText(draft.predictedText || '');
      setExpectedText(draft.expectedText || '');
      setRootKey(draft.rootKey || ROOT_KEY_DEFAULT);
      setRowExpectedMap(draft.rowExpectedMap || {});
      setEvalScope(draft.evalScope === 'all' ? 'all' : 'core20');
      setSelectedGroundTruthId(draft.selectedGroundTruthId || '');
    } catch {
      localStorage.removeItem(DRAFT_KEY);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadGroundTruthIndex() {
      try {
        const response = await apiClient.getFieldEvalGroundTruthIndex();
        if (!isMounted) return;
        setGroundTruthSamples(response.samples);
        setSelectedGroundTruthId((current) => current || response.samples[0]?.sample_id || '');
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Khong tai duoc danh sach ground truth redbook.');
        }
      }
    }

    loadGroundTruthIndex();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ predictedText, expectedText, rootKey, rowExpectedMap, evalScope, selectedGroundTruthId })
    );
  }, [evalScope, expectedText, predictedText, rootKey, rowExpectedMap, selectedGroundTruthId]);

  function applyResponse(next: FieldEvalResponse) {
    setResult(next);
    const nextMap: Record<string, string> = {};
    for (const row of next.fields) {
      nextMap[row.path] = row.expected_empty ? '' : displayValue(row.expected);
    }
    setRowExpectedMap(nextMap);
    const generatedExpected = buildExpectedFlatMap(nextMap);
    if (!expectedText.trim() && Object.keys(generatedExpected).length > 0) {
      setExpectedText(prettyJson(generatedExpected));
    }
  }

  async function runEvaluation(includeExpected: boolean) {
    if (!predictedText.trim()) {
      setError('Cần nhập predicted JSON trước.');
      return;
    }

    try {
      setLoading(true);
      setError('');
      const predicted = JSON.parse(predictedText);
      let expected: unknown = undefined;

      if (includeExpected) {
        expected = expectedText.trim() ? JSON.parse(expectedText) : buildExpectedFlatMap(rowExpectedMap);
      }

      const nextResult = includeExpected
        ? await evaluateFieldMappingRemote({
            predicted,
            expected,
            rootKey: rootKey.trim() || undefined,
            scope: evalScope,
          })
        : evaluateFieldMappingLocal({
          predicted,
          expected,
          rootKey: rootKey.trim() || undefined,
          scope: evalScope,
        });
      applyResponse(nextResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đánh giá field mapping.');
    } finally {
      setLoading(false);
    }
  }

  async function loadSample() {
    try {
      setLoading(true);
      setError('');
      const sample = await apiClient.getFieldEvalSample(rootKey.trim() || undefined);
      setSampleMeta(sample);
      const nextPredictedText = prettyJson(
        buildScopedDisplayPayload({
          payload: sample.sample,
          rootKey: rootKey.trim(),
          scope: evalScope,
        })
      );
      setPredictedText(nextPredictedText);
      if (evalScope === 'core20') {
        setRootKey('');
      }
      setExpectedText('');
      setResult(null);
      setRowExpectedMap({});
      setGroundTruthMeta(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được sample backend_output.json.');
    } finally {
      setLoading(false);
    }
  }

  async function loadGroundTruthSample(autoEvaluate = true) {
    const sampleId = selectedGroundTruthId || groundTruthSamples[0]?.sample_id;
    if (!sampleId) {
      setError('Chua co ground truth sample de nap.');
      return;
    }

    try {
      setLoadingGroundTruth(true);
      setError('');
      const response = await apiClient.getFieldEvalGroundTruth(sampleId);
      const selectedMeta = response.label || groundTruthSamples.find((item) => item.sample_id === sampleId) || null;
      const nextExpectedText = prettyJson(response.ground_truth);

      setSelectedGroundTruthId(sampleId);
      setGroundTruthMeta(selectedMeta);
      setExpectedText(nextExpectedText);
      setSampleMeta(null);

      if (autoEvaluate && predictedText.trim()) {
        const predicted = JSON.parse(predictedText);
        const nextResult = await evaluateFieldMappingRemote({
          predicted,
          expected: response.ground_truth,
          rootKey: rootKey.trim() || undefined,
          scope: evalScope,
        });
        applyResponse(nextResult);
        setExpectedText(nextExpectedText);
      } else {
        setResult(null);
        setRowExpectedMap({});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Khong nap duoc ground truth sample.');
    } finally {
      setLoadingGroundTruth(false);
    }
  }

  function handleExpectedRowChange(path: string, value: string) {
    const next = { ...rowExpectedMap, [path]: value };
    setRowExpectedMap(next);
    setExpectedText(prettyJson(buildExpectedFlatMap(next)));
  }

  function clearAll() {
    setPredictedText('');
    setExpectedText('');
    setRootKey(ROOT_KEY_DEFAULT);
    setEvalScope('core20');
    setResult(null);
    setRowExpectedMap({});
    setSampleMeta(null);
    setGroundTruthMeta(null);
    setError('');
    setSearch('');
    setStatusFilter('all');
    localStorage.removeItem(DRAFT_KEY);
  }

  function loadFromSelectedDocument() {
    if (!selectedDocumentExtractedData) {
      setError('Tài liệu đang chọn chưa có extractedData để đổ vào predicted JSON.');
      return;
    }

    setError('');
    const nextPredictedText = prettyJson(
      buildScopedDisplayPayload({
        payload: selectedDocumentExtractedData,
        rootKey: '',
        scope: evalScope,
      })
    );
    setPredictedText(nextPredictedText);
    setRootKey('');
    setExpectedText('');
    setResult(null);
    setRowExpectedMap({});
    setSampleMeta(null);
    setGroundTruthMeta(null);
  }

  async function generateExpectedFromPredicted() {
    if (!predictedText.trim()) {
      setError('Cần có predicted JSON trước khi tạo expected skeleton.');
      return;
    }

    try {
      setLoading(true);
      setError('');
      const predicted = JSON.parse(predictedText);
      const rootValue = resolveRootValue(predicted, rootKey.trim());

      if (rootValue === undefined) {
        setError(`Không tìm thấy root key "${rootKey}" trong predicted JSON.`);
        return;
      }

      const expectedSkeleton = prettyJson(
        buildScopedDisplayPayload({
          payload: predicted,
          rootKey: rootKey.trim(),
          scope: evalScope,
        })
      );
      setExpectedText(expectedSkeleton);
      applyResponse(
        evaluateFieldMappingLocal({
          predicted,
          expected: rootValue,
          rootKey: rootKey.trim() || undefined,
          scope: evalScope,
        })
      );
      setExpectedText(expectedSkeleton);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tạo expected từ predicted.');
    } finally {
      setLoading(false);
    }
  }

  const rows = result?.fields || [];
  const counts = countByStatus(rows);
  const filteredRows = rows.filter((row) => {
    if (statusFilter !== 'all' && row.status !== statusFilter) return false;
    if (!deferredSearch.trim()) return true;
    const q = deferredSearch.toLowerCase();
    return row.path.toLowerCase().includes(q) || displayValue(row.predicted).toLowerCase().includes(q) || displayValue(row.expected).toLowerCase().includes(q);
  });
  const summary: FieldEvalSummary | null = result?.summary || null;
  const referenceCorePaths = result?.predicted_flat ? buildCoreFieldPaths(result.predicted_flat) : buildCoreFieldPaths({});
  const busy = loading || loadingGroundTruth;

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(15,118,110,0.15),_transparent_32%),linear-gradient(180deg,_rgba(248,250,252,1)_0%,_rgba(241,245,249,1)_100%)]">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-4 py-6 md:px-6 lg:px-8">
        <div className="flex flex-col gap-4 rounded-[28px] border border-slate-200/80 bg-white/85 p-6 shadow-[0_30px_80px_-45px_rgba(15,23,42,0.45)] backdrop-blur">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-[11px] font-black uppercase tracking-[0.22em] text-teal-700">
                <Sparkles className="h-3.5 w-3.5" />
                Field Audit
              </div>
              <div>
                <h1 className="font-serif text-3xl font-semibold tracking-tight text-slate-900 md:text-4xl">
                  Đo coverage field và F1 trực tiếp trên JSON
                </h1>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
                  Paste predicted JSON, điền ground truth theo từng path, rồi xem ngay số trường đúng, thiếu hoặc dư.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge variant="outline" className="border-teal-200 bg-teal-50 text-[11px] font-bold text-teal-700">
                    {evalScope === 'core20' ? 'Đang chấm nhóm field trọng yếu' : 'Đang chấm toàn bộ leaf fields'}
                  </Badge>
                  <Badge variant="outline" className="border-slate-200 bg-white text-[11px] font-semibold text-slate-600">
                    Có thể chuyển ngay trên UI
                  </Badge>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={loadSample} disabled={busy} className="gap-2">
                <Database className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                Load backend sample
              </Button>
              <Button variant="outline" onClick={loadFromSelectedDocument} disabled={busy || !selectedDocumentExtractedData} className="gap-2">
                <FileJson className="h-4 w-4" />
                Lấy từ tài liệu đang chọn
              </Button>
              <Button variant="outline" onClick={generateExpectedFromPredicted} disabled={busy} className="gap-2">
                <Sparkles className="h-4 w-4" />
                Tạo expected từ predicted
              </Button>
              <Button variant="outline" onClick={() => runEvaluation(false)} disabled={busy} className="gap-2">
                <FileJson className="h-4 w-4" />
                Phân tích fields
              </Button>
              <Button onClick={() => runEvaluation(true)} disabled={busy} className="gap-2">
                <Target className="h-4 w-4" />
                Tính F1
              </Button>
              <Button variant="ghost" onClick={clearAll} disabled={busy} className="gap-2">
                <RefreshCw className="h-4 w-4" />
                Clear
              </Button>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-[250px_320px_minmax(0,1fr)_360px]">
            <div className="space-y-2">
              <label className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Root key</label>
              <input
                value={rootKey}
                onChange={(e) => setRootKey(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 outline-none transition focus:border-teal-400 focus:bg-white"
                placeholder="data.extractedData"
              />
              <p className="text-xs leading-5 text-slate-500">
                Để trống nếu JSON bạn paste đã là object cần audit. Mặc định dùng `data.extractedData`.
              </p>
              <p className="text-xs leading-5 text-slate-500">
                {evalScope === 'core20'
                  ? 'Metrics hiện chỉ tính trên nhóm field cốt lõi.'
                  : 'Metrics hiện đang quét toàn bộ leaf fields trong JSON.'}
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Ground truth</label>
              <select
                value={selectedGroundTruthId}
                onChange={(e) => setSelectedGroundTruthId(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 outline-none transition focus:border-teal-400 focus:bg-white"
              >
                {groundTruthSamples.length === 0 ? (
                  <option value="">Chua co sample</option>
                ) : (
                  groundTruthSamples.map((sample) => (
                    <option key={sample.sample_id} value={sample.sample_id}>
                      {sample.sample_id}
                    </option>
                  ))
                )}
              </select>
              <Button
                variant="outline"
                onClick={() => loadGroundTruthSample(true)}
                disabled={busy || groundTruthSamples.length === 0}
                className="h-11 w-full gap-2"
              >
                {loadingGroundTruth ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />}
                Nap GT va tinh F1
              </Button>
              <p className="text-xs leading-5 text-slate-500">
                Chon ground truth redbook da map, nap vao Expected JSON va so sanh voi predicted hien tai.
              </p>
            </div>

            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/80 px-4 py-3 text-xs leading-6 text-slate-600">
              <p><span className="font-bold text-slate-800">Mẹo:</span> trong cột expected, nhập `null` nếu ground truth thật sự rỗng.</p>
              <p><span className="font-bold text-slate-800">Expected JSON</span> có thể là nested JSON bình thường hoặc flat JSON dạng <code>{`{ "thua_dat.dien_tich_phap_ly": "79 m2" }`}</code>.</p>
              {sampleMeta?.success && (
                <p className="font-semibold text-teal-700">Đã nạp sample từ `debug_logs/backend_output.json`.</p>
              )}
              {selectedDocument && (
                <p className="font-semibold text-slate-700">
                  Tài liệu đang chọn: <span className="text-teal-700">{selectedDocumentName}</span>
                </p>
              )}
            </div>

            <Card className="border-slate-200/80 bg-white/80 shadow-none">
              <CardHeader className="gap-3 pb-3">
                <div>
                  <CardTitle className="text-base">Phạm vi chấm</CardTitle>
                <CardDescription>Chuyển nhanh giữa preset field trọng yếu và chế độ chấm toàn bộ.</CardDescription>
                </div>
                <Tabs value={evalScope} onValueChange={(value) => setEvalScope(value as EvalScope)}>
                  <TabsList className="grid h-auto grid-cols-2 gap-1 bg-slate-100/90 p-1">
                    {EVAL_SCOPE_OPTIONS.map((option) => (
                      <TabsTrigger key={option.id} value={option.id} className="text-[11px] font-bold">
                        {option.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  <TabsContent value={evalScope} className="hidden" />
                </Tabs>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                <p className="text-xs leading-5 text-slate-600">
                  {evalScope === 'core20'
                    ? 'Danh sách dưới đây là nhóm field ưu tiên nhất khi demo chất lượng đọc sổ đỏ.'
                    : 'Bạn đang chấm toàn bộ JSON, nhưng danh sách dưới đây vẫn là bộ field trọng yếu để tham chiếu nhanh.'}
                </p>
                <ScrollArea className="h-48 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
                  <div className="space-y-2">
                    {referenceCorePaths.map((path, index) => (
                      <div key={path} className="flex items-start gap-2 rounded-lg bg-white px-3 py-2 text-xs text-slate-700">
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-100 font-bold text-teal-700">
                          {index + 1}
                        </span>
                        <code className="break-words font-mono">{path}</code>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </CardContent>
            </Card>
          </div>
        </div>

        {error && (
          <Card className="border-rose-200 bg-rose-50/85">
            <CardContent className="flex items-start gap-3 pt-6">
              <AlertCircle className="mt-0.5 h-5 w-5 text-rose-600" />
              <div className="space-y-1">
                <p className="font-semibold text-rose-800">Có lỗi khi xử lý JSON</p>
                <p className="text-sm text-rose-700">{error}</p>
              </div>
            </CardContent>
          </Card>
        )}

        <div className="grid gap-6 xl:grid-cols-[1.1fr_1.1fr_1.4fr]">
          <Card className="overflow-hidden border-slate-200/80 bg-white/85">
            <CardHeader className="border-b border-slate-100">
              <CardTitle>Predicted JSON</CardTitle>
              <CardDescription>Paste raw output hoặc toàn bộ `backend_output.json`.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Textarea
                value={predictedText}
                onChange={(e) => setPredictedText(e.target.value)}
                placeholder='{"data":{"extractedData":{...}}}'
                className="min-h-[460px] resize-none rounded-none border-0 bg-white px-5 py-4 font-mono text-xs leading-6 shadow-none focus-visible:ring-0"
              />
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-slate-200/80 bg-white/85">
            <CardHeader className="border-b border-slate-100">
              <CardTitle>Expected JSON</CardTitle>
              <CardDescription>Ground truth có thể nhập tay hoặc auto sync từ bảng field bên phải.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Textarea
                value={expectedText}
                onChange={(e) => setExpectedText(e.target.value)}
                placeholder='{"thong_tin_gcn.so_phat_hanh":"BA 350137"}'
                className="min-h-[460px] resize-none rounded-none border-0 bg-white px-5 py-4 font-mono text-xs leading-6 shadow-none focus-visible:ring-0"
              />
            </CardContent>
          </Card>

          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
              <MetricCard
                icon={<FileJson className="h-4 w-4" />}
                label={summary?.target_fields ? 'Target fields' : 'Leaf fields'}
                value={summary ? String(summary.target_fields || summary.predicted_total_leaf_fields) : '--'}
                hint={summary ? `${summary.predicted_non_empty_fields} có giá trị${summary.coverage !== undefined ? ` • coverage ${summary.coverage.toFixed(3)}` : ''}` : 'Phân tích predicted để thấy tổng số field'}
                tone="slate"
              />
              <MetricCard
                icon={<CheckCircle2 className="h-4 w-4" />}
                label="Correct"
                value={summary ? String(summary.correct_fields) : '--'}
                hint={summary ? `${summary.incorrect_shared_fields} incorrect` : 'Cần expected để tính đúng/sai'}
                tone="emerald"
              />
              <MetricCard
                icon={<Target className="h-4 w-4" />}
                label="Precision"
                value={summary ? summary.precision.toFixed(3) : '--'}
                hint={summary ? `Recall ${summary.recall.toFixed(3)} • F1 ${summary.f1.toFixed(3)}` : 'Chưa có expected'}
                tone="teal"
              />
              <MetricCard
                icon={<AlertCircle className="h-4 w-4" />}
                label="Missing / Unexpected"
                value={summary ? `${summary.missing_fields} / ${summary.unexpected_fields}` : '--'}
                hint="Thiếu so với GT / dư so với GT"
                tone="amber"
              />
            </div>

            <Card className="border-slate-200/80 bg-white/85">
              <CardHeader>
                <CardTitle className="text-base">Field breakdown</CardTitle>
                <CardDescription>Đếm nhanh theo status để biết nhóm nào đang lỗi nhiều nhất.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <StatusPill label="Filled" count={counts.filled || 0} status="filled" />
                <StatusPill label="Correct" count={counts.correct || 0} status="correct" />
                <StatusPill label="Incorrect" count={counts.incorrect || 0} status="incorrect" />
                <StatusPill label="Missing" count={counts.missing || 0} status="missing" />
                <StatusPill label="Unexpected" count={counts.unexpected || 0} status="unexpected" />
                <StatusPill label="Empty" count={counts.empty || 0} status="empty" />
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="grid gap-6 xl:grid-cols-[1.35fr_0.95fr]">
          <Card className="border-slate-200/80 bg-white/90 shadow-sm">
            <CardHeader className="gap-4 border-b border-slate-100 md:flex-row md:items-end md:justify-between">
              <div>
                <CardTitle>Audit table</CardTitle>
                <CardDescription>
                  Ghi expected ngay trên từng path. Bảng sẽ tự sync về ô Expected JSON ở phía trên.
                </CardDescription>
              </div>
              <div className="flex w-full flex-col gap-3 md:w-auto md:min-w-[360px]">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={search}
                    onChange={(e) => startTransition(() => setSearch(e.target.value))}
                    placeholder="Tìm theo path hoặc value..."
                    className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm font-medium text-slate-700 outline-none transition focus:border-teal-400 focus:bg-white"
                  />
                </div>
                <Tabs value={statusFilter} onValueChange={(value) => setStatusFilter(value as StatusFilter)}>
                  <TabsList className="grid h-auto grid-cols-3 gap-1 bg-slate-100/90 p-1 md:grid-cols-6">
                    <TabsTrigger value="all" className="text-[11px] font-bold">All</TabsTrigger>
                    <TabsTrigger value="correct" className="text-[11px] font-bold">Correct</TabsTrigger>
                    <TabsTrigger value="incorrect" className="text-[11px] font-bold">Incorrect</TabsTrigger>
                    <TabsTrigger value="missing" className="text-[11px] font-bold">Missing</TabsTrigger>
                    <TabsTrigger value="unexpected" className="text-[11px] font-bold">Unexpected</TabsTrigger>
                    <TabsTrigger value="empty" className="text-[11px] font-bold">Empty</TabsTrigger>
                  </TabsList>
                  <TabsContent value={statusFilter} className="hidden" />
                </Tabs>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <ScrollArea className="h-[720px]">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-white">
                    <TableRow className="border-slate-100">
                      <TableHead className="w-[300px] px-4 text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Path</TableHead>
                      <TableHead className="px-4 text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Predicted</TableHead>
                      <TableHead className="px-4 text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Expected</TableHead>
                      <TableHead className="w-[120px] px-4 text-right text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">
                          Chưa có field nào để hiển thị. Hãy paste JSON rồi bấm `Phân tích fields`.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredRows.map((row) => (
                        <TableRow key={row.path} className="align-top">
                          <TableCell className="px-4 py-3">
                            <div className="space-y-2">
                              <div className="font-mono text-xs font-semibold leading-5 text-slate-800">{row.path}</div>
                              {row.match_reason && (
                                <div className="text-[11px] font-medium text-slate-500">
                                  {row.match_reason}{row.similarity !== undefined ? ` • ${row.similarity.toFixed(3)}` : ''}
                                </div>
                              )}
                              {(row.status === 'missing' || row.status === 'incorrect') && (
                                <div className="text-[11px] font-medium text-rose-600">Cần chỉnh để tăng recall.</div>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <div className="max-w-[420px] whitespace-pre-wrap break-words rounded-xl bg-slate-50 px-3 py-2 font-mono text-xs leading-5 text-slate-700">
                              {displayValue(row.predicted) || <span className="text-slate-400">empty</span>}
                            </div>
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <Textarea
                              value={rowExpectedMap[row.path] ?? ''}
                              onChange={(e) => handleExpectedRowChange(row.path, e.target.value)}
                              placeholder="Nhập GT hoặc null"
                              className="min-h-24 resize-y bg-amber-50/40 font-mono text-xs leading-5"
                            />
                          </TableCell>
                          <TableCell className="px-4 py-3 text-right">
                            <Badge variant="outline" className={`justify-center border ${statusTone(row.status)}`}>
                              {row.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </ScrollArea>
            </CardContent>
          </Card>

          <DocumentReferenceViewer selectedDocument={selectedDocument} />
        </div>
      </div>
    </div>
  );
}

function DocumentReferenceViewer({
  selectedDocument,
}: {
  selectedDocument?: (ExtractedDocument & Record<string, unknown>) | null;
}) {
  const source = resolveSelectedDocumentFileSource(selectedDocument);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [viewerError, setViewerError] = useState('');

  useEffect(() => {
    let isMounted = true;
    let blobUrlToRevoke: string | null = null;

    async function loadDocument() {
      if (!source?.url && !source?.mediaId) {
        setObjectUrl(null);
        setLoading(false);
        setViewerError('');
        return;
      }

      const initialUrl = normalizeDocumentUrl(buildDocumentPreviewUrl(source));
      if (!initialUrl) {
        setObjectUrl(null);
        setLoading(false);
        setViewerError('Không resolve được URL tài liệu.');
        return;
      }

      setLoading(true);
      setViewerError('');

      try {
        let targetUrl = initialUrl;
        const isCloudinary = targetUrl.includes('cloudinary.com');
        const isAbsoluteUrl = targetUrl.startsWith('http://') || targetUrl.startsWith('https://');
        const isLocalBackend =
          targetUrl.includes('localhost') ||
          targetUrl.includes('127.0.0.1') ||
          targetUrl.includes('/medias/') ||
          targetUrl.includes('/api/');

        if (!isCloudinary && isAbsoluteUrl && !isLocalBackend) {
          if (isMounted) {
            setObjectUrl(targetUrl);
            setLoading(false);
          }
          return;
        }

        if (!isAbsoluteUrl) {
          const cleanRelativePath = targetUrl.startsWith('/') ? targetUrl.slice(1) : targetUrl;
          const backendBaseUrl = process.env.NEXT_PUBLIC_API_URL
            ? process.env.NEXT_PUBLIC_API_URL.replace('/api', '')
            : 'http://localhost:5000';
          targetUrl = `${backendBaseUrl}/${cleanRelativePath}`;
        }

        targetUrl = normalizeDocumentUrl(targetUrl) || targetUrl;

        const token = localStorage.getItem('accessToken');
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;

        let response = await fetch(targetUrl, { headers });

        if (!response.ok && response.status === 404) {
          if (targetUrl.includes('/public/uploads/documents/')) {
            const fallbackUrl = targetUrl.replace('/public/uploads/documents/', '/public/uploads/images/');
            const fallbackResponse = await fetch(fallbackUrl, { headers });
            if (fallbackResponse.ok) {
              response = fallbackResponse;
              targetUrl = fallbackUrl;
            }
          } else if (targetUrl.includes('/public/uploads/images/')) {
            const fallbackUrl = targetUrl.replace('/public/uploads/images/', '/public/uploads/documents/');
            const fallbackResponse = await fetch(fallbackUrl, { headers });
            if (fallbackResponse.ok) {
              response = fallbackResponse;
              targetUrl = fallbackUrl;
            }
          }
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} ${response.statusText}`);
        }

        const blob = await response.blob();
        if (!isMounted) return;
        blobUrlToRevoke = URL.createObjectURL(blob);
        setObjectUrl(blobUrlToRevoke);
        setLoading(false);
      } catch (error) {
        if (!isMounted) return;
        const fallbackIsLocalApiUrl = Boolean(
          initialUrl.includes('localhost') ||
          initialUrl.includes('127.0.0.1') ||
          initialUrl.includes('/medias/') ||
          initialUrl.includes('/api/')
        );
        setObjectUrl(fallbackIsLocalApiUrl ? null : initialUrl);
        setViewerError(error instanceof Error ? error.message : 'Không thể nạp tài liệu.');
        setLoading(false);
      }
    }

    loadDocument();

    return () => {
      isMounted = false;
      if (blobUrlToRevoke) URL.revokeObjectURL(blobUrlToRevoke);
    };
  }, [source?.mediaId, source?.url]);

  const previewUrl = objectUrl;
  const kind = detectDocumentKind(source?.name, previewUrl || source?.url, source?.documentType);

  return (
    <Card className="overflow-hidden border-slate-200/80 bg-white/90 shadow-sm">
      <CardHeader className="gap-3 border-b border-slate-100">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Tài liệu tham chiếu</CardTitle>
            <CardDescription>Giữ PDF hoặc ảnh gốc ngay cạnh bảng audit để nhập expected nhanh hơn.</CardDescription>
          </div>
          {previewUrl && (
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <a href={previewUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-2 h-4 w-4" />
                Mở riêng
              </a>
            </Button>
          )}
        </div>
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-3 py-2 text-sm text-slate-600">
          <span className="font-semibold text-slate-800">Tài liệu đang chọn:</span>{' '}
          <span className="break-words">{source?.name || 'Chưa chọn tài liệu để đối chiếu'}</span>
        </div>
        {viewerError && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
            Preview đang dùng chế độ fallback. Nếu cần xem bản gốc đầy đủ hơn, hãy bấm `Mở riêng`.
          </div>
        )}
      </CardHeader>
      <CardContent className="p-0">
        <div className="h-[720px] bg-slate-100/70">
          {!selectedDocument ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center text-slate-500">
              <FileText className="h-8 w-8 text-slate-300" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-700">Chưa có tài liệu được chọn</p>
                <p className="text-xs leading-5">Chọn một tài liệu đã extract rồi quay lại màn F1 để xem PDF hoặc ảnh gốc.</p>
              </div>
            </div>
          ) : loading ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="h-7 w-7 animate-spin text-teal-600" />
              <p className="text-sm font-medium">Đang nạp tài liệu tham chiếu...</p>
            </div>
          ) : previewUrl ? (
            kind === 'image' ? (
              <div className="h-full overflow-auto p-3">
                <img
                  src={previewUrl}
                  alt={source?.name || 'Document preview'}
                  className="mx-auto h-auto max-w-full rounded-xl border border-slate-200 bg-white shadow-sm"
                />
              </div>
            ) : (
              <iframe src={previewUrl} className="h-full w-full border-0 bg-white" title="Document reference viewer" />
            )
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center text-slate-500">
              {kind === 'image' ? <FileImage className="h-8 w-8 text-slate-300" /> : <FileText className="h-8 w-8 text-slate-300" />}
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-700">Không thể hiển thị preview</p>
                <p className="text-xs leading-5">Nếu tài liệu có URL hợp lệ, bạn vẫn có thể mở riêng để kiểm tra expected.</p>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function MetricCard({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
  tone: 'slate' | 'emerald' | 'teal' | 'amber';
}) {
  const toneClass =
    tone === 'emerald'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : tone === 'teal'
        ? 'border-teal-200 bg-teal-50 text-teal-700'
        : tone === 'amber'
          ? 'border-amber-200 bg-amber-50 text-amber-700'
          : 'border-slate-200 bg-slate-50 text-slate-700';

  return (
    <Card className={`gap-3 border ${toneClass} shadow-none`}>
      <CardContent className="flex items-start justify-between pt-6">
        <div className="space-y-2">
          <p className="text-[11px] font-black uppercase tracking-[0.18em]">{label}</p>
          <p className="text-3xl font-semibold tracking-tight">{value}</p>
          <p className="text-xs leading-5 opacity-80">{hint}</p>
        </div>
        <div className="rounded-full bg-white/75 p-2.5">{icon}</div>
      </CardContent>
    </Card>
  );
}

function StatusPill({
  label,
  count,
  status,
}: {
  label: string;
  count: number;
  status: string;
}) {
  return (
    <div className={`rounded-2xl border px-3 py-3 ${statusTone(status)}`}>
      <div className="text-[11px] font-black uppercase tracking-[0.18em]">{label}</div>
      <div className="mt-2 text-2xl font-semibold">{count}</div>
    </div>
  );
}
