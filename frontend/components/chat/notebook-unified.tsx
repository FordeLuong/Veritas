'use client';

import { useState, useRef, useEffect } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { useDocumentExtract } from '@/hooks/use-document-extract';
import { useDocumentChat } from '@/hooks/use-document-chat';
import { useDocumentValidate } from '@/hooks/use-document-validate';
import { useDocumentCompare } from '@/hooks/use-document-compare';
import { useDocuments } from '@/hooks/use-documents';
import { useMessages } from '@/hooks/use-messages';
import { useSystemMetrics } from '@/hooks/use-system-metrics';
import { useSystemSettings } from '@/hooks/use-system-settings';
import NotebookNav from './notebook-nav';
import LeftSidebar from './left-sidebar';
import RightSidebar from './right-sidebar';
import MediaSelector from './media-selector';
import { 
  Bell, 
  Search as SearchIcon, 
  User as UserIcon, 
  LogOut,
  Send, 
  Upload, 
  Settings2, 
  Sparkles, 
  Database,
  Moon, 
  Sun, 
  Leaf,
  Menu,
  X as CloseIcon,
  Trash2,
  Plus
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { apiClient, AppMode } from '@/lib/api/client';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { cn } from '@/lib/utils';
import AilogyDigitize from './ailogy-digitize';
import AilogyChat from './ailogy-chat';
import AilogySearch from './ailogy-search';
import AilogyDocumentDetail from './ailogy-document-detail';
import ValidateDashboard from './validate-dashboard';
import OcrSettingsPanel from './ocr-settings-panel';
import VlmSettingsPanel from './vlm-settings-panel';
import HistoryPanel from './history-panel';
import SystemWorkflowPanel from './system-workflow-panel';
import FieldAuditPage from '@/app/field-audit/page';
import RecordsQueryPage from '@/app/records-query/page';
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger 
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAuth } from '@/lib/auth/context';
import { useTheme } from '@/hooks/use-theme';

import { toast } from 'sonner';
import { UserProfileModal } from '@/components/features/user-profile-modal';

type ToolType = string | null;

