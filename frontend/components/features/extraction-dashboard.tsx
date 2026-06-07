'use client';

import { useMemo, useState, useEffect } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  FileJson,
  History,
  Home,
  MapPin,
  User,
  RotateCw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '@/hooks/use-i18n';
import { apiClient } from '@/lib/api/client';

interface ExtractionDashboardProps {
  data: any;
}

type InfoItemProps = {
  label: string;
  value: any;
  highlight?: boolean;
  mono?: boolean;
  emptyLabel?: string;
};

export function ExtractionDashboard({ data }: ExtractionDashboardProps) {
  const { locale } = useI18n();
  const [activeTab, setActiveTab] = useState('overview');
  const [copied, setCopied] = useState(false);
  const [convertingAddress, setConvertingAddress] = useState(false);
  const [convertedAddress, setConvertedAddress] = useState<string | null>(null);
  const labels = locale === 'vi' ? viLabels : enLabels;

  const extracted = useMemo(() => resolveExtractedData(data), [data]);
  const docType = resolveDocType(data);
  const confidence = resolveConfidence(data, extracted);
  const owners = normalizeArray(extracted?.chu_so_huu);
  const landDetails = normalizeArray(extracted?.thua_dat?.chi_tiet_su_dung);
  const historyItems = normalizeArray(extracted?.lich_su_bien_dong);
  const coordRows = normalizeArray(extracted?.bang_toa_do_goc_ranh?.diem_chi_tiet);
  const coordWgs84Rows = normalizeArray(extracted?.bang_toa_do_goc_ranh?.diem_chi_tiet_wgs84);
  const coordCenter = extracted?.bang_toa_do_goc_ranh?.wgs84_center || extracted?.thua_dat?.wgs84_pos || null;
  const coordMapsUrl = extracted?.bang_toa_do_goc_ranh?.google_maps_url || coordCenter?.google_maps_url || (
    coordCenter?.lat && coordCenter?.lng ? `https://www.google.com/maps?q=${coordCenter.lat},${coordCenter.lng}` : null
  );
  const score = confidence > 1 ? confidence : confidence * 100;
  const scoreLabel = Number.isFinite(score) ? `${score.toFixed(0)}%` : labels.empty;
  const scoreGood = score >= 70;

  if (!data) return null;

  const parcelNo = pick(extracted, [
    ['thua_dat', 'thua_dat_so'],
    ['thua_dat_so'],
  ], labels.empty);
  const mapSheet = pick(extracted, [
    ['thua_dat', 'to_ban_do_so'],
    ['to_ban_do_so'],
  ], labels.empty);
  const parcelArea = firstNonEmpty([
    pick(extracted, [
    ['thua_dat', 'dien_tich_phap_ly'],
    ['thua_dat', 'dien_tich'],
    ], labels.empty),
    sumLandDetailArea(landDetails, labels.empty),
  ], labels.empty);
  const primaryOwner = owners[0] || extracted?.chu_so_huu || {};

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(extracted, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };

  const addr = normalizeParcelAddressDisplay(
    pick(extracted, [['thua_dat', 'dia_chi_goc'], ['thua_dat', 'dia_chi']], labels.empty),
    labels.empty,
  );
  const normalizedAddr = firstNonEmpty([
    pick(extracted, [['thua_dat', 'dia_chi_moi']], labels.empty),
    convertedAddress || labels.empty,
  ], labels.empty);

  useEffect(() => {
    const hasConverted = pick(extracted, [['thua_dat', 'dia_chi_moi']], labels.empty) !== labels.empty || !!convertedAddress;
    
    if (addr && addr !== labels.empty && !hasConverted && !convertingAddress) {
      let isMounted = true;
      const convert = async () => {
        try {
          setConvertingAddress(true);
          const res = await apiClient.convertAddress(addr, 'CADASTRAL');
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
  }, [addr, extracted, convertedAddress, convertingAddress, labels.empty]);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="border-b bg-card px-4 py-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="h-6 rounded-md px-2 text-[10px] font-bold uppercase">
                {formatDocType(docType, locale)}
              </Badge>
              <Badge
                className={cn(
                  'h-6 rounded-md px-2 text-[10px] font-bold',
                  scoreGood ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white',
                )}
              >
                {scoreGood ? <CheckCircle2 className="mr-1 size-3" /> : <AlertTriangle className="mr-1 size-3" />}
                {scoreLabel}
              </Badge>
            </div>
            <h3 className="truncate text-sm font-bold text-foreground">
              {data.name || data.fileName || data.filename || labels.defaultTitle}
            </h3>
          </div>
          <Button variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 px-2.5 text-xs" onClick={copyJson}>
            <Copy className="size-3.5" />
            {copied ? labels.copied : 'JSON'}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Metric label={labels.owner} value={formatValue(getField(primaryOwner, ['ho_ten', 'ho_va_ten', 'fullname'], labels.empty), labels.empty)} emptyLabel={labels.empty} />
          <Metric label={labels.parcel} value={parcelNo !== labels.empty || mapSheet !== labels.empty ? `${parcelNo} / ${mapSheet}` : labels.empty} emptyLabel={labels.empty} />
          <Metric label={labels.area} value={parcelArea} emptyLabel={labels.empty} />
          <Metric label={labels.changes} value={historyItems.length ? `${historyItems.length}` : '0'} emptyLabel={labels.empty} />
        </div>
      </header>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col">
        <div className="border-b bg-background px-3 py-2">
          <TabsList className="grid h-auto grid-cols-3 gap-1 bg-muted/50 p-1 lg:grid-cols-6">
            <TabButton value="overview" icon={ClipboardList} label={labels.overview} />
            <TabButton value="owners" icon={User} label={labels.owners} />
            <TabButton value="land" icon={Home} label={labels.land} />
            <TabButton value="history" icon={History} label={labels.history} />
            <TabButton value="geo" icon={MapPin} label={labels.geo} />
            <TabButton value="json" icon={FileJson} label="JSON" />
          </TabsList>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 custom-scrollbar">
          <TabsContent value="overview" className="m-0 space-y-4">
            <Section title={labels.certificate} icon={ClipboardList}>
              <InfoGrid>
                <InfoItem label={labels.serialNumber} value={pick(extracted, [['thong_tin_gcn', 'so_phat_hanh'], ['thong_tin_gcn', 'so_phat_hanh_gcn']], labels.empty)} mono emptyLabel={labels.empty} />
                <InfoItem label={labels.bookNumber} value={pick(extracted, [['thong_tin_gcn', 'so_vao_so_cap'], ['thong_tin_gcn', 'so_vao_so_cap_gcn']], labels.empty)} mono emptyLabel={labels.empty} />
                <InfoItem label={labels.issueDate} value={pick(extracted, [['thong_tin_gcn', 'ngay_ky_cap'], ['thong_tin_gcn', 'ngay_cap']], labels.empty)} emptyLabel={labels.empty} />
                <InfoItem label={labels.issuer} value={pick(extracted, [['thong_tin_gcn', 'co_quan_cap']], labels.empty)} emptyLabel={labels.empty} />
              </InfoGrid>
            </Section>

            <Section title={labels.keyFacts} icon={Home}>
              <InfoGrid>
                <InfoItem label={labels.owner} value={getField(primaryOwner, ['ho_ten', 'ho_va_ten', 'fullname'], labels.empty)} highlight emptyLabel={labels.empty} />
                <InfoItem label={labels.idNumber} value={getField(primaryOwner, ['cmnd_so', 'so_cmnd', 'cccd_so', 'id_number'], labels.empty)} mono emptyLabel={labels.empty} />
                <InfoItem label={labels.parcelMap} value={parcelNo !== labels.empty || mapSheet !== labels.empty ? `${parcelNo} / ${mapSheet}` : labels.empty} highlight emptyLabel={labels.empty} />
                <InfoItem label={labels.legalArea} value={parcelArea} highlight emptyLabel={labels.empty} />
              </InfoGrid>
            </Section>

            <Section title={labels.address} icon={MapPin}>
              <div className="space-y-3">
                <InfoItem label={labels.originalParcelAddress} value={normalizeParcelAddressDisplay(pick(extracted, [['thua_dat', 'dia_chi_goc'], ['thua_dat', 'dia_chi']], labels.empty), labels.empty)} emptyLabel={labels.empty} />
                {normalizedAddr !== labels.empty ? (
                  <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
                    <InfoItem label={labels.normalizedParcelAddress} value={normalizedAddr} highlight emptyLabel={labels.empty} />
                  </div>
                ) : convertingAddress ? (
                  <div className="rounded-lg border border-border/50 bg-muted/10 p-3 animate-pulse">
                    <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{labels.normalizedParcelAddress}</div>
                    <div className="h-4 bg-muted/60 rounded w-2/3 mt-2"></div>
                  </div>
                ) : null}
              </div>
            </Section>
          </TabsContent>

          <TabsContent value="owners" className="m-0 space-y-3">
            {owners.length > 0 ? (
              owners.map((owner, index) => (
                <Section key={index} title={`${labels.owner} ${index + 1}`} icon={User}>
                  <InfoGrid>
                    <InfoItem label={labels.fullName} value={getField(owner, ['ho_ten', 'ho_va_ten', 'fullname'], labels.empty)} highlight emptyLabel={labels.empty} />
                    <InfoItem label={labels.birthYear} value={getField(owner, ['nam_sinh', 'ngay_sinh', 'dob'], labels.empty)} emptyLabel={labels.empty} />
                    <InfoItem label={labels.idNumber} value={getField(owner, ['cmnd_so', 'so_cmnd', 'cccd_so', 'id_number'], labels.empty)} mono emptyLabel={labels.empty} />
                    <InfoItem label={labels.originalAddress} value={getField(owner, ['dia_chi_goc', 'dia_chi_thuong_tru', 'dia_chi'], labels.empty)} emptyLabel={labels.empty} />
                    {formatValue(owner?.dia_chi_moi, labels.empty) !== labels.empty && (
                      <div className="md:col-span-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
                        <InfoItem label={labels.normalizedAddress} value={owner.dia_chi_moi} highlight emptyLabel={labels.empty} />
                      </div>
                    )}
                  </InfoGrid>
                </Section>
              ))
            ) : (
              <EmptyState message={labels.noOwnerData} />
            )}
          </TabsContent>

          <TabsContent value="land" className="m-0 space-y-4">
            <Section title={labels.parcelInfo} icon={Home}>
              <InfoGrid>
                <InfoItem label={labels.parcelNumber} value={parcelNo} highlight mono emptyLabel={labels.empty} />
                <InfoItem label={labels.mapSheet} value={mapSheet} highlight mono emptyLabel={labels.empty} />
                <InfoItem label={labels.legalArea} value={parcelArea} highlight emptyLabel={labels.empty} />
                <InfoItem label={labels.usageForm} value={normalizeUsageFormDisplay(pick(extracted, [['thua_dat', 'hinh_thuc_su_dung']], labels.empty), labels.empty)} emptyLabel={labels.empty} />
                <InfoItem label={labels.origin} value={pick(extracted, [['thua_dat', 'nguon_goc'], ['thua_dat', 'nguon_goc_su_dung']], labels.empty)} emptyLabel={labels.empty} />
              </InfoGrid>
            </Section>

            <Section title={labels.landUseDetails} icon={ClipboardList}>
              {landDetails.length > 0 ? (
                <div className="overflow-hidden rounded-lg border">
                  <Table>
                    <TableHeader className="bg-muted/50">
                      <TableRow>
                        <TableHead className="px-3 py-2 text-[10px] font-bold uppercase">{labels.purpose}</TableHead>
                        <TableHead className="w-24 px-3 py-2 text-right text-[10px] font-bold uppercase">{labels.area}</TableHead>
                        <TableHead className="px-3 py-2 text-[10px] font-bold uppercase">{labels.term}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {landDetails.map((item, index) => (
                        <TableRow key={index}>
                          <TableCell className="px-3 py-2 text-xs font-semibold">{normalizeLandPurposeDisplay(item?.muc_dich, labels.empty)}</TableCell>
                          <TableCell className="px-3 py-2 text-right text-xs font-bold text-primary">{formatValue(item?.dien_tich, labels.empty)}</TableCell>
                          <TableCell className="px-3 py-2 text-xs text-muted-foreground">{formatValue(item?.thoi_han, labels.empty)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <EmptyState message={labels.noLandUseDetails} />
              )}
            </Section>

            <Section title={labels.buildingAssets} icon={Home}>
              <InfoGrid>
                <InfoItem label={labels.buildingType} value={pick(extracted, [['nha_o', 'loai_nha']], labels.empty)} emptyLabel={labels.empty} />
                <InfoItem label={labels.grade} value={pick(extracted, [['nha_o', 'cap_hang']], labels.empty)} emptyLabel={labels.empty} />
                <InfoItem label={labels.constructionArea} value={firstNonEmpty([pick(extracted, [['nha_o', 'dien_tich_xay_dung_moi']], labels.empty), pick(extracted, [['nha_o', 'dien_tich_xay_dung_cu']], labels.empty)], labels.empty)} emptyLabel={labels.empty} />
                <InfoItem label={labels.floorArea} value={firstNonEmpty([pick(extracted, [['nha_o', 'dien_tich_san_moi']], labels.empty), pick(extracted, [['nha_o', 'dien_tich_san_cu']], labels.empty)], labels.empty)} emptyLabel={labels.empty} />
              </InfoGrid>
            </Section>
          </TabsContent>

          <TabsContent value="history" className="m-0">
            {historyItems.length > 0 ? (
              <div className="space-y-3">
                {historyItems.map((item, index) => (
                  <div key={index} className="rounded-lg border bg-card p-4">
                    <div className="mb-2 flex items-center gap-2">
                      <Badge variant="outline" className="rounded-md font-mono text-[10px]">
                        {formatValue(item?.ngay_ky || item?.date || `${labels.event} ${index + 1}`, labels.empty)}
                      </Badge>
                    </div>
                    <p className="whitespace-pre-line text-xs font-medium leading-6 text-foreground/90">
                      {formatValue(item?.noi_dung || item?.content, labels.empty)}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState message={labels.noHistory} />
            )}
          </TabsContent>

          <TabsContent value="geo" className="m-0 space-y-4">
            <Section
              title={labels.boundaryCoordinates}
              icon={MapPin}
              action={
                coordMapsUrl ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1.5 text-xs"
                    onClick={() => window.open(coordMapsUrl, '_blank')}
                  >
                    Google Maps
                    <ExternalLink className="size-3.5" />
                  </Button>
                ) : null
              }
            >
              {coordRows.length > 0 ? (
                <div className="overflow-hidden rounded-lg border">
                  <Table>
                    <TableHeader className="bg-muted/50">
                      <TableRow>
                        <TableHead className="w-14 px-2 py-2 text-[10px] font-bold uppercase">{labels.point}</TableHead>
                        <TableHead className="px-2 py-2 text-center text-[10px] font-bold uppercase">X</TableHead>
                        <TableHead className="px-2 py-2 text-center text-[10px] font-bold uppercase">Y</TableHead>
                        <TableHead className="w-20 px-2 py-2 text-right text-[10px] font-bold uppercase">{labels.edge}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {coordRows.map((point, index) => (
                        <TableRow key={index}>
                          <TableCell className="px-2 py-2 text-xs font-bold">{formatValue(point?.diem || point?.p, labels.empty)}</TableCell>
                          <TableCell className="px-2 py-2 text-center font-mono text-xs">{formatValue(point?.x, labels.empty)}</TableCell>
                          <TableCell className="px-2 py-2 text-center font-mono text-xs">{formatValue(point?.y, labels.empty)}</TableCell>
                          <TableCell className="px-2 py-2 text-right font-mono text-xs text-primary">{formatValue(point?.canh || point?.l, labels.empty)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <EmptyState message={labels.noCoordinates} />
              )}
            </Section>

            {coordWgs84Rows.length > 0 && (
              <Section title={labels.wgs84Coordinates} icon={MapPin}>
                <div className="overflow-hidden rounded-lg border">
                  <Table>
                    <TableHeader className="bg-muted/50">
                      <TableRow>
                        <TableHead className="w-14 px-2 py-2 text-[10px] font-bold uppercase">{labels.point}</TableHead>
                        <TableHead className="px-2 py-2 text-center text-[10px] font-bold uppercase">LAT</TableHead>
                        <TableHead className="px-2 py-2 text-center text-[10px] font-bold uppercase">LNG</TableHead>
                        <TableHead className="w-24 px-2 py-2 text-right text-[10px] font-bold uppercase">Maps</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {coordWgs84Rows.map((point, index) => {
                        const mapsUrl = point?.google_maps_url || (point?.lat && point?.lng ? `https://www.google.com/maps?q=${point.lat},${point.lng}` : null);
                        return (
                          <TableRow key={index}>
                            <TableCell className="px-2 py-2 text-xs font-bold">{formatValue(point?.diem || point?.p, labels.empty)}</TableCell>
                            <TableCell className="px-2 py-2 text-center font-mono text-xs">{formatValue(point?.lat, labels.empty)}</TableCell>
                            <TableCell className="px-2 py-2 text-center font-mono text-xs">{formatValue(point?.lng, labels.empty)}</TableCell>
                            <TableCell className="px-2 py-2 text-right">
                              {mapsUrl && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 px-2 text-[10px] font-bold text-primary"
                                  onClick={() => window.open(mapsUrl, '_blank')}
                                >
                                  Mở <ExternalLink className="ml-1 size-3" />
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </Section>
            )}

            {coordCenter && (
              <Section title={labels.mapPosition} icon={MapPin}>
                <div className="flex items-start justify-between gap-3">
                  <InfoItem
                    label="WGS84"
                    value={`${coordCenter.lat}, ${coordCenter.lng}`}
                    mono
                    highlight
                  />
                  {coordMapsUrl && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 shrink-0 gap-1.5 text-xs"
                      onClick={() => window.open(coordMapsUrl, '_blank')}
                    >
                      Google Maps
                      <ExternalLink className="size-3.5" />
                    </Button>
                  )}
                </div>
                <div className="mt-3 h-44 overflow-hidden rounded-lg border bg-muted/20">
                  <iframe
                    width="100%"
                    height="100%"
                    title={labels.parcelMapFrame}
                    src={`https://www.openstreetmap.org/export/embed.html?bbox=${Number(coordCenter.lng) - 0.005}%2C${Number(coordCenter.lat) - 0.002}%2C${Number(coordCenter.lng) + 0.005}%2C${Number(coordCenter.lat) + 0.002}&layer=mapnik&marker=${coordCenter.lat}%2C${coordCenter.lng}`}
                  />
                </div>
              </Section>
            )}
          </TabsContent>

          <TabsContent value="json" className="m-0">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold text-muted-foreground">{labels.rawPayload}</p>
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={copyJson}>
                <Copy className="size-3.5" />
                {copied ? labels.copied : labels.copy}
              </Button>
            </div>
            <pre className="max-h-[560px] overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-[10px] leading-5 whitespace-pre-wrap">
              {JSON.stringify(extracted, null, 2)}
            </pre>
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

function resolveExtractedData(data: any) {
  return (
    data?.extractedData ||
    data?.extracted_data ||
    data?.metadata?.extractedData ||
    data?.metadata?.extracted_data ||
    (data?.metadata && (data.metadata.thong_tin_gcn || data.metadata.extracted_data) ? data.metadata : null) ||
    data?.metadata ||
    data?.data?.extractedData ||
    data?.data?.extracted_data ||
    data?.data ||
    {}
  );
}

function resolveDocType(data: any) {
  return (
    data?.documentType ||
    data?.document_type ||
    data?.type ||
    data?.data?.type ||
    data?.data?.document_type ||
    data?.metadata?.document_type ||
    'cadastral'
  );
}

function resolveConfidence(data: any, extracted: any) {
  return Number(
    data?.confidence ||
      data?.overall_confidence ||
      data?.metadata?.confidence ||
      data?.metadata?.overall_confidence ||
      data?.data?.confidence ||
      data?.data?.overall_confidence ||
      extracted?.confidence ||
      extracted?.overall_confidence ||
      0,
  );
}

function normalizeArray(value: any) {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (value && typeof value === 'object') return [value];
  return [];
}

function getField(obj: any, keys: string[], fallback = 'N/A') {
  if (!obj || typeof obj !== 'object') return fallback;
  for (const key of keys) {
    const value = obj[key];
    if (value !== undefined && value !== null && value !== '') return unwrap(value);
  }
  return fallback;
}

function pick(obj: any, paths: string[][], fallback = 'N/A') {
  for (const path of paths) {
    let current = obj;
    for (const key of path) {
      current = current && typeof current === 'object' ? current[key] : undefined;
    }
    const value = unwrap(current);
    if (formatValue(value, fallback) !== fallback) return formatValue(value, fallback);
  }
  return fallback;
}

function unwrap(value: any) {
  if (value && typeof value === 'object' && 'value' in value) return value.value;
  return value;
}

function formatValue(value: any, fallback = 'N/A') {
  const unwrapped = unwrap(value);
  if (unwrapped === undefined || unwrapped === null || unwrapped === '') return fallback;
  if (typeof unwrapped === 'string') return unwrapped.trim() || fallback;
  if (typeof unwrapped === 'number' || typeof unwrapped === 'boolean') return String(unwrapped);
  return JSON.stringify(unwrapped);
}

function normalizeParcelAddressDisplay(value: any, fallback = 'N/A') {
  const raw = formatValue(value, fallback);
  if (raw === fallback) return fallback;
  return raw
    .replace(/;/g, ',')
    .replace(/\s*-\s*/g, ', ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/,\s*,+/g, ', ')
    .trim();
}

function normalizeUsageFormDisplay(value: any, fallback = 'N/A') {
  const raw = formatValue(value, fallback);
  if (raw === fallback) return fallback;
  const folded = raw.toLowerCase();
  if (folded.includes('riêng') && folded.includes('chung')) return 'Sử dụng riêng và sử dụng chung';
  if (folded.includes('riêng')) return 'Sử dụng riêng';
  if (folded.includes('chung')) return 'Sử dụng chung';
  return raw;
}

function normalizeLandPurposeDisplay(value: any, fallback = 'N/A') {
  const raw = formatValue(value, fallback);
  if (raw === fallback) return fallback;
  return raw
    .replace(/^[;,:.?]+\s*/, '')
    .replace(/\b(lâu dài|\d+\s*năm)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim() || fallback;
}

function sumLandDetailArea(details: any[], fallback = 'N/A') {
  if (!Array.isArray(details) || details.length === 0) return fallback;
  let total = 0;
  let found = false;

  for (const detail of details) {
    const raw = formatValue(detail?.dien_tich, '');
    if (!raw) continue;
    const normalized = raw.replace(/m2|m²/gi, '').replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '');
    const parsed = Number(normalized);
    if (Number.isFinite(parsed)) {
      total += parsed;
      found = true;
    }
  }

  if (!found) return fallback;
  if (Math.abs(total - Math.round(total)) < 1e-6) return `${Math.round(total)} m2`;

  return `${total.toFixed(1).replace('.', ',')} m2`;
}

function firstNonEmpty(values: string[], fallback = 'N/A') {
  return values.find((value) => value && value !== fallback) || fallback;
}

function formatDocType(docType: any, locale: string) {
  const raw = String(docType || '').toLowerCase();
  if (raw.includes('cadastral')) {
    return locale === 'vi' ? 'Sổ đỏ' : 'Land certificate';
  }
  return String(docType || '').toUpperCase();
}

function TabButton({ value, icon: Icon, label }: { value: string; icon: any; label: string }) {
  return (
    <TabsTrigger value={value} className="h-8 gap-1.5 rounded-md px-2 text-[11px] font-bold">
      <Icon className="size-3.5" />
      <span>{label}</span>
    </TabsTrigger>
  );
}

function Metric({ label, value, emptyLabel = 'N/A' }: { label: string; value: any; emptyLabel?: string }) {
  return (
    <div className="min-w-0 rounded-lg border bg-background px-3 py-2">
      <div className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="truncate text-xs font-bold text-foreground">{formatValue(value, emptyLabel)}</div>
    </div>
  );
}

function Section({ title, icon: Icon, children, action }: { title: string; icon: any; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Icon className="size-4 text-primary" />
          <h4 className="text-xs font-extrabold uppercase tracking-wide text-foreground">{title}</h4>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function InfoGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{children}</div>;
}

function InfoItem({ label, value, highlight = false, mono = false, emptyLabel = 'N/A' }: InfoItemProps) {
  return (
    <div className="min-w-0">
      <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div
        className={cn(
          'break-words text-xs leading-5',
          highlight ? 'font-bold text-foreground' : 'font-medium text-foreground/85',
          mono && 'font-mono',
        )}
      >
        {formatValue(value, emptyLabel)}
      </div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-8 text-center text-xs font-medium text-muted-foreground">
      {message}
    </div>
  );
}

const enLabels = {
  empty: 'N/A',
  defaultTitle: 'Extraction result',
  copied: 'Copied',
  copy: 'Copy',
  overview: 'Overview',
  owners: 'Owners',
  land: 'Land',
  history: 'History',
  geo: 'Geo',
  owner: 'Owner',
  parcel: 'Parcel',
  area: 'Area',
  changes: 'Changes',
  certificate: 'Certificate',
  serialNumber: 'Serial number',
  bookNumber: 'Book number',
  issueDate: 'Issue date',
  issuer: 'Issuer',
  keyFacts: 'Key facts',
  idNumber: 'ID number',
  parcelMap: 'Parcel / map',
  legalArea: 'Legal area',
  address: 'Address',
  originalParcelAddress: 'Original parcel address',
  normalizedParcelAddress: 'Normalized parcel address',
  fullName: 'Full name',
  birthYear: 'Birth year',
  originalAddress: 'Original address',
  normalizedAddress: 'Normalized address',
  noOwnerData: 'No owner data extracted.',
  parcelInfo: 'Parcel',
  parcelNumber: 'Parcel number',
  mapSheet: 'Map sheet',
  usageForm: 'Usage form',
  origin: 'Land-use origin',
  landUseDetails: 'Land-use details',
  purpose: 'Purpose',
  term: 'Term',
  noLandUseDetails: 'No detailed land-use rows extracted.',
  buildingAssets: 'Houses and other attached assets',
  buildingType: 'House type',
  grade: 'Grade',
  constructionArea: 'Construction area',
  floorArea: 'Floor area',
  event: 'Event',
  noHistory: 'No change history extracted.',
  boundaryCoordinates: 'Boundary coordinates',
  wgs84Coordinates: 'WGS84 coordinates',
  point: 'Point',
  edge: 'Edge',
  noCoordinates: 'No boundary coordinate table extracted.',
  mapPosition: 'Map position',
  parcelMapFrame: 'Parcel map',
  rawPayload: 'Raw extracted payload',
};

const viLabels: typeof enLabels = {
  empty: 'Không có',
  defaultTitle: 'Kết quả trích xuất',
  copied: 'Đã sao chép',
  copy: 'Sao chép',
  overview: 'Tổng quan',
  owners: 'Chủ sử dụng',
  land: 'Thửa đất',
  history: 'Biến động',
  geo: 'Tọa độ',
  owner: 'Chủ sử dụng',
  parcel: 'Thửa đất',
  area: 'Diện tích',
  changes: 'Biến động',
  certificate: 'Giấy chứng nhận',
  serialNumber: 'Số phát hành',
  bookNumber: 'Số vào sổ cấp GCN',
  issueDate: 'Ngày ký cấp',
  issuer: 'Cơ quan cấp',
  keyFacts: 'Thông tin chính',
  idNumber: 'Số CMND/CCCD',
  parcelMap: 'Số thửa / tờ bản đồ',
  legalArea: 'Diện tích pháp lý',
  address: 'Địa chỉ',
  originalParcelAddress: 'Địa chỉ thửa đất',
  normalizedParcelAddress: 'Địa chỉ thửa đất chuẩn hóa',
  fullName: 'Họ và tên',
  birthYear: 'Năm sinh',
  originalAddress: 'Địa chỉ thường trú',
  normalizedAddress: 'Địa chỉ chuẩn hóa',
  noOwnerData: 'Chưa trích xuất được thông tin chủ sử dụng.',
  parcelInfo: 'Thông tin thửa đất',
  parcelNumber: 'Số thửa',
  mapSheet: 'Tờ bản đồ số',
  usageForm: 'Hình thức sử dụng',
  origin: 'Nguồn gốc sử dụng',
  landUseDetails: 'Chi tiết mục đích sử dụng',
  purpose: 'Mục đích sử dụng',
  term: 'Thời hạn sử dụng',
  noLandUseDetails: 'Chưa trích xuất được chi tiết mục đích sử dụng.',
  buildingAssets: 'Nhà ở và tài sản khác gắn liền với đất',
  buildingType: 'Loại nhà ở',
  grade: 'Cấp hạng',
  constructionArea: 'Diện tích xây dựng',
  floorArea: 'Diện tích sàn',
  event: 'Biến động',
  noHistory: 'Chưa trích xuất được lịch sử biến động.',
  boundaryCoordinates: 'Bảng tọa độ góc ranh',
  wgs84Coordinates: 'Bảng tọa độ WGS84',
  point: 'Điểm',
  edge: 'Cạnh',
  noCoordinates: 'Chưa trích xuất được bảng tọa độ góc ranh.',
  mapPosition: 'Vị trí bản đồ',
  parcelMapFrame: 'Bản đồ thửa đất',
  rawPayload: 'Dữ liệu trích xuất gốc',
};
