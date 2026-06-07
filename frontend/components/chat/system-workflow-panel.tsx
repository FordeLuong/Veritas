'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowRight,
  Bot,
  BrainCircuit,
  Database,
  FileJson,
  FolderKanban,
  HardDrive,
  Image as ImageIcon,
  Layers3,
  MapPinned,
  Radar,
  SearchCheck,
  ServerCog,
  Upload,
  Workflow,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

interface SystemWorkflowPanelProps {
  onClose?: () => void;
}

type WorkflowLane = 'frontend' | 'bff' | 'ai' | 'storage';

type WorkflowStep = {
  id: string;
  short: string;
  lane: WorkflowLane;
  laneLabel: string;
  title: string;
  icon: ReactNode;
  summary: string;
  trigger: string;
  process: string[];
  stores: string[];
  outputs: string[];
  whyItMatters: string;
};

const architectureLayers = [
  {
    title: 'Frontend',
    icon: <Upload className="h-4 w-4" />,
    body: 'Người dùng upload tài liệu, chọn cấu hình OCR/VLM và xem kết quả ngay trong giao diện thao tác.',
    chips: ['NotebookUnified', 'useDocumentExtract', 'apiClient.extract'],
  },
  {
    title: 'Express BFF',
    icon: <ServerCog className="h-4 w-4" />,
    body: 'Nhận upload, xác thực, tối ưu ảnh và điều phối request sang AI Service theo đúng luồng nghiệp vụ.',
    chips: ['authMiddleware', 'bffPredictionController', 'predictionService'],
  },
  {
    title: 'AI Service',
    icon: <BrainCircuit className="h-4 w-4" />,
    body: 'Preprocess ảnh, OCR, chia segment, refine bằng VLM, map sang JSON và kiểm chứng dữ liệu.',
    chips: ['DocumentOrchestrator', 'OCRManager', 'extract_fields'],
  },
  {
    title: 'Storage + Search',
    icon: <Database className="h-4 w-4" />,
    body: 'Lưu lịch sử, artifact và dữ liệu truy vấn để phục vụ kiểm chứng, RAG và audit sau này.',
    chips: ['MongoDB', 'Filesystem', 'Qdrant'],
  },
];