export default function NotebookUnified() {
  const { t } = useI18n();
  const { extract } = useDocumentExtract();
  const { chat, fetchHistory } = useDocumentChat();
  const { validate } = useDocumentValidate();
  const { compare } = useDocumentCompare();
  const { documents, selectedDocument, addDocument, selectDocument, removeDocument, updateDocument } = useDocuments();
  const {
    messages: docMessages,
    addUserMessage: addDocUserMessage,
    addAssistantMessage: addDocAssistantMessage,
    clear: clearDocMessages,
  } = useMessages();
  const {
    messages: ragMessages,
    addUserMessage: addRagUserMessage,
    addAssistantMessage: addRagAssistantMessage,
    clear: clearRagMessages,
  } = useMessages();
  const { metrics } = useSystemMetrics();
  const { settings } = useSystemSettings();
  const { user, isLoggedIn, logout, openModal, setAppMode } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [activeTool, setActiveTool] = useState<ToolType>(() => {
    if (typeof window !== 'undefined') {
      const savedMode = localStorage.getItem('appMode');
      const defaultMode = process.env.NEXT_PUBLIC_APP_MODE || 'veritas';
      const isAilogy = savedMode === 'ailogy' || (!savedMode && defaultMode === 'ailogy');
      return isAilogy ? 'digitize' : 'extract-ocr';
    }
    return 'extract-ocr';
  });
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [toolResults, setToolResults] = useState<Record<string, any>>({});
  
  // OCR & VLM Settings
  const [selectedEngine, setSelectedEngine] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('ocr_config_engine') || 'hybrid';
    }
    return 'hybrid';
  });
  const [refineEnabled, setRefineEnabled] = useState(false);

  // Advanced Preprocessing Settings
  const [useBlur, setUseBlur] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('ocr_config_use_blur') === 'true';
    }
    return false;
  });
  const [blurKernel, setBlurKernel] = useState(() => {
    if (typeof window !== 'undefined') {
      const val = localStorage.getItem('ocr_config_blur_kernel');
      return val ? Number(val) : 3;
    }
    return 3;
  });
  const [useAdaptive, setUseAdaptive] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('ocr_config_use_adaptive') === 'true';
    }
    return false;
  });
  const [adaptiveBlockSize, setAdaptiveBlockSize] = useState(() => {
    if (typeof window !== 'undefined') {
      const val = localStorage.getItem('ocr_config_adaptive_block_size');
      return val ? Number(val) : 11;
    }
    return 11;
  });
  const [adaptiveC, setAdaptiveC] = useState(() => {
    if (typeof window !== 'undefined') {
      const val = localStorage.getItem('ocr_config_adaptive_c');
      return val ? Number(val) : 2;
    }
    return 2;
  });
  const [useInvert, setUseInvert] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('ocr_config_use_invert') === 'true';
    }
    return false;
  });
  
  // Extended AI settings for Veritas Mode
  const [confidenceThreshold, setConfidenceThreshold] = useState(() => {
    if (typeof window !== 'undefined') {
      const val = localStorage.getItem('ocr_config_threshold');
      return val ? Number(val) : 80;
    }
    return 80;
  });
  const [vlmEngine, setVlmEngine] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vlm_config_engine') || 'vintern_vlm';
    }
    return 'vintern_vlm';
  });
  const [vlmTemperature, setVlmTemperature] = useState(() => {
    if (typeof window !== 'undefined') {
      const val = localStorage.getItem('vlm_config_temperature');
      return val ? Number(val) : 0.2;
    }
    return 0.2;
  });
  const [vlmMaxTokens, setVlmMaxTokens] = useState(() => {
    if (typeof window !== 'undefined') {
      const val = localStorage.getItem('vlm_config_max_tokens');
      return val ? Number(val) : 1024;
    }
    return 1024;
  });
  const [customSystemPrompt, setCustomSystemPrompt] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vlm_config_system_prompt') || 
        "You are an elite land documentation assistant. Analyze the provided cadastral maps, land certificates, and history logs with maximum rigor and precision.";
    }
    return "You are an elite land documentation assistant. Analyze the provided cadastral maps, land certificates, and history logs with maximum rigor and precision.";
  });
  const [customRefinePrompt, setCustomRefinePrompt] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('vlm_config_refine_prompt') || 
        `Task: Land Cert JSON. Input: {ocr_text}\nSchema: {"thong_tin_gcn":{"so_phat_hanh_gcn": "...","so_vao_so_cap_gcn": "...","ngay_cap": "...","co_quan_cap": "..."},"chu_so_huu":[{"ho_ten": "...","nam_sinh": 0,"cmnd_so": "...","dia_chi_thuong_tru": "..."}],"thua_dat":{"thua_dat_so": "...","to_ban_do_so": "...","dia_chi": "...","dien_tich_phap_ly": "...","dien_tich_do_dac_moi": "...","chi_tiet_su_dung":[{"muc_dich": "...","dien_tich": "...","thoi_han": "..."}],"nguon_goc_su_dung": "..."},"nha_o":{"loai_nha": "...","dien_tich_xay_dung_bandau": "...","dien_tich_san_bandau": "...","dien_tich_xay_dung_cap_nhat": "...","dien_tich_san_cap_nhat": "...","cap_hang": "...","hinh_thuc_so_huu": "..."},"lich_su_bien_dong":[{"ngay_ky": "...","noi_dung": "..."}], "coordinates":[{"p": 1,"x": 0,"y": 0,"l": 0}]}.\nCRITICAL Rules:\n1. NO description. NO summarization.\n2. 'chu_so_huu' MUST be a list. Extract EVERY owner (e.g., Wife and Husband).\n3. 'chi_tiet_su_dung' MUST be a list. Split different land purposes (e.g., Residential and Perennial) into separate objects.\n4. EVERY change in 'IV. Những thay đổi' must be a separate object.\n5. Use 'null' for missing values. Return ONLY JSON.`;
    }
    return `Task: Land Cert JSON. Input: {ocr_text}\nSchema: {"thong_tin_gcn":{"so_phat_hanh_gcn": "...","so_vao_so_cap_gcn": "...","ngay_cap": "...","co_quan_cap": "..."},"chu_so_huu":[{"ho_ten": "...","nam_sinh": 0,"cmnd_so": "...","dia_chi_thuong_tru": "..."}],"thua_dat":{"thua_dat_so": "...","to_ban_do_so": "...","dia_chi": "...","dien_tich_phap_ly": "...","dien_tich_do_dac_moi": "...","chi_tiet_su_dung":[{"muc_dich": "...","dien_tich": "...","thoi_han": "..."}],"nguon_goc_su_dung": "..."},"nha_o":{"loai_nha": "...","dien_tich_xay_dung_bandau": "...","dien_tich_san_bandau": "...","dien_tich_xay_dung_cap_nhat": "...","dien_tich_san_cap_nhat": "...","cap_hang": "...","hinh_thuc_so_huu": "..."},"lich_su_bien_dong":[{"ngay_ky": "...","noi_dung": "..."}], "coordinates":[{"p": 1,"x": 0,"y": 0,"l": 0}]}.\nCRITICAL Rules:\n1. NO description. NO summarization.\n2. 'chu_so_huu' MUST be a list. Extract EVERY owner (e.g., Wife and Husband).\n3. 'chi_tiet_su_dung' MUST be a list. Split different land purposes (e.g., Residential and Perennial) into separate objects.\n4. EVERY change in 'IV. Những thay đổi' must be a separate object.\n5. Use 'null' for missing values. Return ONLY JSON.`;
  });
  const [settingsTab, setSettingsTab] = useState<'ocr' | 'vlm'>('ocr');
  const [ailogicMode, setAilogicMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const savedMode = localStorage.getItem('appMode');
      const defaultMode = process.env.NEXT_PUBLIC_APP_MODE || 'veritas';
      return savedMode === 'ailogy' || (!savedMode && defaultMode === 'ailogy');
    }
    return false;
  });
  const [mounted, setMounted] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isMediaSelectorOpen, setIsMediaSelectorOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [sessions, setSessions] = useState<any[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);

  const resolveDocumentChatId = (doc: any): string | null => {
    if (!doc) return null;
    return (
      doc.chatHistoryId ||
      doc.predictionId ||
      doc.historyId ||
      doc.metadata?.chatHistoryId ||
      doc.metadata?.predictionId ||
      doc.metadata?.historyId ||
      doc.id ||
      null
    );
  };

  useEffect(() => {
    setMounted(true);
    // Initialize from localStorage or Env, default to Veritas
    const savedMode = localStorage.getItem('appMode');
    const defaultMode = process.env.NEXT_PUBLIC_APP_MODE || 'veritas';
    
    if (savedMode === 'ailogy' || (!savedMode && defaultMode === 'ailogy')) {
      setAilogicMode(true);
      setActiveTool('digitize');
    } else {
      setAilogicMode(false);
      setActiveTool('extract-ocr');
    }
  }, []);

  // Sync tool results when selected document changes (Tab switching sync)
  useEffect(() => {
    if (selectedDocument && !ailogicMode) {
      setToolResults((prev) => ({
        ...prev,
        'extract-ocr': selectedDocument,
      }));
    }
  }, [selectedDocument, ailogicMode]);
  
  // Sync chat history when document changes
  useEffect(() => {
    const loadHistory = async () => {
      const chatHistoryId = resolveDocumentChatId(selectedDocument);
      if (chatHistoryId && !ailogicMode) {
        clearDocMessages();
        const history = await fetchHistory(chatHistoryId);
        if (history.length > 0) {
          // Add history messages to the local state
          history.forEach(msg => {
            if (msg.role === 'user') {
              addDocUserMessage(msg.content);
            } else {
              addDocAssistantMessage(msg.content);
            }
          });
        }
      }
    };
    loadHistory();
  }, [selectedDocument?.id, ailogicMode]);

  // Sync API Client mode and persist to localStorage
  useEffect(() => {
    const mode = ailogicMode ? 'ailogy' : 'veritas';
    apiClient.setMode(mode);
    if (mounted) {
      localStorage.setItem('appMode', mode);
      // Ensure we switch to a valid tool for that mode
      if (mode === 'ailogy') {
        if (!['digitize', 'vlm-chat', 'search-rag'].includes(activeTool as string)) {
          setActiveTool('digitize');
        }
        fetchSessions();
      } else if (mode === 'veritas' && ['digitize', 'search-rag'].includes(activeTool as string)) {
        setActiveTool('extract-ocr');
      }
    }
  }, [ailogicMode, mounted]);

  const fetchSessions = async () => {
    try {
      const history = await apiClient.listSessions();
      setSessions(history);
      if (history.length > 0 && !currentSessionId) {
        // Optional: auto-select last session? Let's leave it for now.
      }
    } catch (err) {
      console.error("[NotebookUnified] Failed to fetch sessions:", err);
    }
  };

  const handleSwitchSession = async (sessionId: string) => {
    try {
      setLoading(true);
      setCurrentSessionId(sessionId);
      const history = await apiClient.getSessionMessages(sessionId);
      
      // Clear current RAG messages and add session history
      clearRagMessages();
      
      history.forEach((msg: any) => {
        if (msg.role === 'user') {
           addRagUserMessage(msg.content);
        } else {
           // Cố gắng bắt lấy mảng trích dẫn từ lịch sử (bất kể tên trường là gì)
           const possibleCitations = msg.citations || msg.sources || msg.documents || msg.docs || msg.metadata || msg.context || [];
           addRagAssistantMessage(msg.content, possibleCitations);
        }
      });
      
      setActiveTool(ailogicMode ? 'vlm-chat' : 'rag-chat');
    } catch (err) {
      toast.error("Không thể tải lịch sử hội thoại");
    } finally {
      setLoading(false);
    }
  };

  const handleCreateNewSession = async () => {
    try {
      setLoading(true);
      const newSession = await apiClient.createSession();
      if (newSession && newSession.id) {
        setCurrentSessionId(newSession.id);
        clearRagMessages();
        await fetchSessions();
        setActiveTool(ailogicMode ? 'vlm-chat' : 'rag-chat');
      }
    } catch (err) {
      toast.error("Không thể tạo phiên hội thoại mới");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await apiClient.deleteSession(sessionId);
      if (currentSessionId === sessionId) {
        setCurrentSessionId(null);
        clearRagMessages();
      }
      await fetchSessions();
      toast.success("Đã xóa hội thoại");
    } catch (err) {
      toast.error("Xóa thất bại");
    }
  };

  // Sync with system settings once loaded
  useEffect(() => {
    if (settings) {
      if (settings.ocrEngines?.length > 0 && !selectedEngine) {
        setSelectedEngine(settings.ocrEngines[0].id);
      }
      // You can also sync refineEnabled from defaults if desired
    }
  }, [settings]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [docMessages]);

  const handleUpload = async (file: File, overrideOptions?: any): Promise<string[] | void> => {
    try {
      setLoading(true);
      if (ailogicMode) {
        const result = await apiClient.extract(file, overrideOptions);
        // Assuming extract in AILOGY mode returns { doc_ids: string[] } or similar
        // Mapping from my previous apiClient.extract AILOGY branch
        return (result as any).doc_ids || [];
      } else {
        await handleFileUpload(file, overrideOptions);
      }
    } catch (error) {
      console.error('Upload failed:', error);
      toast.error('Tải lên thất bại');
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (file: File, overrideOptions?: any) => {
    setLoading(true);
    const doc = await extract(file, {
      ocrEngine: overrideOptions?.ocrEngine || selectedEngine,
      refine: overrideOptions?.refine !== undefined ? overrideOptions.refine : refineEnabled,
      preprocess: true,
      use_blur: overrideOptions?.use_blur !== undefined ? overrideOptions.use_blur : useBlur,
      blur_kernel: overrideOptions?.blur_kernel || blurKernel,
      use_adaptive: overrideOptions?.use_adaptive !== undefined ? overrideOptions.use_adaptive : useAdaptive,
      adaptive_block_size: overrideOptions?.adaptive_block_size || adaptiveBlockSize,
      adaptive_c: overrideOptions?.adaptive_c || adaptiveC,
      use_invert: overrideOptions?.use_invert !== undefined ? overrideOptions.use_invert : useInvert,
      custom_refine_prompt: overrideOptions?.custom_refine_prompt || customRefinePrompt,
      custom_fallback_prompt: overrideOptions?.custom_fallback_prompt || customSystemPrompt,
    });
    if (doc) {
      addDocument(doc);
      selectDocument(doc.id);
      setToolResults((prev) => ({
        ...prev,
        'extract-ocr': doc, // Store full doc for the new dashboard
      }));
      setActiveTool('extract-ocr');
      addDocAssistantMessage(`${t('document_processed')}: ${file.name}`);
    } else {
      addDocAssistantMessage(t('error_processing'));
    }
    setLoading(false);
  };

  const handleValidate = async () => {
    if (!selectedDocument) return;
    setLoading(true);

    const result = await validate(
      selectedDocument.documentType,
      { text: selectedDocument.extractedText },
      0.5,
      selectedDocument.name
    );

    if (result) {
      setToolResults((prev) => ({
        ...prev,
        validate: { validationResult: result },
      }));
    }

    setLoading(false);
  };

  const handleCompare = async (fileB: File) => {
    if (!selectedDocument || !fileInputRef.current?.files?.[0]) return;
    setLoading(true);

    const fileA = fileInputRef.current.files[0];
    const result = await compare(fileA, fileB);

    if (result) {
      setToolResults((prev) => ({
        ...prev,
        compare: { compareResult: result },
      }));
    }

    setLoading(false);
  };

  const handleSendMessage = async (paramInput?: string | any) => {
    const textToSend = typeof paramInput === 'string' ? paramInput : input;
    if (!textToSend.trim()) return;

    const userInput = textToSend;
    if (!paramInput) {
      setInput('');
    }
    setLoading(true);

    try {
      const isRagChat = activeTool === 'rag-chat' || (ailogicMode && activeTool === 'vlm-chat');

      if (isRagChat) {
        addRagUserMessage(textToSend);
        // If no session active, create one first or use a default logic
        let sessionId = currentSessionId;
        if (!sessionId) {
          const newSession = await apiClient.createSession();
          sessionId = newSession.id;
          setCurrentSessionId(sessionId);
          await fetchSessions();
        }

        const response = await apiClient.query(userInput, sessionId as string, {
          user_id: user?.id || user?.username || null,
          document_id: null,
          document_ids: null,
        });
        console.log("[DEBUG] Toàn bộ Response từ AILOGY:", response);
        
        // Tự động dò tìm mảng trích dẫn (có thể backend trả về tên khác như sources, docs, metadata)
        const possibleCitations = response.context_metadata || response.citations || response.sources || response.documents || response.docs || response.metadata || response.context || [];
        console.log("[DEBUG] Mảng trích dẫn bóc tách được:", possibleCitations);

        if (response && (response.response || response.answer || response.message || response.content)) {
           const primaryText = response.response || response.answer || response.message || response.content;
           const debugLines = [
             response.intent ? `\n\n**Intent:** \`${response.intent}\`` : '',
             response.extracted_filters && Object.keys(response.extracted_filters).length
               ? `\n\n**Extracted filters:**\n\`\`\`json\n${JSON.stringify(response.extracted_filters, null, 2)}\n\`\`\``
               : '',
             response.action_card
               ? `\n\n**Action card:**\n\`\`\`json\n${JSON.stringify(response.action_card, null, 2)}\n\`\`\``
               : '',
             response.pending_action
               ? `\n\n**Pending action:**\n\`\`\`json\n${JSON.stringify(response.pending_action, null, 2)}\n\`\`\``
               : '',
             response.session_id ? `\n\n**Session:** \`${response.session_id}\`` : '',
           ].join('');
           addRagAssistantMessage(`${primaryText}${debugLines}`, Array.isArray(possibleCitations) ? possibleCitations : [possibleCitations]);
           setCurrentSessionId(response.session_id || sessionId || null);
           setToolResults((prev) => ({
             ...prev,
             'rag-chat': { queryResponse: response },
           }));
        } else {
           addRagAssistantMessage(`Hệ thống không trả về kết quả dạng text.\n\n\`\`\`json\n${JSON.stringify(response || {}, null, 2)}\n\`\`\``);
        }
      } else {
        if (!selectedDocument) {
          toast.error("Vui lòng chọn tài liệu để trò chuyện");
          return;
        }
        const chatHistoryId = resolveDocumentChatId(selectedDocument);
        if (!chatHistoryId) {
          toast.error("Tài liệu này chưa có lịch sử OCR để trò chuyện");
          return;
        }
        addDocUserMessage(textToSend);
        const response = await chat(userInput, chatHistoryId);
        if (response) {
          addDocAssistantMessage(response);
          setToolResults((prev) => ({
            ...prev,
            'vlm-chat': { chatResponse: response },
          }));
        } else {
          addDocAssistantMessage(t('error_chat'));
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Lỗi trò chuyện");
    } finally {
      setLoading(false);
    }
  };

  const handleMediaSelect = async (media: any) => {
    setLoading(true);
    try {
      // Basic doc info
      const doc = {
        id: media.id,
        name: media.name,
        mediaUrl: media.mediaUrl,
        mediaPath: media.mediaPath,
        extractedText: media.description || "",
        documentType: "other",
        status: "success" as const,
        timestamp: media.createdAt,
        metadata: media.metadata || {},
      };

      // STRATEGY: Try to find a history record for this media first (Source of Truth)
      let historyData = null;
      try {
        const historyRes: any = await apiClient.getLatestHistoryByMedia(media.id);
        if (historyRes && historyRes.success && historyRes.data) {
          historyData = historyRes.data;
          console.log("Found history for media via MongoDB:", historyData);
        }
      } catch (err) {
        console.warn("Could not find history for media via MongoDB", err);
      }

      // If no history in MongoDB, try Qdrant if pointIds exist
      if (!historyData && media.vectorPointIds && media.vectorPointIds.length > 0) {
        const lastPointId = media.vectorPointIds[media.vectorPointIds.length - 1];
        try {
          const response = await apiClient.getPredictionByPointId(lastPointId);
          if (response && response.success) {
            historyData = response.data;
            console.log("Found history for media via Qdrant:", historyData);
          }
        } catch (err) {
          console.error("Could not find history for media via Qdrant", err);
        }
      }

      if (historyData) {
        const chatHistoryId =
          historyData.predictionId ||
          historyData.prediction_id ||
          historyData._id ||
          historyData.id ||
          media.id;

        // Enrich doc with history data
        const enrichedDoc = {
          ...doc,
          chatHistoryId,
          predictionId: chatHistoryId,
          extractedText: historyData.raw_text || historyData.rawText || doc.extractedText,
          extractedData: historyData.extracted_data || historyData.extractedData || historyData.metadata || {},
          documentType: historyData.document_type || historyData.documentType || historyData.type || doc.documentType,
          confidence: historyData.confidence || historyData.type_confidence || 1.0,
          metadata: {
            ...(doc.metadata || {}),
            ...(historyData.metadata || {}),
            chatHistoryId,
            predictionId: chatHistoryId,
            mediaId: media.id,
          },
        };
        
        setToolResults((prev) => ({
          ...prev,
          'extract-ocr': enrichedDoc,
        }));
        addDocument(enrichedDoc as any);
        selectDocument(doc.id);
      } else {
        // Fallback: just show the doc without JSON
        setToolResults((prev) => ({
          ...prev,
          'extract-ocr': doc,
        }));
        addDocument(doc as any);
        selectDocument(doc.id);
      }
      
      setIsMediaSelectorOpen(false);
      setActiveTool('extract-ocr'); // Auto-open result panel
    } finally {
      setLoading(false);
    }
  };

  const handleSelectTool = (toolId: string) => {
    if (toolId === 'profile') {
      setIsProfileOpen(true);
      return;
    }

    if (ailogicMode) {
      setActiveTool(toolId);
    } else {
      setActiveTool(activeTool === toolId ? null : toolId);
    }

    if (toolId === 'rag-chat' || (ailogicMode && toolId === 'vlm-chat')) {
      fetchSessions();
    }

    // Auto-trigger certain tools
    if (toolId === 'validate' && selectedDocument) {
      handleValidate();
    }
  };

  if (!mounted) {
    return <div className="h-screen w-screen bg-background animate-pulse" />;
  }

  return (
    <div className={cn(
      "flex flex-col h-screen overflow-hidden bg-background",
      ailogicMode && "bg-background/95"
    )}>
      {/* Top Navigation - Conditional */}
      {!ailogicMode ? (
        <NotebookNav />
      ) : (
        <header className="h-16 border-b border-border bg-card/70 backdrop-blur-xl flex items-center justify-between px-8 z-20 shadow-surface">
           <div className="flex items-center gap-6 flex-1">
             <Button 
               variant="ghost" 
               size="icon" 
               className="md:hidden text-muted-foreground hover:text-primary transition-pro"
               onClick={() => setIsSidebarOpen(!isSidebarOpen)}
             >
               {isSidebarOpen ? <CloseIcon className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
             </Button>
             <div className="flex-1 max-w-sm hidden sm:block group">
               <div className="relative group transition-pro">
                 <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/50 group-focus-within:text-primary transition-colors" />
                 <input 
                    placeholder="Tìm kiếm tài liệu và dữ liệu..." 
                    className="w-full bg-background border border-border/60 rounded-xl h-10 pl-12 pr-4 text-xs focus:ring-4 focus:ring-primary/5 focus:border-primary outline-none transition-all text-foreground font-semibold placeholder:text-muted-foreground/30 surface-inset"
                 />
               </div>
             </div>
           </div>

           <div className="flex items-center gap-5">
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={toggleTheme}
                  className="text-muted-foreground hover:text-foreground h-9 w-9"
                >
                  {theme === 'light' ? (
                    <Sun className="h-4 w-4" />
                  ) : theme === 'dark' ? (
                    <Moon className="h-4 w-4" />
                  ) : (
                    <Leaf className="h-4 w-4 text-primary" />
                  )}
                </Button>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="icon" className="w-10 h-10 rounded-xl text-muted-foreground hover:text-primary relative hover:bg-primary/5 transition-pro">
                      <Bell className="w-4.5 h-4.5" />
                      <span className="absolute top-3 right-3 w-2 h-2 bg-primary rounded-full ring-2 ring-card shadow-lg animate-pulse"></span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-80 p-0 border-border bg-popover/80 backdrop-blur-xl rounded-2xl shadow-overlay animate-slide-up z-[100]" align="end" sideOffset={8}>
                    <div className="p-4 flex items-center justify-between border-b border-border/50">
                      <h3 className="text-sm font-bold text-foreground font-serif">Thông báo</h3>
                      <span className="bg-primary/10 text-primary text-[10px] px-2 py-0.5 rounded-full font-black">0</span>
                    </div>
                    <div className="py-12 px-8 text-center bg-background/50">
                      <p className="text-[10px] font-black text-muted-foreground/40 uppercase tracking-[0.2em] leading-relaxed">
                        Không có thông báo mới
                      </p>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

             <div className="flex items-center gap-5 pl-5 border-l border-border/50 h-9">
                 {isLoggedIn ? (
                  <>
                    <div className="text-right hidden lg:block">
                       <div className="text-sm font-extrabold text-foreground leading-none tracking-tight">
                         {user?.username || user?.email || 'User'}
                       </div>
                       <div className="text-[9px] font-black text-primary uppercase tracking-[0.2em] mt-1 opacity-70">
                         {user?.role || 'Member'}
                       </div>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Avatar className="h-10 w-10 border border-border shadow-raised cursor-pointer hover:scale-105 active:scale-95 transition-pro ring-2 ring-primary/5">
                          <AvatarImage src={user?.avatar || "/avatars/admin.png"} />
                          <AvatarFallback className="bg-primary text-white font-bold text-sm">
                            {(user?.username || user?.email || 'A').charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-64 p-2 shadow-overlay border-border bg-popover rounded-2xl animate-slide-up">
                        <DropdownMenuItem 
                          onClick={() => setIsProfileOpen(true)}
                          className="rounded-xl flex items-center gap-3 py-3 px-4 text-sm font-bold text-foreground cursor-pointer transition-pro hover:bg-muted"
                        >
                           <UserIcon className="w-4.5 h-4.5 text-primary" /> Hồ sơ cá nhân
                        </DropdownMenuItem>
                        <DropdownMenuItem 
                          onClick={() => logout()}
                          className="rounded-xl flex items-center gap-3 py-3 px-4 text-sm font-bold text-destructive hover:bg-destructive/5 cursor-pointer transition-pro mt-1"
                        >
                           <LogOut className="w-4.5 h-4.5" /> Đăng xuất
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                ) : (
                  <Button 
                    onClick={() => openModal('login')}
                    className="btn-elite bg-primary hover:bg-primary/90 text-white rounded-xl h-10 px-6 transition-pro shadow-lg shadow-primary/20"
                  >
                    Đăng nhập
                  </Button>
                )}
             </div>
           </div>
        </header>
      )}

      {/* Main Layout: Sidebar | Content Area */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar */}
        <LeftSidebar
          onSelectTool={handleSelectTool}
          activeTool={activeTool}
          documentCount={documents.length}
          ailogicMode={ailogicMode}
          setAilogicMode={(enabled) => setAppMode(enabled ? 'ailogy' : 'veritas')}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
        />

        {/* Content Area - Conditional based on Mode */}
        {ailogicMode ? (
          <div className="flex-1 flex flex-col overflow-hidden">
            {activeTool === 'digitize' && (
              <div key="digitize" className="flex-1 flex flex-col min-h-0 animate-apple-bung">
                <AilogyDigitize 
                  onUpload={handleUpload} 
                  onSelectDoc={(id: string) => {
                    setSelectedDocId(id);
                    setActiveTool('document-detail');
                  }}
                  loading={loading} 
                />
              </div>
            )}

            {activeTool === 'vlm-chat' && (
              <div key="vlm-chat" className="flex-1 flex flex-col min-h-0 animate-apple-bung">
                <AilogyChat 
                  messages={ragMessages as any} 
                  onSendMessage={handleSendMessage} 
                  loading={loading} 
                  sessions={sessions}
                  currentSessionId={currentSessionId as any}
                  onSwitchSession={handleSwitchSession}
                  onCreateSession={handleCreateNewSession}
                  onDeleteSession={handleDeleteSession}
                />
              </div>
            )}

            {activeTool === 'search-rag' && (
              <div key="search-rag" className="flex-1 flex flex-col min-h-0 animate-apple-bung">
                <AilogySearch 
                  onSearch={async (q, filters) => {
                    setIsSearching(true);
                    try {
                      const res = await apiClient.search(q, { filters });
                      setSearchResults(res.results || []);
                    } catch (err) {
                      toast.error("Tìm kiếm thất bại");
                    } finally {
                      setIsSearching(false);
                    }
                  }} 
                  onSelectDoc={(id: string) => {
                    setSelectedDocId(id);
                    setActiveTool('document-detail');
                  }}
                  loading={isSearching}
                  searchResults={searchResults}
                />
              </div>
            )}

            {activeTool === 'document-detail' && selectedDocId && (
              <div key="document-detail" className="flex-1 flex flex-col min-h-0 animate-apple-bung">
                <AilogyDocumentDetail 
                  docId={selectedDocId} 
                  onClose={() => {
                    setSelectedDocId(null);
                    setActiveTool('digitize');
                  }} 
                />
              </div>
            )}

            {activeTool === 'ocr-settings' && (
              <div key="ocr-settings" className="flex-1 flex flex-col min-h-0 animate-apple-bung">
                <OcrSettingsPanel
                  ocrEngine={selectedEngine}
                  setOcrEngine={setSelectedEngine}
                  confidenceThreshold={confidenceThreshold}
                  setConfidenceThreshold={setConfidenceThreshold}
                  useBlur={useBlur}
                  setUseBlur={setUseBlur}
                  blurKernel={blurKernel}
                  setBlurKernel={setBlurKernel}
                  useAdaptive={useAdaptive}
                  setUseAdaptive={setUseAdaptive}
                  adaptiveBlockSize={adaptiveBlockSize}
                  setAdaptiveBlockSize={setAdaptiveBlockSize}
                  adaptiveC={adaptiveC}
                  setAdaptiveC={setAdaptiveC}
                  useInvert={useInvert}
                  setUseInvert={setUseInvert}
                  onClose={() => setActiveTool('digitize')}
                />
              </div>
            )}

            {activeTool === 'vlm-settings' && (
              <div key="vlm-settings" className="flex-1 flex flex-col min-h-0 animate-apple-bung">
                <VlmSettingsPanel
                  vlmEngine={vlmEngine}
                  setVlmEngine={setVlmEngine}
                  vlmTemperature={vlmTemperature}
                  setVlmTemperature={setVlmTemperature}
                  vlmMaxTokens={vlmMaxTokens}
                  setVlmMaxTokens={setVlmMaxTokens}
                  customSystemPrompt={customSystemPrompt}
                  setCustomSystemPrompt={setCustomSystemPrompt}
                  customRefinePrompt={customRefinePrompt}
                  setCustomRefinePrompt={setCustomRefinePrompt}
                  onClose={() => setActiveTool('digitize')}
                />
              </div>
            )}

            {activeTool === 'history' && (
              <div key="history" className="flex-1 flex flex-col min-h-0 animate-apple-bung">
                <HistoryPanel
                  onSelect={(item) => {
                     const resolvedMediaId =
                       item.mediaId ||
                       item.media_id ||
                       item.metadata?.mediaId ||
                       item.metadata?.media_id;
                     const resolvedMediaUrl =
                       item.imageUrl ||
                       item.mediaUrl ||
                       item.mediaPath ||
                       item.fileUrl ||
                       item.url ||
                       item.metadata?.mediaUrl ||
                       item.metadata?.mediaPath ||
                       item.metadata?.fileUrl ||
                       '';
                     const doc = {
                        id: item.predictionId || item._id,
                        name: item.filename || item.fileName || 'Unnamed',
                        mediaUrl: resolvedMediaUrl,
                        mediaId: resolvedMediaId,
                        extractedText: item.raw_text || item.extractedText || '',
                        extractedData: item.extracted_data || item.extractedData || {},
                        documentType: item.document_type || item.documentType || 'other',
                        confidence: item.confidence || 1.0,
                        status: 'success',
                        timestamp: item.createdAt,
                        metadata: {
                          ...(item.metadata || {}),
                          mediaId: resolvedMediaId,
                          mediaUrl: resolvedMediaUrl
                        }
                     };
                     addDocument(doc as any);
                     selectDocument(doc.id);
                     setToolResults(prev => ({ ...prev, 'extract-ocr': doc }));
                     setActiveTool('extract-ocr');
                  }}
                  onClose={() => setActiveTool('digitize')}
                />
              </div>
            )}
          </div>
        ) : (
          /* Original Veritas Layout */
          <div className="flex-1 flex flex-col border-r border-border overflow-hidden">
            {/* Document Tabs */}
            {documents.length > 0 && (
              <div className="flex gap-2 p-3 md:p-4 border-b border-border overflow-x-auto">
                {documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="relative group"
                  >
                    <button
                      onClick={() => {
                        selectDocument(doc.id);
                        setToolResults(prev => ({
                          ...prev,
                          'extract-ocr': doc
                        }));
                      }}
                      className={`flex items-center gap-2 px-3 py-2 pr-8 rounded border transition-all whitespace-nowrap text-sm ${
                        selectedDocument?.id === doc.id
                          ? 'bg-primary text-primary-foreground border-primary shadow-md'
                          : 'bg-card border-border hover:border-foreground'
                      }`}
                    >
                      <span className="truncate max-w-[150px]">{doc.name}</span>
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        removeDocument(doc.id);
                        // If we remove the active document, clear tool results
                        if (selectedDocId === doc.id) {
                          setToolResults((prev) => {
                            const newResults = { ...prev };
                            delete newResults['extract-ocr'];
                            return newResults;
                          });
                        }
                      }}
                      className={cn(
                        "absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md transition-all",
                        selectedDocument?.id === doc.id
                          ? "text-primary-foreground/70 hover:text-primary-foreground hover:bg-white/20"
                          : "text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      )}
                      title="Bỏ chọn tài liệu"
                    >
                      <CloseIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {activeTool === 'ocr-settings' ? (
              <OcrSettingsPanel
                ocrEngine={selectedEngine}
                setOcrEngine={setSelectedEngine}
                confidenceThreshold={confidenceThreshold}
                setConfidenceThreshold={setConfidenceThreshold}
                useBlur={useBlur}
                setUseBlur={setUseBlur}
                blurKernel={blurKernel}
                setBlurKernel={setBlurKernel}
                useAdaptive={useAdaptive}
                setUseAdaptive={setUseAdaptive}
                adaptiveBlockSize={adaptiveBlockSize}
                setAdaptiveBlockSize={setAdaptiveBlockSize}
                adaptiveC={adaptiveC}
                setAdaptiveC={setAdaptiveC}
                useInvert={useInvert}
                setUseInvert={setUseInvert}
                onClose={() => setActiveTool(null)}
              />
            ) : activeTool === 'vlm-settings' ? (
              <VlmSettingsPanel
                vlmEngine={vlmEngine}
                setVlmEngine={setVlmEngine}
                vlmTemperature={vlmTemperature}
                setVlmTemperature={setVlmTemperature}
                vlmMaxTokens={vlmMaxTokens}
                setVlmMaxTokens={setVlmMaxTokens}
                customSystemPrompt={customSystemPrompt}
                setCustomSystemPrompt={setCustomSystemPrompt}
                customRefinePrompt={customRefinePrompt}
                setCustomRefinePrompt={setCustomRefinePrompt}
                onClose={() => setActiveTool(null)}
              />
            ) : activeTool === 'history' ? (
              <HistoryPanel
                onSelect={(item) => {
                   const resolvedMediaId =
                     item.mediaId ||
                     item.media_id ||
                     item.metadata?.mediaId ||
                     item.metadata?.media_id;
                   const resolvedMediaUrl =
                     item.imageUrl ||
                     item.mediaUrl ||
                     item.mediaPath ||
                     item.fileUrl ||
                     item.url ||
                     item.metadata?.mediaUrl ||
                     item.metadata?.mediaPath ||
                     item.metadata?.fileUrl ||
                     '';
                   const doc = {
                      id: item.predictionId || item._id,
                      name: item.filename || item.fileName || 'Unnamed',
                      mediaUrl: resolvedMediaUrl,
                      mediaId: resolvedMediaId,
                      extractedText: item.raw_text || item.extractedText || '',
                      extractedData: item.extracted_data || item.extractedData || {},
                      documentType: item.document_type || item.documentType || 'other',
                      confidence: item.confidence || 1.0,
                      status: 'success',
                      timestamp: item.createdAt,
                      metadata: {
                        ...(item.metadata || {}),
                        mediaId: resolvedMediaId,
                        mediaUrl: resolvedMediaUrl
                      }
                   };
                   addDocument(doc as any);
                   selectDocument(doc.id);
                   setToolResults(prev => ({ ...prev, 'extract-ocr': doc }));
                   setActiveTool('extract-ocr');
                }}
                onClose={() => setActiveTool(null)}
              />
            ) : activeTool === 'records-query' ? (
              <div className="flex-1 min-h-0 overflow-y-auto bg-[#f4f7fb] custom-scrollbar">
                <RecordsQueryPage />
              </div>
            ) : activeTool === 'system-workflow' ? (
              <div className="flex-1 min-h-0 overflow-hidden bg-[#f4f7fb]">
                <SystemWorkflowPanel />
              </div>
            ) : activeTool === 'field-audit' ? (
              <div className="flex-1 min-h-0 overflow-y-auto bg-[#f4f7fb] custom-scrollbar">
                <FieldAuditPage selectedDocument={selectedDocument as any} />
              </div>
            ) : activeTool === 'rag-chat' ? (
              <div key="veritas-rag-chat" className="flex-1 flex flex-col min-h-0 animate-apple-bung">
                <AilogyChat
                  messages={ragMessages as any}
                  onSendMessage={handleSendMessage}
                  loading={loading}
                  sessions={sessions}
                  currentSessionId={currentSessionId as any}
                  onSwitchSession={handleSwitchSession}
                  onCreateSession={handleCreateNewSession}
                  onDeleteSession={handleDeleteSession}
                />
              </div>
            ) : activeTool === 'validate' && selectedDocument ? (
              <ValidateDashboard
                document={selectedDocument}
                onUpdateDocument={(updatedDoc) => {
                  updateDocument(selectedDocument.id, updatedDoc);
                  setToolResults((prev) => ({
                    ...prev,
                    'extract-ocr': updatedDoc
                  }));
                }}
                onReValidate={handleValidate}
                loading={loading}
              />
            ) : (
              <>
                {/* Messages Area */}
                <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4 custom-scrollbar">
              {docMessages.length === 0 && !selectedDocument && (
                <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-10 px-6 relative">
                  {/* Elite Ambient Glow */}
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-primary/5 rounded-full blur-[120px] pointer-events-none opacity-40 dark:opacity-20" />
                  
                  <div className="relative z-10 group cursor-default">
                    <div className="absolute -inset-8 bg-primary/10 rounded-[40px] blur-3xl opacity-0 group-hover:opacity-100 transition-pro duration-700" />
                    <div className="relative w-24 h-24 bg-card border border-border rounded-3xl flex items-center justify-center surface-elite transition-pro group-hover:scale-110 group-hover:border-primary/30">
                      <Database className="w-10 h-10 text-primary" />
                      {/* Status Signal */}
                      <div className="absolute -top-1 -right-1 w-4 h-4 bg-primary rounded-full border-2 border-background">
                        <div className="absolute inset-0 bg-primary rounded-full animate-ping opacity-75" />
                      </div>
                    </div>
                  </div>

                  <div className="relative z-10 space-y-4">
                    <div className="space-y-1">
                      <h3 className="text-3xl font-extrabold tracking-tight text-foreground uppercase">
                        Veritas <span className="text-primary/80">Knowledge Base</span>
                      </h3>
                      <div className="h-1 w-12 bg-primary/20 rounded-full mx-auto" />
                    </div>
                    <p className="text-xs text-muted-foreground font-bold uppercase tracking-[0.2em] leading-relaxed max-w-sm mx-auto opacity-70">
                      Initialize your specialized workspace. Select a validated parcel document from the library to begin AI-assisted analysis and deep-context chat.
                    </p>
                  </div>

                  <Button 
                    variant="outline"
                    size="lg" 
                    onClick={() => setIsMediaSelectorOpen(true)}
                    className="relative z-10 h-14 px-12 btn-elite bg-primary hover:bg-primary/90 text-white border-transparent rounded-2xl transition-pro"
                  >
                    <Plus className="w-5 h-5 mr-3" />
                    Connect Library
                  </Button>
                </div>
              )}

              {docMessages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={cn(
                      "max-w-[85%] md:max-w-[75%] px-5 py-3 rounded-2xl animate-slide-up relative",
                      msg.role === 'user'
                        ? 'bg-primary text-primary-foreground shadow-lg highlight-primary'
                        : 'bg-card border border-border text-foreground surface-elite'
                    )}
                  >
                    <p className="text-sm font-semibold leading-relaxed break-words">{msg.content}</p>
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <div className="border-t border-border p-4 md:p-6 bg-card space-y-4 shadow-xl">
              <div className="flex items-center gap-4 px-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('ocr_engine') || 'Engine'}:</span>
                  <Select value={selectedEngine} onValueChange={setSelectedEngine}>
                    <SelectTrigger className="h-8 w-[140px] text-xs">
                      <SelectValue placeholder="Select Engine" />
                    </SelectTrigger>
                    <SelectContent>
                      {settings?.ocrEngines ? (
                        settings.ocrEngines.map((eng) => (
                          <SelectItem key={eng.id} value={eng.id}>
                            {eng.label}
                          </SelectItem>
                        ))
                      ) : (
                        <>
                          <SelectItem value="hybrid">Hybrid (Best)</SelectItem>
                          <SelectItem value="easyocr">EasyOCR (Fast)</SelectItem>
                        </>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center gap-2 ml-2">
                  <Switch 
                    id="refine-mode" 
                    checked={refineEnabled} 
                    onCheckedChange={setRefineEnabled}
                    className="scale-75 origin-left"
                  />
                  <Label htmlFor="refine-mode" className="text-xs flex items-center gap-1 cursor-pointer">
                    <Sparkles className="w-3 h-3 text-accent-warm" />
                    {t('ai_refine') || 'AI Refine'}
                  </Label>
                </div>

                <div className="ml-auto">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-8 w-8">
                        <Settings2 className="w-4 h-4 text-muted-foreground" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-80 p-4 bg-popover border border-border shadow-2xl rounded-2xl z-50 space-y-4 animate-slide-up">
                      {/* Tabs Header */}
                      <div className="flex bg-muted/40 p-1 rounded-xl">
                        <button
                          onClick={() => setSettingsTab('ocr')}
                          className={cn(
                            "flex-1 text-center py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-pro",
                            settingsTab === 'ocr'
                              ? "bg-background text-primary shadow-sm border border-border/20"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          OCR & Ảnh
                        </button>
                        <button
                          onClick={() => setSettingsTab('vlm')}
                          className={cn(
                            "flex-1 text-center py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-pro",
                            settingsTab === 'vlm'
                              ? "bg-background text-primary shadow-sm border border-border/20"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          Trò chuyện
                        </button>
                      </div>

                      {settingsTab === 'ocr' ? (
                        /* Tab 1: OCR & Preprocessing Settings */
                        <div className="space-y-4">
                          {/* Confidence Threshold */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">Độ tin cậy (Confidence)</Label>
                              <span className="text-xs font-mono font-bold text-primary">{confidenceThreshold}%</span>
                            </div>
                            <Slider
                              value={[confidenceThreshold]}
                              onValueChange={(val) => setConfidenceThreshold(val[0])}
                              min={0}
                              max={100}
                              step={5}
                            />
                            <p className="text-[9px] text-muted-foreground opacity-60">
                              Ngưỡng cảnh báo độ tin cậy thấp khi trích xuất thông tin.
                            </p>
                          </div>

                          <div className="h-[1px] bg-border/40" />

                          {/* Denoise Blur */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Switch id="popover-use-blur" checked={useBlur} onCheckedChange={setUseBlur} className="scale-75 origin-left" />
                                <Label htmlFor="popover-use-blur" className="text-xs font-semibold cursor-pointer">Khử nhiễu (Denoise)</Label>
                              </div>
                              {useBlur && <span className="text-[10px] font-mono font-bold text-primary">{blurKernel}px</span>}
                            </div>
                            {useBlur && (
                              <div className="pt-1">
                                <Slider value={[blurKernel]} onValueChange={(val) => setBlurKernel(val[0])} min={3} max={15} step={2} />
                              </div>
                            )}
                          </div>

                          {/* Adaptive Threshold */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Switch id="popover-use-adaptive" checked={useAdaptive} onCheckedChange={setUseAdaptive} className="scale-75 origin-left" />
                                <Label htmlFor="popover-use-adaptive" className="text-xs font-semibold cursor-pointer">Phân ngưỡng thích ứng</Label>
                              </div>
                            </div>
                            {useAdaptive && (
                              <div className="space-y-2 pt-1">
                                <div className="space-y-1">
                                  <div className="flex justify-between text-[9px] font-bold text-muted-foreground">
                                    <span>Block Size: {adaptiveBlockSize}px</span>
                                  </div>
                                  <Slider value={[adaptiveBlockSize]} onValueChange={(val) => setAdaptiveBlockSize(val[0])} min={3} max={49} step={2} />
                                </div>
                                <div className="space-y-1">
                                  <div className="flex justify-between text-[9px] font-bold text-muted-foreground">
                                    <span>C Constant: {adaptiveC}</span>
                                  </div>
                                  <Slider value={[adaptiveC]} onValueChange={(val) => setAdaptiveC(val[0])} min={1} max={20} step={1} />
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Invert Colors */}
                          <div className="flex items-center justify-between py-1.5 bg-muted/10 px-2 rounded-lg border border-border/20">
                            <Label htmlFor="popover-use-invert" className="text-xs font-semibold cursor-pointer">Đảo màu (Invert)</Label>
                            <Switch id="popover-use-invert" checked={useInvert} onCheckedChange={setUseInvert} className="scale-75" />
                          </div>
                        </div>
                      ) : (
                        /* Tab 2: VLM & Chat Parameters */
                        <div className="space-y-4">
                          {/* VLM Engine Dropdown */}
                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">Động cơ VLM Chat</Label>
                            <Select value={vlmEngine} onValueChange={setVlmEngine}>
                              <SelectTrigger className="h-8 text-xs bg-background border-border rounded-lg">
                                <SelectValue placeholder="Chọn mô hình" />
                              </SelectTrigger>
                              <SelectContent className="bg-popover border-border rounded-lg">
                                <SelectItem value="vintern_vlm">Vintern VLM (Tốt nhất cho Sổ đỏ)</SelectItem>
                                <SelectItem value="gemini_flash">Gemini 2.5 Flash (Tốc độ cao)</SelectItem>
                                <SelectItem value="qwen_vl">Qwen2.5-VL (Mạnh mẽ)</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>

                          {/* Temperature Slider */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">Nhiệt độ (Temperature)</Label>
                              <span className="text-xs font-mono font-bold text-primary">{vlmTemperature}</span>
                            </div>
                            <Slider
                              value={[vlmTemperature]}
                              onValueChange={(val) => setVlmTemperature(val[0])}
                              min={0.0}
                              max={1.0}
                              step={0.1}
                            />
                            <p className="text-[9px] text-muted-foreground opacity-60">
                              Nhiệt độ càng thấp, AI trả lời càng chính xác, ít sáng tạo.
                            </p>
                          </div>

                          {/* Max Tokens Slider */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <Label className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">Max Tokens</Label>
                              <span className="text-xs font-mono font-bold text-primary">{vlmMaxTokens}</span>
                            </div>
                            <Slider
                              value={[vlmMaxTokens]}
                              onValueChange={(val) => setVlmMaxTokens(val[0])}
                              min={256}
                              max={2048}
                              step={128}
                            />
                            <p className="text-[9px] text-muted-foreground opacity-60">
                              Độ dài tối đa của câu trả lời được sinh ra bởi AI.
                            </p>
                          </div>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              <div className="flex gap-2">
                 <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0])}
                  className="hidden"
                />
                <button
                  onClick={() => setIsMediaSelectorOpen(true)}
                  disabled={loading}
                  className="flex-shrink-0 p-2 rounded border border-border hover:bg-secondary transition-all disabled:opacity-50 text-primary"
                  title="Open Document Library"
                >
                  <Database className="w-5 h-5" />
                </button>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={loading}
                  className="flex-shrink-0 p-2 rounded border border-border hover:bg-secondary transition-all disabled:opacity-50"
                >
                  <Upload className="w-5 h-5" />
                </button>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSendMessage()}
                  placeholder={t('message_placeholder')}
                  disabled={!selectedDocument || loading}
                  className="flex-1 px-4 py-2 rounded border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50 shadow-sm"
                />
                <Button
                  onClick={handleSendMessage}
                  disabled={!selectedDocument || !input.trim() || loading}
                  className="flex-shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 shadow-lg shadow-primary/20"
                >
                  <Send className="w-5 h-5" />
                </Button>
              </div>
            </div>
              </>
            )}
          </div>
        )}

        {/* Right Sidebar - Logic: Hide in AILOGY mode unless explicitly needed */}
        {!ailogicMode && activeTool !== 'ocr-settings' && activeTool !== 'vlm-settings' && activeTool !== 'history' && activeTool !== 'validate' && activeTool !== 'records-query' && activeTool !== 'rag-chat' && activeTool !== 'system-workflow' && activeTool !== 'field-audit' && (
          <RightSidebar
            tool={activeTool}
            content={toolResults[activeTool || '']}
            loading={loading}
            onClose={() => setActiveTool(null)}
            pdfUrl={selectedDocument ? (
              (selectedDocument as any).mediaUrl ||
              selectedDocument.metadata?.mediaUrl ||
              ((selectedDocument as any).mediaId || selectedDocument.metadata?.mediaId || selectedDocument.metadata?.media_id
                ? apiClient.getOriginalFileUrl((selectedDocument as any).mediaId || selectedDocument.metadata?.mediaId || selectedDocument.metadata?.media_id)
                : undefined)
            ) : undefined}
          />
        )}
      </div>
      
      {!ailogicMode && (
        <MediaSelector 
          isOpen={isMediaSelectorOpen} 
          onClose={() => setIsMediaSelectorOpen(false)} 
          onSelect={handleMediaSelect}
        />
      )}

      {!ailogicMode && (
        <UserProfileModal
          isOpen={isProfileOpen}
          onClose={() => setIsProfileOpen(false)}
        />
      )}
    </div>
  );
}