const workflowSteps: WorkflowStep[] = [
  {
    id: 'upload',
    short: 'B1',
    lane: 'frontend',
    laneLabel: 'Frontend',
    title: 'Upload tài liệu',
    icon: <Upload className="h-4 w-4" />,
    summary: 'Người dùng chọn ảnh hoặc PDF rồi bấm trích xuất.',
    trigger: 'Frontend gửi multipart form-data gồm file và các tham số OCR/VLM.',
    process: [
      'NotebookUnified gọi useDocumentExtract.',
      'apiClient.extract gửi file, engine, refine và preprocess options.',
      'BFF nhận request tại /api/bff/predict/image.',
    ],
    stores: ['File tạm của upload middleware', 'Chưa lưu business data ở bước này'],
    outputs: ['multipart/form-data', 'temporary upload file'],
    whyItMatters: 'Đây là điểm vào của toàn bộ pipeline, quyết định tài liệu nào được xử lý và dùng cấu hình nào.',
  },
  {
    id: 'bff',
    short: 'B2',
    lane: 'bff',
    laneLabel: 'Express BFF',
    title: 'BFF tiếp nhận',
    icon: <ServerCog className="h-4 w-4" />,
    summary: 'Backend trung gian xác thực, chuẩn hóa request và tối ưu ảnh trước khi gọi AI.',
    trigger: 'bffPredictionController.predictImage và predictionService.makeEphemeralPrediction.',
    process: [
      'Xác thực user và log request.',
      'Chuẩn hóa cấu hình OCR/VLM thực tế.',
      'Tối ưu ảnh rồi chuyển payload sang AI Service.',
    ],
    stores: ['Timing log backend', 'Temporary buffer / temp upload'],
    outputs: ['optimized buffer', 'AI service payload'],
    whyItMatters: 'BFF tách frontend khỏi AI Service và giữ luồng nghiệp vụ ổn định khi service phía dưới thay đổi.',
  },
  {
    id: 'ocr',
    short: 'B3',
    lane: 'ai',
    laneLabel: 'AI Service',
    title: 'Preprocess và OCR',
    icon: <ImageIcon className="h-4 w-4" />,
    summary: 'AI Service xử lý ảnh, chạy OCR và tạo full text kèm segments có vị trí.',
    trigger: 'DocumentOrchestrator.process_extraction và OCRManager.run_ocr.',
    process: [
      'Decode ảnh hoặc PDF thành input chuẩn.',
      'Áp denoise, threshold, blur hoặc invert nếu được bật.',
      'Sinh full_text, segments và các debug crops theo section.',
    ],
    stores: ['ai_service/debug_crops/*', 'processed image cache trong pipeline'],
    outputs: ['processed_img', 'segments', 'full_text'],
    whyItMatters: 'Segments giữ cả text và vị trí trên trang, là nền tảng để mapping đúng layout chứ không chỉ đọc chữ.',
  },
  {
    id: 'mapping',
    short: 'B4',
    lane: 'ai',
    laneLabel: 'AI Service',
    title: 'Mapping sang JSON',
    icon: <FileJson className="h-4 w-4" />,
    summary: 'OCR text và segment được map sang schema địa chính chuẩn của hệ thống.',
    trigger: 'extract_fields(...) và extract_cadastral_fields(...).',
    process: [
      'Tách section như HEADER, I, II, IV và bảng tọa độ.',
      'Kết hợp regex, segment context và text đã refine.',
      'Ghép thành extracted_data đúng schema business.',
    ],
    stores: ['debug_logs/ai_service_output.json', 'payload extracted_data trong response'],
    outputs: ['thong_tin_gcn', 'chu_so_huu', 'thua_dat', 'nha_o', 'lich_su_bien_dong'],
    whyItMatters: 'Đây là bước biến OCR kỹ thuật thành dữ liệu nghiệp vụ có thể tìm kiếm, đo chất lượng và trình bày.',
  },
  {
    id: 'postprocess',
    short: 'B5',
    lane: 'ai',
    laneLabel: 'AI Service',
    title: 'Hậu xử lý',
    icon: <SearchCheck className="h-4 w-4" />,
    summary: 'Chuẩn hóa, validate và bổ sung metadata để dữ liệu dùng được ngay trên UI.',
    trigger: 'address_service.normalize_address và validation_service.validate_document.',
    process: [
      'Chuẩn hóa địa chỉ và một số field text.',
      'Gắn cờ dữ liệu thiếu, lệch hoặc bất thường.',
      'Bổ sung cache image và vector tracking ids.',
    ],
    stores: ['ai_service/data/image_cache/*.png', 'validation flags trong payload'],
    outputs: ['validated result', 'vector_point_ids', 'cached image'],
    whyItMatters: 'Bước này làm dữ liệu bớt thô, giúp màn hình kiểm chứng và phân tích phía sau dễ dùng hơn nhiều.',
  },
  {
    id: 'storage',
    short: 'B6',
    lane: 'storage',
    laneLabel: 'Storage + Search',
    title: 'Lưu trữ và phản hồi',
    icon: <Database className="h-4 w-4" />,
    summary: 'Kết quả được lưu vào MongoDB, filesystem và Qdrant rồi trả về cho UI.',
    trigger: 'MediaModel, PredictionHistoryModel và vector_db_service.upsert_document.',
    process: [
      'Lưu file gốc và ảnh đã xử lý.',
      'Tạo Media và PredictionHistory để mở lại sau này.',
      'Upsert raw_text, segments và extracted_data vào Qdrant.',
    ],
    stores: ['MongoDB', 'public/uploads/images', 'public/processed/images', 'Qdrant', 'debug_logs/backend_output.json'],
    outputs: ['mediaId', 'predictionId', 'rawText', 'extractedData', 'processedMediaBase64'],
    whyItMatters: 'Mỗi lần OCR đều trở thành một phiên có thể truy vết, tìm lại, audit lại và tái sử dụng.',
  },
];

const storageRows = [
  {
    area: 'MongoDB / Media',
    what: 'File gốc sau upload',
    where: '`MediaModel.mediaPath`',
    why: 'Mở lại tài liệu gốc trong thư viện hoặc màn review.',
  },
  {
    area: 'MongoDB / PredictionHistory',
    what: 'document_type, extracted_data, mediaPath, processedMediaPath, vectorPointIds',
    where: '`PredictionHistoryModel`',
    why: 'Giữ lịch sử trích xuất để kiểm chứng và audit.',
  },
  {
    area: 'Filesystem / uploads',
    what: 'Ảnh gốc và ảnh đã xử lý',
    where: '`public/uploads/images`, `public/processed/images`',
    why: 'Phục vụ hiển thị lại và debug chất lượng ảnh.',
  },
  {
    area: 'Filesystem / debug',
    what: 'Crop section, OCR text trung gian, backend output',
    where: '`ai_service/debug_crops/*`, `debug_logs/*`',
    why: 'Soi vùng đọc sai và truy nguyên vì sao field map sai.',
  },
  {
    area: 'Filesystem / cache',
    what: 'Processed image dùng lại cho review/chat',
    where: '`ai_service/data/image_cache/*.png`',
    why: 'Tăng tốc luồng xem lại mà không phải OCR lại từ đầu.',
  },
  {
    area: 'Qdrant',
    what: 'raw_text, extracted_data, segments, document type',
    where: '1 main point + nhiều segment points',
    why: 'Phục vụ RAG search, history search và truy hồi dữ liệu.',
  },
];

const serviceRows = [
  ['NotebookUnified / LeftSidebar', 'Điểm vào UX, nơi người dùng chọn công cụ và xem kết quả.'],
  ['useDocumentExtract + apiClient', 'Đóng gói request OCR/extract từ frontend sang BFF.'],
  ['bffPredictionController.predictImage', 'Nhận upload, gọi prediction service và chuẩn hóa response về UI.'],
  ['predictionService.makeEphemeralPrediction', 'Tối ưu ảnh, gọi AI và lưu lịch sử cho lượt xử lý tức thời.'],
  ['DocumentOrchestrator.process_extraction', 'Điều phối preprocess, OCR, refine, mapping và hậu xử lý.'],
  ['OCRManager / HybridOCREngine', 'Sinh OCR segments và đọc lại các vùng khó.'],
  ['extract_fields / extract_cadastral_fields', 'Map raw OCR thành JSON schema địa chính.'],
  ['validation_service', 'Phát hiện field thiếu, diện tích lệch, thiếu tọa độ hoặc history bất thường.'],
  ['vector_db_service', 'Đưa dữ liệu sang Qdrant để phục vụ RAG và truy vấn.'],
  ['address_service', 'Chuẩn hóa địa chỉ chủ sở hữu và thửa đất.'],
];

const presentationNotes = [
  'Mở đầu bằng 4 tầng: Frontend, BFF, AI Service và Storage.',
  'Nhấn mạnh hệ thống lưu cả ảnh gốc, ảnh xử lý, OCR segments, JSON và file debug.',
  'Giải thích mapping JSON là bước biến OCR thành dữ liệu địa chính dùng được.',
  'Kết lại bằng khả năng truy vết lại từng field từ ảnh nào, vùng nào và đang lưu ở đâu.',
];

const workflowLaneMeta: Record<WorkflowLane, { badgeClass: string; dotClass: string; lineClass: string }> = {
  frontend: {
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-300',
    dotClass: 'bg-sky-600 text-white',
    lineClass: 'from-sky-200 via-sky-100 to-transparent',
  },
  bff: {
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900/70 dark:bg-indigo-950/50 dark:text-indigo-300',
    dotClass: 'bg-indigo-600 text-white',
    lineClass: 'from-indigo-200 via-indigo-100 to-transparent',
  },
  ai: {
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300',
    dotClass: 'bg-emerald-600 text-white',
    lineClass: 'from-emerald-200 via-emerald-100 to-transparent',
  },
  storage: {
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-300',
    dotClass: 'bg-amber-500 text-white',
    lineClass: 'from-amber-200 via-amber-100 to-transparent',
  },
};

export default function SystemWorkflowPanel(_: SystemWorkflowPanelProps) {
  const [activeStepId, setActiveStepId] = useState<string | null>(null);
  const activeStep = workflowSteps.find((step) => step.id === activeStepId) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-x-hidden bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.12),_transparent_28%),linear-gradient(180deg,_rgba(245,247,250,1)_0%,_rgba(255,255,255,1)_100%)] dark:bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.16),_transparent_25%),linear-gradient(180deg,_rgba(2,6,23,1)_0%,_rgba(15,23,42,1)_100%)]">
      <div className="border-b border-border/70 bg-white/80 backdrop-blur dark:bg-slate-950/70 px-4 py-4 md:px-6 md:py-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[11px] font-black uppercase tracking-[0.22em] text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-300">
              <Workflow className="h-3.5 w-3.5" />
              Workflow tương tác
            </div>
            <div>
              <h2 className="font-serif text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Cách hệ thống hoạt động
              </h2>
              <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-600 dark:text-slate-300">
                Bấm vào từng bước để hiện phần giải thích và hình minh họa đúng giai đoạn của pipeline.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {['Frontend', 'Express BFF', 'AI Service', 'MongoDB + Qdrant'].map((chip) => (
              <Badge key={chip} variant="outline" className="border-slate-300 bg-white px-3 py-1 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                {chip}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-6 px-4 py-4 md:px-6 md:py-6">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {architectureLayers.map((layer) => (
              <Card key={layer.title} className="min-w-0 border-slate-200/80 bg-white/90 shadow-sm dark:border-slate-800 dark:bg-slate-900/85">
                <CardHeader className="space-y-3 p-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {layer.icon}
                  </div>
                  <div className="space-y-2">
                    <CardTitle className="text-base">{layer.title}</CardTitle>
                    <CardDescription className="text-sm leading-6 text-slate-600 dark:text-slate-300">
                      {layer.body}
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2 px-4 pb-4 pt-0">
                  {layer.chips.map((chip) => (
                    <Badge key={chip} variant="outline" className="rounded-full border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {chip}
                    </Badge>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="min-w-0 border-slate-200/80 bg-white/95 shadow-sm dark:border-slate-800 dark:bg-slate-900/90">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl">
                <Layers3 className="h-5 w-5 text-sky-600" />
                Workflow tương tác để thuyết trình
              </CardTitle>
              <CardDescription>
                Sơ đồ bên trái được chia theo tầng hệ thống, giúp bạn nhìn ra luồng xử lý mà vẫn giữ giao diện gọn.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
              <WorkflowRoadmap
                activeStepId={activeStepId}
                onReset={() => setActiveStepId(null)}
                onSelect={setActiveStepId}
              />

              <div className="min-w-0">
                {activeStep ? <StepDetail step={activeStep} /> : <EmptyStepState />}
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card className="min-w-0 border-slate-200/80 bg-white/95 shadow-sm dark:border-slate-800 dark:bg-slate-900/90">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-xl">
                  <HardDrive className="h-5 w-5 text-sky-600" />
                  Dữ liệu được lưu ở đâu
                </CardTitle>
                <CardDescription>
                  Trả lời nhanh hệ thống lưu gì, lưu ở đâu và lưu để phục vụ việc gì.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {storageRows.map((row) => (
                  <div key={row.area} className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{row.area}</div>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <MetaBlock title="Lưu cái gì" body={row.what} />
                      <MetaBlock title="Vị trí" body={row.where} mono />
                    </div>
                    <div className="mt-3">
                      <MetaBlock title="Tác dụng" body={row.why} />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="min-w-0 border-slate-200/80 bg-white/95 shadow-sm dark:border-slate-800 dark:bg-slate-900/90">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-xl">
                  <FolderKanban className="h-5 w-5 text-sky-600" />
                  Các service tham gia
                </CardTitle>
                <CardDescription>
                  Tóm vai trò của từng lớp để bạn dùng khi thuyết trình hoặc onboarding.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {serviceRows.map(([service, role]) => (
                  <div key={service} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{service}</div>
                    <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">{role}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card className="min-w-0 border-slate-200/80 bg-white/95 shadow-sm dark:border-slate-800 dark:bg-slate-900/90">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-xl">
                  <Radar className="h-5 w-5 text-sky-600" />
                  Ảnh nào sinh ra trong pipeline
                </CardTitle>
                <CardDescription>
                  Đây là nhóm artifact hình ảnh quan trọng nhất khi demo hoặc debug.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {[
                  ['Ảnh gốc upload', 'Bản người dùng tải lên và được giữ lại để mở lại sau này.'],
                  ['Ảnh preprocess', 'Ảnh sau denoise, threshold, blur hoặc invert để tăng chất lượng OCR.'],
                  ['Processed image cache', 'Ảnh đã xử lý được dùng lại cho review và chat.'],
                  ['Debug crops theo section', 'Các crop như HEADER, SECTION_I, SECTION_II, SECTION_IV, COORD_TABLE để soi vùng đọc.'],
                  ['Processed output base64', 'Một số luồng trả ảnh đã xử lý ngược về frontend để xem nhanh.'],
                ].map(([title, body]) => (
                  <div key={title} className="rounded-2xl border border-slate-200 bg-[linear-gradient(135deg,_rgba(239,246,255,0.7),_rgba(255,255,255,1))] px-4 py-3 dark:border-slate-800 dark:bg-[linear-gradient(135deg,_rgba(15,23,42,0.96),_rgba(30,41,59,0.92))]">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <ImageIcon className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      {title}
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{body}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="min-w-0 border-slate-200/80 bg-white/95 shadow-sm dark:border-slate-800 dark:bg-slate-900/90">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-xl">
                  <MapPinned className="h-5 w-5 text-sky-600" />
                  Gợi ý trình bày 2-3 phút
                </CardTitle>
                <CardDescription>
                  Các ý ngắn gọn để bạn dùng khi thuyết trình nội bộ hoặc demo.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {presentationNotes.map((note, idx) => (
                  <div key={note} className="flex gap-3 rounded-2xl border border-slate-200 bg-[linear-gradient(135deg,_rgba(248,250,252,1),_rgba(255,255,255,1))] px-4 py-3 dark:border-slate-800 dark:bg-[linear-gradient(135deg,_rgba(15,23,42,0.96),_rgba(30,41,59,0.92))]">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white dark:bg-slate-100 dark:text-slate-900">
                      {idx + 1}
                    </div>
                    <p className="text-sm leading-6 text-slate-700 dark:text-slate-300">{note}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card className="border-sky-200 bg-[linear-gradient(135deg,_rgba(239,246,255,1),_rgba(255,255,255,1))] shadow-none dark:border-sky-900/70 dark:bg-[linear-gradient(135deg,_rgba(12,74,110,0.28),_rgba(15,23,42,0.96))]">
            <CardContent className="flex flex-col gap-4 py-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.18em] text-sky-700 dark:text-sky-300">
                  <Bot className="h-4 w-4" />
                  Thông điệp chốt
                </div>
                <p className="max-w-4xl text-sm leading-7 text-slate-700 dark:text-slate-200">
                  Hệ thống không chỉ đọc ảnh ra chữ. Nó tạo ra cả một chuỗi dữ liệu có thể truy vết gồm ảnh gốc, ảnh đã xử lý,
                  OCR segments, JSON nghiệp vụ, lịch sử xử lý, vector search và file debug để bạn vừa dùng được dữ liệu, vừa giải thích được vì sao field đúng hoặc sai.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {['Explainable OCR', 'Structured Mapping', 'Audit-ready Pipeline'].map((chip) => (
                  <Badge key={chip} variant="outline" className="border-sky-300 bg-white px-3 py-1 text-[11px] font-bold text-sky-700 dark:border-sky-900/70 dark:bg-slate-900 dark:text-sky-300">
                    {chip}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </ScrollArea>
    </div>
  );
}

function WorkflowRoadmap({
  activeStepId,
  onReset,
  onSelect,
}: {
  activeStepId: string | null;
  onReset: () => void;
  onSelect: (stepId: string) => void;
}) {
  return (
    <div className="min-w-0 rounded-[26px] border border-slate-200 bg-[linear-gradient(180deg,_rgba(248,250,252,1),_rgba(255,255,255,1))] p-3 md:p-4 dark:border-slate-800 dark:bg-[linear-gradient(180deg,_rgba(15,23,42,0.96),_rgba(2,6,23,0.96))]">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">Roadmap hệ thống</div>
          <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">Luồng xử lý theo từng tầng</div>
        </div>
        <Button variant="outline" size="sm" onClick={onReset}>
          Reset
        </Button>
      </div>

      <div className="mb-4 rounded-2xl border border-slate-200 bg-white/80 p-3 dark:border-slate-800 dark:bg-slate-950/70">
        <div className="grid gap-2 sm:grid-cols-4">
          {Object.entries(workflowLaneMeta).map(([lane, meta]) => (
            <div key={lane} className={cn('rounded-xl border px-3 py-2 text-center text-[11px] font-bold uppercase tracking-[0.16em]', meta.badgeClass)}>
              {lane === 'frontend' ? 'Frontend' : lane === 'bff' ? 'Express BFF' : lane === 'ai' ? 'AI Service' : 'Storage'}
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {workflowSteps.map((step, index) => {
          const active = step.id === activeStepId;
          const meta = workflowLaneMeta[step.lane];
          const nextStep = workflowSteps[index + 1];
          const laneChanged = nextStep ? nextStep.lane !== step.lane : false;

          return (
            <div key={step.id} className="relative pl-14">
              <div className="absolute left-4 top-0 flex h-full w-6 flex-col items-center">
                <div className={cn('z-10 flex h-8 w-8 items-center justify-center rounded-2xl text-[11px] font-black shadow-sm', active ? meta.dotClass : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200')}>
                  {step.short}
                </div>
                {index < workflowSteps.length - 1 && (
                  <div
                    className={cn(
                      'mt-2 w-px flex-1 bg-gradient-to-b',
                      laneChanged ? 'from-slate-300 via-slate-200 to-transparent dark:from-slate-700 dark:via-slate-800 dark:to-transparent' : meta.lineClass
                    )}
                  />
                )}
              </div>

              <button
                type="button"
                onClick={() => onSelect(step.id)}
                className={cn(
                  'group relative w-full overflow-hidden rounded-[22px] border px-4 py-4 text-left transition-all duration-200',
                  active
                    ? 'border-slate-300 bg-white shadow-[0_18px_50px_-30px_rgba(15,23,42,0.35)] dark:border-slate-700 dark:bg-slate-900 dark:shadow-[0_18px_50px_-30px_rgba(0,0,0,0.65)]'
                    : 'border-slate-200 bg-white/90 hover:border-slate-300 hover:bg-white dark:border-slate-800 dark:bg-slate-950/80 dark:hover:border-slate-700 dark:hover:bg-slate-900'
                )}
              >
                <div className="absolute inset-y-0 left-0 w-1 rounded-l-[22px] bg-gradient-to-b from-slate-200 to-slate-100 group-hover:from-slate-300 group-hover:to-slate-200 dark:from-slate-700 dark:to-slate-800 dark:group-hover:from-slate-600 dark:group-hover:to-slate-700" />
                <div className="flex items-start gap-3">
                  <div className={cn('mt-0.5 rounded-full p-1.5', active ? meta.badgeClass : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300')}>
                    {step.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={cn('rounded-full text-[10px] font-black uppercase tracking-[0.16em]', meta.badgeClass)}>
                        {step.laneLabel}
                      </Badge>
                      {laneChanged && (
                        <Badge variant="outline" className="rounded-full border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          Chuyển tầng
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="min-w-0 text-sm font-semibold text-slate-900 dark:text-slate-100 md:text-base">{step.title}</div>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{step.summary}</p>
                  </div>
                </div>
              </button>

              {index < workflowSteps.length - 1 && laneChanged && (
                <div className="ml-2 mt-2 flex items-center gap-2 pl-12 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400 dark:text-slate-500">
                  <ArrowRight className="h-3.5 w-3.5" />
                  {nextStep.laneLabel}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StepDetail({ step }: { step: WorkflowStep }) {
  const meta = workflowLaneMeta[step.lane];

  return (
    <Card className="min-w-0 border-sky-200 bg-[linear-gradient(135deg,_rgba(239,246,255,1),_rgba(255,255,255,1))] shadow-none dark:border-sky-900/70 dark:bg-[linear-gradient(135deg,_rgba(12,74,110,0.24),_rgba(15,23,42,0.96))]">
      <CardHeader className="space-y-3 p-4 md:p-6">
        <div className="flex items-center gap-3">
          <div className={cn('flex h-12 w-12 items-center justify-center rounded-2xl shadow-lg', meta.dotClass)}>
            {step.icon}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-[11px] font-black uppercase tracking-[0.2em] text-sky-700 dark:text-sky-300">{step.short}</div>
              <Badge variant="outline" className={cn('rounded-full text-[10px] font-black uppercase tracking-[0.16em]', meta.badgeClass)}>
                {step.laneLabel}
              </Badge>
            </div>
            <CardTitle className="text-xl md:text-2xl">{step.title}</CardTitle>
          </div>
        </div>
        <CardDescription className="text-sm leading-6 text-slate-700 dark:text-slate-300">{step.trigger}</CardDescription>
      </CardHeader>
      <CardContent className="grid min-w-0 gap-4 p-4 pt-0 md:p-6 md:pt-0 2xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        <StepIllustration step={step} />
        <div className="min-w-0 space-y-4">
          <div className="rounded-2xl bg-white/85 p-4 shadow-sm dark:bg-slate-900/80">
            <div className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Vì sao bước này quan trọng</div>
            <p className="mt-2 text-sm leading-6 text-slate-700 dark:text-slate-200">{step.whyItMatters}</p>
          </div>
          <div className="grid gap-4 xl:grid-cols-2 2xl:grid-cols-1">
            <InfoList title="Hệ thống làm gì" items={step.process} tone="slate" />
            <InfoList title="Sinh ra gì" items={step.outputs} tone="emerald" />
            <InfoList title="Lưu ở đâu" items={step.stores} tone="amber" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function EmptyStepState() {
  return (
    <Card className="border-dashed border-slate-300 bg-white/80 shadow-none dark:border-slate-700 dark:bg-slate-950/70">
      <CardContent className="flex min-h-[360px] flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <Workflow className="h-6 w-6" />
        </div>
        <div className="space-y-2">
          <div className="text-sm font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Chưa chọn bước</div>
          <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Bấm một bước ở roadmap bên trái</h3>
          <p className="mx-auto max-w-md text-sm leading-6 text-slate-600 dark:text-slate-300">
            Phần giải thích và hình minh họa đang được ẩn để sơ đồ nhìn gọn hơn. Khi chọn một bước, panel chi tiết mới hiện ra.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

function MetaBlock({ title, body, mono = false }: { title: string; body: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[11px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{title}</div>
      <p className={cn('mt-1 break-words text-sm leading-6 text-slate-700 dark:text-slate-300', mono && 'font-mono text-xs leading-5 text-slate-600 dark:text-slate-400')}>
        {body}
      </p>
    </div>
  );
}

function InfoList({
  title,
  items,
  tone,
}: {
  title: string;
  items: string[];
  tone: 'slate' | 'emerald' | 'amber';
}) {
  const toneClasses =
    tone === 'emerald'
      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200'
      : tone === 'amber'
        ? 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
        : 'border-slate-200 bg-white/80 text-slate-900 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-100';

  return (
    <div className={cn('min-w-0 rounded-2xl border p-4', toneClasses)}>
      <div className="text-[11px] font-black uppercase tracking-[0.18em]">{title}</div>
      <div className="mt-3 space-y-2">
        {items.map((item) => (
          <div key={item} className="break-words rounded-xl bg-white/70 px-3 py-2 text-sm leading-6 dark:bg-slate-950/55">
            {item}
          </div>
        ))}
      </div>
    </div>
  );
}

function StepIllustration({ step }: { step: WorkflowStep }) {
  return (
    <div className="min-w-0 rounded-[24px] border border-slate-200 bg-white/90 p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
      <div className="mb-3 flex items-center gap-2">
        <div className="rounded-full bg-sky-100 p-1.5 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">{step.icon}</div>
        <div className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Hình minh họa</div>
      </div>
      {step.id === 'upload' && <UploadIllustration />}
      {step.id === 'bff' && <BffIllustration />}
      {step.id === 'ocr' && <OcrIllustration />}
      {step.id === 'mapping' && <MappingIllustration />}
      {step.id === 'postprocess' && <PostProcessIllustration />}
      {step.id === 'storage' && <StorageIllustration />}
    </div>
  );
}

function UploadIllustration() {
  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-950/60">
        <Upload className="mx-auto h-8 w-8 text-sky-600 dark:text-sky-400" />
        <div className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">Người dùng thả file vào vùng upload</div>
        <div className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Ảnh, PDF và cấu hình OCR được gửi đi cùng lúc</div>
      </div>
      <MiniFlow labels={['User', 'Frontend', 'BFF']} />
    </div>
  );
}

function BffIllustration() {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <MiniBox title="Auth" value="user" />
        <MiniBox title="Upload" value="temp file" />
        <MiniBox title="Options" value="engine / refine" />
      </div>
      <div className="rounded-3xl bg-slate-900 px-4 py-5 text-white dark:bg-slate-950">
        <div className="text-xs font-black uppercase tracking-[0.18em] text-sky-300 dark:text-sky-400">Express BFF</div>
        <div className="mt-2 text-sm leading-6 text-slate-200 dark:text-slate-300">
          Nhận request, xác thực, tối ưu ảnh và chuyển tiếp sang AI Service bằng payload đã chuẩn hóa.
        </div>
      </div>
    </div>
  );
}

function OcrIllustration() {
  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-slate-200 bg-[linear-gradient(135deg,_rgba(248,250,252,1),_rgba(255,255,255,1))] p-4 dark:border-slate-800 dark:bg-[linear-gradient(135deg,_rgba(15,23,42,0.96),_rgba(30,41,59,0.92))]">
        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3, 4, 5, 6].map((cell) => (
            <div
              key={cell}
              className={cn(
                'h-14 rounded-2xl border',
                cell === 2 || cell === 4 || cell === 5
                  ? 'border-sky-200 bg-sky-100/80 dark:border-sky-900/70 dark:bg-sky-950/40'
                  : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900'
              )}
            />
          ))}
        </div>
        <div className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
          Mỗi ô tượng trưng cho một vùng text hoặc segment mà OCR và VLM có thể dựa vào để đọc lại.
        </div>
      </div>
      <MiniFlow labels={['Preprocess', 'OCR', 'Segments']} />
    </div>
  );
}

function MappingIllustration() {
  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="space-y-2 font-mono text-xs text-slate-700 dark:text-slate-300">
          <div className="rounded-xl bg-white px-3 py-2 dark:bg-slate-900">OCR text + segments</div>
          <div className="text-center text-slate-400 dark:text-slate-500">↓</div>
          <div className="rounded-xl bg-white px-3 py-2 dark:bg-slate-900">{'{ thong_tin_gcn, chu_so_huu, thua_dat, nha_o }'}</div>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <MiniBox title="Sections" value="HEADER / I / II / IV" />
        <MiniBox title="Schema" value="business JSON" />
      </div>
    </div>
  );
}

function PostProcessIllustration() {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <MiniBox title="Address" value="normalize" />
        <MiniBox title="Validation" value="flags" />
        <MiniBox title="Cache" value="image" />
        <MiniBox title="Vector IDs" value="tracking" />
      </div>
      <div className="rounded-3xl bg-emerald-50 px-4 py-4 text-sm leading-6 text-emerald-900 dark:bg-emerald-950/35 dark:text-emerald-200">
        Dữ liệu sau bước này đã sạch hơn để đưa vào màn kiểm chứng, truy vấn và đánh giá chất lượng.
      </div>
    </div>
  );
}

function StorageIllustration() {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <MiniBox title="Mongo" value="history" />
        <MiniBox title="Filesystem" value="images / debug" />
        <MiniBox title="Qdrant" value="text + segments" />
        <MiniBox title="Frontend" value="mediaId / predictionId" />
      </div>
      <MiniFlow labels={['AI result', 'Storage', 'UI review']} />
    </div>
  );
}

function MiniFlow({ labels }: { labels: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {labels.map((label, index) => (
        <div key={label} className="flex items-center gap-2">
          <div className="rounded-full border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            {label}
          </div>
          {index < labels.length - 1 && <ArrowRight className="h-4 w-4 text-slate-300 dark:text-slate-600" />}
        </div>
      ))}
    </div>
  );
}

function MiniBox({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">{title}</div>
      <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">{value}</div>
    </div>
  );
}
