import { z } from 'zod';
import * as schemas from './schemas';

// Get API base URL from environment - Defaulting to Backend BFF (Port 5000)
const envUrl = process.env.NEXT_PUBLIC_API_URL;
const API_BASE_URL = (envUrl && envUrl !== 'undefined') ? envUrl : 'http://localhost:5000/api';

// AILOGY Production AI Services
const AILOGY_CHAT_URL = process.env.NEXT_PUBLIC_AILOGY_CHAT_URL || '';
const AILOGY_CHANDRA_URL = process.env.NEXT_PUBLIC_AILOGY_CHANDRA_URL || '';
const DEFAULT_APP_MODE: AppMode =
  process.env.NEXT_PUBLIC_APP_MODE === 'ailogy' ? 'ailogy' : 'veritas';

export type AppMode = 'veritas' | 'ailogy';

if (typeof window !== 'undefined') {
  console.log(`[APIClient] Veritas BFF: ${API_BASE_URL}`);
  console.log(`[APIClient] AILOGY Chat: ${AILOGY_CHAT_URL}`);
  console.log(`[APIClient] AILOGY Chandra: ${AILOGY_CHANDRA_URL}`);
}

interface RequestConfig {
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeout?: number;
}

class APIClient {
  private baseURL: string;
  private mode: AppMode = 'veritas';
  private isRefreshing = false;
  private failedQueue: { resolve: (token: string | null) => void; reject: (error: any) => void }[] = [];

  constructor(baseURL: string = API_BASE_URL) {
    this.baseURL = baseURL;
    // Immediate mode initialization based on environment or session storage
    // to prevent race conditions during cold starts
    if (typeof window !== 'undefined') {
      const savedMode = localStorage.getItem('appMode') as AppMode;
      if (savedMode === 'ailogy' || savedMode === 'veritas') {
        this.mode = savedMode;
        console.log(`[APIClient] Initialized in ${savedMode.toUpperCase()} mode from storage`);
      } else {
        this.mode = DEFAULT_APP_MODE;
        localStorage.setItem('appMode', DEFAULT_APP_MODE);
        console.log(`[APIClient] Initialized in ${DEFAULT_APP_MODE.toUpperCase()} mode from env`);
      }
    } else {
      this.mode = DEFAULT_APP_MODE;
    }
  }

  public setMode(mode: AppMode) {
    this.mode = mode;
    console.log(`[APIClient] Mode switched to: ${mode.toUpperCase()}`);
  }

  public getMode(): AppMode {
    return this.mode;
  }

  private markBffUnreachable() {
    if (typeof window !== 'undefined') {
      if (!(window as any).__bff_is_unreachable) {
        console.warn("[APIClient] Backend (Veritas BFF) detected as unreachable. Throttling requests for 30s.");
      }
      (window as any).__bff_is_unreachable = true;
      if (this.unreachableTimeout) clearTimeout(this.unreachableTimeout);
      this.unreachableTimeout = setTimeout(() => {
        (window as any).__bff_is_unreachable = false;
        console.log("[APIClient] Retrying Veritas BFF connection...");
      }, 30000);
    }
  }

  private unreachableTimeout: any = null;

  private getAuthHeader(): Record<string, string> {
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('accessToken');
      if (token) {
        return { 'Authorization': `Bearer ${token}` };
      }
    }
    return {};
  }

  private processQueue(error: any, token: string | null = null) {
    this.failedQueue.forEach((prom) => {
      if (error) {
        prom.reject(error);
      } else {
        prom.resolve(token);
      }
    });
    this.failedQueue = [];
  }

  /**
   * Helper to parse JWT without external library
   */
  private getJWTPayload(token: string): any {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(atob(base64).split('').map(function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      return JSON.parse(jsonPayload);
    } catch (e) {
      return null;
    }
  }

  /**
   * SILENT REFRESH: Uses refreshToken cookie to get a new accessToken
   */
  private async refreshTokens(): Promise<string | null> {
    if (this.mode === 'ailogy') return null; // AILOGY uses simple JWT sessions

    if (this.isRefreshing) {
      return new Promise((resolve, reject) => {
        this.failedQueue.push({ resolve, reject });
      });
    }

    this.isRefreshing = true;
    try {
      console.log("[APIClient] Attempting silent token refresh...");
      const response = await fetch(`${this.baseURL}/bff/user/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        const newToken = data.accessToken;
        if (newToken) {
          console.log("[APIClient] Silent refresh successful.");
          localStorage.setItem('accessToken', newToken);
          this.processQueue(null, newToken);
          return newToken;
        }
      }

      // Only force logout if the failure is definitive (401/400/403)
      // Otherwise (5xx or network), we just return null and keep the old token for later retries
      if ([400, 401, 403].includes(response.status)) {
        console.warn(`[APIClient] Silent refresh failed definitively (${response.status}). Forcing logout...`);
        localStorage.removeItem('accessToken');

        // Dispatch custom event for AuthProvider to handle
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('auth:force-logout'));
        }

        // Silent refresh is a background recovery path. Resolve queued callers
        // with null so polling/background requests do not surface as runtime
        // console errors; the auth event above owns the visible logout flow.
        this.processQueue(null, null);
      } else {
        console.warn(`[APIClient] Silent refresh encountered a temporary error (${response.status}). Preserving session.`);
        this.processQueue(null, null);
      }

      return null;
    } catch (err) {
      this.processQueue(null, null);

      // If we're having persistent fetch failures to the BFF, mark it
      if (typeof window !== 'undefined' && err instanceof Error && err.message.includes('fetch')) {
        (window as any).__bff_is_unreachable = true;
        setTimeout(() => { (window as any).__bff_is_unreachable = false; }, 30000);
      }

      return null;
    } finally {
      this.isRefreshing = false;
    }
  }

  /**
   * Centralized fetch with error handling, proactive refresh and silent retry on 401
   */
  private async fetchWithAuth(
    url: string,
    options: RequestInit & { timeout?: number } = {}
  ): Promise<Response> {
    // 0. Circuit Breaker for unreachable backend
    const apiHost = API_BASE_URL.split('/')[2] || 'localhost';
    const isBffRequest = url.includes(API_BASE_URL) || url.includes(apiHost) || url.includes('localhost:5000') || url.includes('127.0.0.1:5000');
    
    // Check AILOGY targets - Ensure we don't match empty strings
    const isAilogyRequest = (AILOGY_CHAT_URL && url.includes(AILOGY_CHAT_URL)) || 
                           (AILOGY_CHANDRA_URL && url.includes(AILOGY_CHANDRA_URL));
    const isAilogyChatSearchRequest = Boolean(
      AILOGY_CHAT_URL &&
      url.includes(AILOGY_CHAT_URL) &&
      (url.includes('/api/v1/') || url.includes('/api/documents/download/'))
    );

    // STRICT MODE: In AILOGY mode, NEVER try to reach the local BFF
    if (this.mode === 'ailogy' && isBffRequest) {
      return new Response(JSON.stringify({ error: "Veritas BFF skipped in AILOGY mode" }), { status: 503 });
    }

    // STRICT MODE: In Veritas mode, NEVER try to reach AILOGY production servers
    if (this.mode === 'veritas' && isAilogyRequest && !isAilogyChatSearchRequest) {
      return new Response(JSON.stringify({ error: "AILOGY production services blocked in Veritas mode" }), { status: 403 });
    }

    if (typeof window !== 'undefined' && (window as any).__bff_is_unreachable && isBffRequest) {
      return new Response(JSON.stringify({ error: "Veritas BFF Offline" }), { status: 503 });
    }

    // 1. Proactive Refresh Check
    const currentToken = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
    if (currentToken && !url.includes('/bff/user/refresh')) {
      const payload = this.getJWTPayload(currentToken);
      if (payload && payload.exp) {
        const now = Math.floor(Date.now() / 1000);
        // Nếu token sắp hết hạn (còn dưới 2 phút), refresh ngay lập tức
        if (payload.exp - now < 120) {
          console.log("[APIClient] Token expiring soon. Refreshing proactively...");
          await this.refreshTokens();
        }
      }
    }

    const headers = {
      ...(this.mode === 'veritas' && isAilogyChatSearchRequest ? {} : this.getAuthHeader()),
      ...options.headers as any,
    };

    let response: Response;
    const { timeout = 30000, ...cleanOptions } = options; // Default 30s timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
      response = await fetch(url, {
        ...cleanOptions,
        headers,
        credentials: options.credentials || 'include',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        this.logRemote('WARN', `Request timeout for ${url}`);
        if (isBffRequest) this.markBffUnreachable();
        return new Response(JSON.stringify({ error: "Request timed out", url }), { status: 504 });
      }

      if (err.message?.includes('fetch') || err.name === 'TypeError') {
        if (isBffRequest) this.markBffUnreachable();
        // Return a graceful 503 instead of throwing a raw TypeError
        console.warn(`[APIClient] Network error for ${url}. Server likely unreachable.`);
        return new Response(JSON.stringify({ error: "Network unreachable", url }), { status: 503 });
      }

      // Silence noisy logs in AILOGY mode if it's a BFF request
      if (this.mode === 'ailogy' && isBffRequest) {
        throw err;
      }

      this.logRemote('ERROR', `Network/CORS error for ${url}: ${err.message}`, { error: err });
      throw err;
    }

    // 2. Reactive Refresh (Retry on 401)
    if (response.status === 401 && !url.includes('/bff/user/refresh')) {
      this.logRemote('WARN', `401 Unauthorized for ${url}. Attempting retry with refresh...`);
      const newToken = await this.refreshTokens();

      if (newToken) {
        const retryHeaders = {
          ...options.headers as any,
          'Authorization': `Bearer ${newToken}`,
        };

        response = await fetch(url, {
          ...options,
          headers: retryHeaders,
          credentials: 'include',
        });
      }
    }

    return response;
  }

  public async request<T>(
    endpoint: string,
    options: RequestInit & RequestConfig = {}
  ): Promise<T> {
    const url = `${this.baseURL}${endpoint}`;

    // Ensure JSON content type for standard requests
    const fetchOptions: RequestInit = {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      }
    };

    const response = await this.fetchWithAuth(url, fetchOptions);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));

      let message = `API error: ${response.status} ${response.statusText}`;
      if (errorData.message) {
        message = typeof errorData.message === 'object'
          ? JSON.stringify(errorData.message)
          : errorData.message;
      } else if (errorData.error) {
        message = typeof errorData.error === 'object'
          ? JSON.stringify(errorData.error)
          : errorData.error;
      }

      this.logRemote('ERROR', message, { url, status: response.status });
      throw new Error(message);
    }

    return response.json();
  }

  /**
   * Document Extraction via BFF
   */
  async extract(
    file: File,
    options: {
      ocrEngine?: string;
      refine?: boolean;
      preprocess?: boolean;
      use_blur?: boolean;
      blur_kernel?: number;
      use_adaptive?: boolean;
      adaptive_block_size?: number;
      adaptive_c?: number;
      use_invert?: boolean;
      custom_refine_prompt?: string;
      custom_fallback_prompt?: string;
    } = {},
    signal?: AbortSignal
  ): Promise<schemas.ExtractResponse> {
    if (this.mode === 'ailogy') {
      const ailogFormData = new FormData();
      // Most FastAPI/Python backends use 'files' for multiple file upload endpoints
      ailogFormData.append('files', file);

      console.log("[APIClient] Uploading documents to AILOGY BFF (Backend)...");
      const url = `${AILOGY_CHAT_URL}/api/documents/upload`;

      const response = await this.fetchWithAuth(url, {
        method: 'POST',
        body: ailogFormData,
        signal,
        timeout: 60000, // 60s timeout for OCR
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        // Log the detailed validation error from FastAPI if available
        const detail = error.detail ? (typeof error.detail === 'string' ? error.detail : JSON.stringify(error.detail)) : '';
        throw new Error(error.message || detail || `Upload failed: ${response.status}`);
      }

      const data = await response.json(); // DocumentUploadResponse: { doc_ids, status, message }

      return {
        success: true,
        doc_ids: data.doc_ids,
        status: data.status,
        message: data.message
      } as any;
    }

    const formData = new FormData();
    formData.append('file', file);

    if (options.ocrEngine) formData.append('engine', options.ocrEngine);
    if (options.refine !== undefined) formData.append('refine', String(options.refine));
    if (options.preprocess !== undefined) formData.append('preprocess', String(options.preprocess));
    if (options.use_blur !== undefined) formData.append('use_blur', String(options.use_blur));
    if (options.blur_kernel !== undefined) formData.append('blur_kernel', String(options.blur_kernel));
    if (options.use_adaptive !== undefined) formData.append('use_adaptive', String(options.use_adaptive));
    if (options.adaptive_block_size !== undefined) formData.append('adaptive_block_size', String(options.adaptive_block_size));
    if (options.adaptive_c !== undefined) formData.append('adaptive_c', String(options.adaptive_c));
    if (options.use_invert !== undefined) formData.append('use_invert', String(options.use_invert));
    if (options.custom_refine_prompt) formData.append('custom_refine_prompt', options.custom_refine_prompt);
    if (options.custom_fallback_prompt) formData.append('custom_fallback_prompt', options.custom_fallback_prompt);

    const url = `${this.baseURL}/bff/predict/image`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      body: formData,
      signal,
      timeout: 600000, // 10m timeout for image extraction
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const rawMsg = errorData.error || errorData.message || errorData.detail || `Extract error: ${response.status}`;
      const message = typeof rawMsg === 'object' ? JSON.stringify(rawMsg) : rawMsg;
      throw new Error(message);
    }

    const data = await response.json();
    return schemas.ExtractResponseSchema.parse(data);
  }

  /**
   * Import nguyên thư mục hồ sơ (BFF / AILOGY)
   */
  async importFolder(files: File[], signal?: AbortSignal): Promise<any> {
    if (this.mode === 'ailogy') {
      const formData = new FormData();
      files.forEach(f => formData.append('files', f));
      const url = `${AILOGY_CHAT_URL}/api/documents/import-folder`;
      const response = await this.fetchWithAuth(url, {
        method: 'POST',
        body: formData,
        signal,
        timeout: 60000, // 60s timeout for folder import
      });
      return response.json();
    }

    // Veritas BFF doesn't natively support folder import, fallback to multiple extracts or error
    throw new Error("Folder import is only available in AILOGY mode");
  }

  /**
   * Liệt kê tất cả tài liệu (BFF / AILOGY)
   */
  async listAllDocuments(signal?: AbortSignal): Promise<any[]> {
    if (this.mode === 'ailogy') {
      if (!AILOGY_CHAT_URL) return [];
      try {
        const url = `${AILOGY_CHAT_URL}/api/documents/`;
        const response = await this.fetchWithAuth(url, { signal });
        if (!response.ok) return [];
        return response.json();
      } catch (err) {
        console.warn("[APIClient] Failed to list all documents:", err);
        return [];
      }
    }

    // Veritas Fallback
    const medias = await this.getMedias({ limit: 100 }, signal);
    return medias.data;
  }

  /**
   * Cập nhật thông tin hồ sơ (BFF / AILOGY)
   */
  async patchDocument(docId: string, data: { doc_code?: string }, signal?: AbortSignal): Promise<any> {
    if (this.mode === 'ailogy') {
      const url = `${AILOGY_CHAT_URL}/api/documents/${docId}`;
      const response = await this.fetchWithAuth(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal
      });
      return response.json();
    }

    // Veritas Fallback (Media update)
    return this.request<any>(`/medias/${docId}`, {
      method: 'PATCH',
      body: JSON.stringify({ description: data.doc_code }),
      signal
    });
  }

  /**
   * Tải file gốc (BFF / AILOGY)
   */
  getOriginalFileUrl(docId: string, inline: boolean = true): string {
    if (this.mode === 'ailogy') {
      return `${AILOGY_CHAT_URL}/api/documents/${docId}/original?inline=${inline}`;
    }
    return `${this.baseURL}/medias/${docId}/file?inline=${inline}`;
  }

  async getOriginalDownloadUrl(docId: string, inline: boolean = true, signal?: AbortSignal): Promise<string | null> {
    if (this.mode !== 'ailogy') {
      return this.getOriginalFileUrl(docId, inline);
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/original-url?inline=${inline}`;
    const response = await this.fetchWithAuth(url, { signal });
    if (!response.ok) return this.getOriginalFileUrl(docId, inline);

    const payload = await response.json().catch(() => null);
    return payload?.url || this.getOriginalFileUrl(docId, inline);
  }

  /**
   * Quản lý tài liệu phụ lục (Related Files / Attachments)
   */
  async addRelatedFile(docId: string, file: File, description: string = "", signal?: AbortSignal): Promise<any> {
    if (this.mode === 'ailogy') {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('description', description);

      const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/related`;
      const response = await this.fetchWithAuth(url, {
        method: 'POST',
        body: formData,
        signal,
        timeout: 30000, // 30s for related files
      });
      return response.json();
    }

    // Veritas logic for attachments could go here
    throw new Error("Related files management is prioritized for AILOGY documents");
  }

  async patchRelatedFile(docId: string, relatedId: string, description: string, signal?: AbortSignal): Promise<any> {
    if (this.mode === 'ailogy') {
      const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/related/${relatedId}`;
      const response = await this.fetchWithAuth(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description }),
        signal
      });
      return response.json();
    }
    throw new Error("Related files management is prioritized for AILOGY documents");
  }

  async deleteRelatedFile(docId: string, relatedId: string, signal?: AbortSignal): Promise<any> {
    if (this.mode === 'ailogy') {
      const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/related/${relatedId}`;
      const response = await this.fetchWithAuth(url, {
        method: 'DELETE',
        signal
      });
      return response.json();
    }
    throw new Error("Related files management is prioritized for AILOGY documents");
  }

  /**
   * Địa chính & Không gian (Geo) - AILOGY Only
   */
  async convertVN2000(coords: { x: number, y: number, crs: string }, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') throw new Error("Geospatial conversion is only available in AILOGY mode");
    const url = `${AILOGY_CHAT_URL}/api/geo/vn2000-to-wgs84`;
    try {
      const response = await this.fetchWithAuth(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(coords),
        signal
      });
      if (!response.ok) return null;
      return response.json();
    } catch (err) {
      console.warn("[APIClient] VN2000 conversion failed:", err);
      return null;
    }
  }

  /**
   * Administrative Units & History (AILOGY Only)
   */
  async getProvinces(signal?: AbortSignal): Promise<any[]> {
    if (this.mode !== 'ailogy') return [];
    const url = `${AILOGY_CHAT_URL}/api/admin/provinces`;
    const response = await this.fetchWithAuth(url, { signal });
    return response.json();
  }

  async getCommunes(provinceId: string, signal?: AbortSignal): Promise<any[]> {
    if (this.mode !== 'ailogy') return [];
    const url = `${AILOGY_CHAT_URL}/api/admin/provinces/${provinceId}/communes`;
    const response = await this.fetchWithAuth(url, { signal });
    return response.json();
  }

  async convertAdminName(name: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { name };
    const url = `${AILOGY_CHAT_URL}/api/admin/convert`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
      signal
    });
    return response.json();
  }

  async getAdminHistory(code: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return null;
    const url = `${AILOGY_CHAT_URL}/api/admin/history/${code}`;
    const response = await this.fetchWithAuth(url, { signal });
    return response.json();
  }

  async getCRSOptions(signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return [];
    try {
      const url = `${AILOGY_CHAT_URL}/api/geo/vn2000-crs-options`;
      const response = await this.fetchWithAuth(url, { signal, timeout: 5000 });
      if (!response.ok) return [];
      return response.json();
    } catch (err) {
      console.warn("[APIClient] Failed to get CRS options:", err);
      return [];
    }
  }

  /**
   * AI Inference Advanced (AILOGY Only)
   */
  async classifyDocument(text: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') throw new Error("Classification is only available in AILOGY mode");
    const url = `${AILOGY_CHANDRA_URL}/classify`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal
    });
    return response.json();
  }

  async rerank(query: string, documents: string[], topK: number = 5, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return documents.slice(0, topK);
    const url = `${AILOGY_CHANDRA_URL}/rerank`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, documents, top_k: topK }),
      signal,
      timeout: 10000, 
    });
    return response.json();
  }

  async rerankV1(query: string, documents: string[], topK: number = 5, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return documents.slice(0, topK);
    const url = `${AILOGY_CHANDRA_URL}/v1/rerank`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, documents, top_k: topK }),
      signal
    });
    return response.json();
  }

  async rerankV2(query: string, documents: string[], topK: number = 5, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return documents.slice(0, topK);
    const url = `${AILOGY_CHANDRA_URL}/v2/rerank`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, documents, top_k: topK }),
      signal
    });
    return response.json();
  }

  async getEmbeddings(text: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') throw new Error("Embeddings API is only available in AILOGY mode");
    const url = `${AILOGY_CHANDRA_URL}/v1/embeddings`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: text }),
      signal
    });
    return response.json();
  }

  async scoreSimilarity(text1: string, text2: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { score: 0.5 };
    const url = `${AILOGY_CHANDRA_URL}/v1/score`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text1, text2 }),
      signal
    });
    return response.json();
  }

  async scoreSimilarityStandard(text1: string, text2: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { score: 0.5 };
    const url = `${AILOGY_CHANDRA_URL}/score`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text1, text2 }),
      signal
    });
    return response.json();
  }

  /**
   * AI Inference Specialists (Pooling & Completions)
   */
  async pooling(payload: any, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return null;
    const url = `${AILOGY_CHANDRA_URL}/pooling`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
      timeout: 30000, // Polling/Pooling can take longer if handling IO processors
    });
    return response.json();
  }

  async getCompletions(prompt: string, params: any = {}, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { text: "" };
    const url = `${AILOGY_CHANDRA_URL}/v1/completions`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, ...params }),
      signal
    });
    return response.json();
  }

  async initChatResponse(payload: any, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return null;
    const url = `${AILOGY_CHANDRA_URL}/v1/responses`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal
    });
    return response.json();
  }

  /**
   * Audio & Transcription (AILOGY Only)
   */
  async transcribeAudio(file: File, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') throw new Error("Audio transcription is only available in AILOGY mode");
    const formData = new FormData();
    formData.append('file', file);

    const url = `${AILOGY_CHANDRA_URL}/v1/audio/transcriptions`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      body: formData,
      signal,
      timeout: 30000, // 30s for audio
    });
    return response.json();
  }

  async translateAudio(file: File, targetLang: string = "vi", signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') throw new Error("Audio translation is only available in AILOGY mode");
    const formData = new FormData();
    formData.append('file', file);
    formData.append('target_language', targetLang);

    const url = `${AILOGY_CHANDRA_URL}/v1/audio/translations`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      body: formData,
      signal,
      timeout: 30000, // 30s for audio
    });
    return response.json();
  }

  /**
   * Stateful Agent Responses (AILOGY Only)
   */
  async getChatResponse(id: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') throw new Error("Stateful responses are only available in AILOGY mode");
    const url = `${AILOGY_CHANDRA_URL}/v1/responses/${id}`;
    const response = await this.fetchWithAuth(url, { signal });
    return response.json();
  }

  async cancelChatResponse(id: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') throw new Error("Response cancellation is only available in AILOGY mode");
    const url = `${AILOGY_CHANDRA_URL}/v1/responses/${id}/cancel`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      signal
    });
    return response.json();
  }

  /**
   * Tokenizer (AILOGY Only)
   */
  async tokenize(text: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { tokens: [] };
    const url = `${AILOGY_CHANDRA_URL}/tokenize`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal
    });
    return response.json();
  }

  async detokenize(tokens: number[], signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { text: "" };
    const url = `${AILOGY_CHANDRA_URL}/detokenize`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tokens }),
      signal
    });
    return response.json();
  }

  /**
   * Infrastructure & Scaling (System)
   */
  async getSystemLoad(signal?: AbortSignal): Promise<any> {
    const url = this.mode === 'ailogy'
      ? `${AILOGY_CHANDRA_URL}/load`
      : `${this.baseURL}/bff/predict/stats`; // Placeholder for Veritas stats
    try {
      const response = await this.fetchWithAuth(url, { signal });
      if (!response.ok) return { cpu: 0, gpu: 0, memory: 0, queue: 0 };
      return response.json();
    } catch (err) {
      console.warn("[APIClient] Failed to get system load:", err);
      return { cpu: 0, gpu: 0, memory: 0, queue: 0 };
    }
  }

  async getModels(signal?: AbortSignal): Promise<any> {
    const url = this.mode === 'ailogy'
      ? `${AILOGY_CHANDRA_URL}/v1/models`
      : `${this.baseURL}/bff/predict/models`;
    try {
      const response = await this.fetchWithAuth(url, { signal });
      if (!response.ok) return [];
      return response.json();
    } catch (err) {
      console.warn("[APIClient] Failed to get models:", err);
      return [];
    }
  }

  async scaleElastic(signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { status: 'denied' };
    const url = `${AILOGY_CHANDRA_URL}/scale_elastic_ep`;
    const response = await this.fetchWithAuth(url, { method: 'POST', signal });
    return response.json();
  }

  async checkScalingStatus(signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { status: 'n/a' };
    const url = `${AILOGY_CHANDRA_URL}/is_scaling_elastic_ep`;
    const response = await this.fetchWithAuth(url, { method: 'POST', signal });
    return response.json();
  }

  async getPing(signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { status: 'ok' };
    const url = `${AILOGY_CHANDRA_URL}/ping`;
    const response = await this.fetchWithAuth(url, { signal });
    return response.json();
  }

  async invocations(payload: any, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') throw new Error("SageMaker invocations only in AILOGY mode");
    const url = `${AILOGY_CHANDRA_URL}/invocations`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
      timeout: 30000, // 30s for SageMaker
    });
    return response.json();
  }

  async getVersion(signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') return { version: '0.1.0' };
    try {
      const url = `${AILOGY_CHANDRA_URL}/version`;
      const response = await this.fetchWithAuth(url, { signal, timeout: 5000 });
      if (!response.ok) return { version: '0.0.0-down' };
      return response.json();
    } catch (err) {
      console.warn("[APIClient] Failed to get version:", err);
      return { version: '0.0.0-error' };
    }
  }

  /**
   * Send received extraction data back to server for debug comparison
   */
  async logFrontendDebug(data: any): Promise<void> {
    try {
      const url = `${this.baseURL}/bff/predict/debug/log-frontend`;
      await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.getAuthHeader()
        },
        body: JSON.stringify({ data }),
        credentials: 'include',
      });
    } catch (err) {
      console.warn('[APIClient] Debug logging failed:', err);
    }
  }

  /**
   * Section III.5: Prediction History & Management (BFF)
   */
  async getPredictionHistory(params: { page?: number; limit?: number } = {}): Promise<any> {
    const query = new URLSearchParams();
    if (params.page) query.append('page', params.page.toString());
    if (params.limit) query.append('limit', params.limit.toString());
    const queryString = query.toString();
    return this.request<any>(`/bff/predict/history${queryString ? `?${queryString}` : ''}`);
  }

  async getPredictionHistoryById(id: string): Promise<any> {
    return this.request<any>(`/bff/predict/history/${id}`);
  }

  async updatePredictionHistory(id: string, extracted_data: any): Promise<any> {
    return this.request<any>(`/bff/predict/history/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ extracted_data }),
    });
  }

  async getLatestHistoryByMedia(mediaId: string) {
    return this.request(`/bff/predict/history/media/${mediaId}`);
  }

  async deletePredictionHistory(id: string): Promise<any> {
    return this.request<any>(`/bff/predict/history/${id}`, { method: 'DELETE' });
  }

  /**
   * Tiền xử lý ảnh (Denoise, Binarize, etc.) via BFF
   */
  async preprocessImage(file: File, options: any = {}): Promise<any> {
    const formData = new FormData();
    formData.append('file', file);
    Object.keys(options).forEach(key => {
      if (options[key] !== undefined) {
        formData.append(key, String(options[key]));
      }
    });
    
    const url = `${this.baseURL}/bff/predict/preprocess-image`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      body: formData,
    });
    
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || error.message || `Preprocess error: ${response.status}`);
    }
    
    return response.json();
  }

  /**
   * Chat with Document via BFF
   */
  async vlmExtractJson(
    file: File,
    prompt: string,
    signal?: AbortSignal
  ): Promise<any> {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('prompt', prompt);

    return this.request<any>('/bff/predict/vlm/extract-json', {
      method: 'POST',
      body: formData,
      signal,
    });
  }

  async chat(
    message: string,
    historyId: string,
    signal?: AbortSignal
  ): Promise<schemas.ChatResponse> {
    if (this.mode === 'ailogy') {
      // Use Chandra direct for standard conversational AI
      return this.chatWithAI(message, signal);
    }

    // Default Veritas BFF Path
    const data = await this.request<schemas.ChatResponse>(
      `/bff/predict/chat/${historyId}`,
      {
        method: 'POST',
        body: JSON.stringify({ message }),
        signal,
        timeout: 60000, // 60s for chat
      }
    );
    return data;
  }

  /**
   * Get Chat History for a Document
   */
  async getChatHistory(
    historyId: string,
    signal?: AbortSignal
  ): Promise<{ history: any[] }> {
    return this.request<{ history: any[] }>(
      `/bff/predict/chat/${historyId}/history`,
      {
        method: 'GET',
        signal,
      }
    );
  }

  /**
   * AI Assistant via Chandra (Inference)
   */
  async chatWithAI(
    message: string,
    signal?: AbortSignal
  ): Promise<any> {
    const url = `${AILOGY_CHANDRA_URL}/v1/chat/completions`;

    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: message }],
        model: 'chandra-v1', // or whatever model is default
        stream: false
      }),
      signal,
      timeout: 60000, // 60s for chat
    });

    if (!response.ok) {
      throw new Error(`Chandra Chat failed: ${response.status}`);
    }

    const data = await response.json();
    return {
      success: true,
      message: data.choices?.[0]?.message?.content || '',
      conversationId: 'chandra-session'
    };
  }

  /**
   * Document Comparison via BFF
   */
  async compare(
    fileA: File,
    fileB: File,
    signal?: AbortSignal
  ): Promise<schemas.CompareResponse> {
    const formData = new FormData();
    formData.append('file_a', fileA);
    formData.append('file_b', fileB);

    const url = `${this.baseURL}/bff/predict/compare`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      body: formData,
      signal,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || errorData.message || `Compare error: ${response.status}`);
    }

    const data = await response.json();
    return schemas.CompareResponseSchema.parse(data);
  }

  /**
   * Metrics and Audit Logs
   */
  async getMetrics(signal?: AbortSignal): Promise<any> {
    try {
      if (this.mode === 'ailogy') {
        if (!AILOGY_CHANDRA_URL) {
          return {
            success: true,
            mode: 'ailogy',
            metrics: {
              documentsProcessed: 0,
              totalTokensUsed: 0,
              averageProcessingTime: 0,
              successRate: 100,
              commonDocumentTypes: { "Địa chính": 1 }
            }
          };
        }
        const url = `${AILOGY_CHANDRA_URL}/metrics`;
        // Chandra metrics returns Prometheus format (Plain Text), not JSON.
        // We return a fallback object to keep the UI stable.
        const response = await this.fetchWithAuth(url, { signal, timeout: 5000, credentials: 'omit' });
        if (!response.ok) throw new Error("Failed to fetch AILOGY metrics");
        
        // Skip JSON parsing as the endpoint returns Prometheus text (# HELP...)
        return {
          success: true,
          mode: 'ailogy',
          metrics: {
            documentsProcessed: 0,
            totalTokensUsed: 0,
            averageProcessingTime: 0,
            successRate: 100,
            commonDocumentTypes: { "Địa chính": 1 }
          }
        };
      }

      // Veritas BFF Metrics
      const data = await this.request<schemas.MetricsResponse>(
        '/bff/predict/metrics',
        { signal }
      );
      return schemas.MetricsResponseSchema.parse(data);
    } catch (err) {
      console.warn('[APIClient] Metrics fetch failed (normal if server is down):', err);
      return {
        success: false,
        metrics: {
          documentsProcessed: 0,
          totalTokensUsed: 0,
          averageProcessingTime: 0,
          successRate: 0,
          commonDocumentTypes: {}
        }
      };
    }
  }

  async getAuditLogs(
    limit: number = 50,
    offset: number = 0,
    signal?: AbortSignal
  ): Promise<any> {
    if (this.mode === 'ailogy') return []; // AILOGY audit not yet standardized
    return this.request<any>(
      `/analytics/audit?limit=${limit}&offset=${offset}`,
      { signal }
    );
  }

  async evaluateFieldMapping(
    payload: {
      predicted: unknown;
      expected?: unknown;
      root_key?: string;
      profile?: 'redbook_soft' | 'all_exact';
    },
    signal?: AbortSignal
  ): Promise<schemas.FieldEvalResponse> {
    const data = await this.request<schemas.FieldEvalResponse>(
      '/bff/predict/field-eval/evaluate',
      {
        method: 'POST',
        body: JSON.stringify(payload),
        signal,
        timeout: 30000,
      }
    );
    return schemas.FieldEvalResponseSchema.parse(data);
  }

  async getFieldEvalSample(rootKey?: string, signal?: AbortSignal): Promise<schemas.FieldEvalSampleResponse> {
    const query = rootKey ? `?root_key=${encodeURIComponent(rootKey)}` : '';
    const data = await this.request<schemas.FieldEvalSampleResponse>(
      `/bff/predict/field-eval/sample${query}`,
      { signal, timeout: 10000 }
    );
    return schemas.FieldEvalSampleResponseSchema.parse(data);
  }

  async getFieldEvalGroundTruthIndex(signal?: AbortSignal): Promise<schemas.FieldEvalGroundTruthIndexResponse> {
    const data = await this.request<schemas.FieldEvalGroundTruthIndexResponse>(
      '/bff/predict/field-eval/ground-truth',
      { signal, timeout: 10000 }
    );
    return schemas.FieldEvalGroundTruthIndexResponseSchema.parse(data);
  }

  async getFieldEvalGroundTruth(sampleId: string, signal?: AbortSignal): Promise<schemas.FieldEvalGroundTruthResponse> {
    const data = await this.request<schemas.FieldEvalGroundTruthResponse>(
      `/bff/predict/field-eval/ground-truth/${encodeURIComponent(sampleId)}`,
      { signal, timeout: 10000 }
    );
    return schemas.FieldEvalGroundTruthResponseSchema.parse(data);
  }

  async getPredictionByPointId(pointId: string, signal?: AbortSignal): Promise<any> {
    return this.request<any>(
      `/bff/predict/point/${pointId}`,
      { signal }
    );
  }

  async convertAddress(address: string, docType: string = 'OTHER', signal?: AbortSignal): Promise<any> {
    if (!address) {
      return { status: 'error', original_address: address, converted_address: null };
    }

    return this.request<any>('/bff/predict/convert-address', {
      method: 'POST',
      body: JSON.stringify({
        address,
        doc_type: docType,
      }),
      signal,
    });
  }

  /**
   * Search Documents (RAG) via AILOGY Backend
   */
  async search(
    query: string,
    params: { page?: number; limit?: number; filters?: any } = {},
    signal?: AbortSignal
  ): Promise<any> {
    if (this.mode === 'ailogy') {
      const url = `${AILOGY_CHAT_URL}/api/search`;
      const response = await this.fetchWithAuth(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          page: params.page || 1,
          limit: params.limit || 20,
          filters: params.filters || null,
        }),
        signal,
      });

      if (!response.ok) {
        throw new Error(`Search API error: ${response.status}`);
      }

      return response.json();
    }

    // Default Veritas Search (placeholder or fallback)
    console.warn("[APIClient] Search called in Veritas mode. Fallback to basic media search.");
    return this.getMedias({ search: query }, signal);
  }

  /**
   * Section IV: Chat-Search Sessions (Hội thoại AI)
   */
  async listSessions(signal?: AbortSignal): Promise<any[]> {
    if (!AILOGY_CHAT_URL) return [];
    try {
      const url = `${AILOGY_CHAT_URL}/api/v1/sessions`;
      const response = await this.fetchWithAuth(url, { signal });
      if (!response.ok) return [];
      return response.json();
    } catch (err) {
      console.error("[APIClient] Failed to list sessions:", err);
      return [];
    }
  }

  async createSession(signal?: AbortSignal): Promise<any> {
    if (!AILOGY_CHAT_URL) return null;
    const url = `${AILOGY_CHAT_URL}/api/v1/sessions`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal
    });
    if (!response.ok) throw new Error("Failed to create session");
    return response.json();
  }

  async getSessionMessages(sessionId: string, signal?: AbortSignal): Promise<any[]> {
    if (!AILOGY_CHAT_URL) return [];
    try {
      const url = `${AILOGY_CHAT_URL}/api/v1/sessions/${sessionId}/messages`;
      const response = await this.fetchWithAuth(url, { signal });
      if (!response.ok) return [];
      return response.json();
    } catch (err) {
      console.error(`[APIClient] Failed to get messages for session ${sessionId}:`, err);
      return [];
    }
  }

  async deleteSession(sessionId: string, signal?: AbortSignal): Promise<void> {
    if (!AILOGY_CHAT_URL) return;
    const url = `${AILOGY_CHAT_URL}/api/v1/sessions/${sessionId}`;
    const response = await this.fetchWithAuth(url, {
      method: 'DELETE',
      signal
    });
    if (!response.ok) throw new Error("Failed to delete session");
  }

  /**
   * Gửi câu hỏi truy vấn dữ liệu hồ sơ đất đai
   */
  async query(
    query: string,
    sessionId?: string,
    options: {
      user_id?: string | null;
      document_id?: string | null;
      document_ids?: string[] | null;
    } = {},
    signal?: AbortSignal
  ): Promise<any> {
    if (!AILOGY_CHAT_URL) {
      return { success: false, message: "AILOGY chat backend is not configured" };
    }

    const url = `${AILOGY_CHAT_URL}/api/v1/query`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        session_id: sessionId || null,
        user_id: options.user_id || null,
        document_id: options.document_id || null,
        document_ids: options.document_ids || null,
      }),
      signal
    });
    if (!response.ok) throw new Error(`Query failed: ${response.status}`);
    return response.json();
  }

  /**
   * Media Management
   */
  async getMedias(
    params: { page?: number; limit?: number; directory_id?: string; search?: string } = {},
    signal?: AbortSignal
  ): Promise<schemas.PaginatedMediaResponse> {
    const query = new URLSearchParams();
    if (params.page) query.append('page', params.page.toString());
    if (params.limit) query.append('limit', params.limit.toString());
    if (params.directory_id) query.append('directory_id', params.directory_id);
    if (params.search) query.append('search', params.search);

    const queryString = query.toString();
    const url = `/medias${queryString ? `?${queryString}` : ''}`;

    const data = await this.request<schemas.PaginatedMediaResponse>(url, { signal });
    return schemas.PaginatedMediaResponseSchema.parse(data);
  }

  /**
   * AILOGY Specific Document APIs
   */
  async getDocument(docId: string, signal?: AbortSignal, _forceFresh?: boolean): Promise<any> {
    const url = this.mode === 'ailogy'
      ? `${AILOGY_CHAT_URL}/api/documents/${docId}`
      : `${this.baseURL}/medias/${docId}`; // Fallback or Veritas equivalent

    try {
      const response = await this.fetchWithAuth(url, { signal });
      if (!response.ok) return null;
      return response.json();
    } catch (err) {
      console.warn(`[APIClient] Failed to get document ${docId}:`, err);
      return null;
    }
  }

  async getDocumentStatus(docId: string, signal?: AbortSignal): Promise<any> {
    if (this.mode === 'ailogy') {
      try {
        const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/status`;
        const response = await this.fetchWithAuth(url, { signal });
        if (!response.ok) return { status: 'failed', progress: 0 };
        return response.json();
      } catch (err) {
        console.warn(`[APIClient] Failed to get document status ${docId}:`, err);
        return { status: 'unknown', progress: 0 };
      }
    }
    return { status: 'completed' }; // Veritas documents are usually processed synchronously or handled via media status
  }

  async getOcrText(docId: string, signal?: AbortSignal): Promise<any> {
    if (this.mode === 'ailogy') {
      try {
        const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/ocr-text`;
        const response = await this.fetchWithAuth(url, { signal });
        if (!response.ok) return { text: "" };
        return response.json();
      } catch (err) {
        console.warn(`[APIClient] Failed to get OCR text for ${docId}:`, err);
        return { text: "" };
      }
    }
    return { text: "OCR Text fallback for Veritas Media" };
  }

  async getPageCount(docId: string, signal?: AbortSignal): Promise<any> {
    if (this.mode === 'ailogy') {
      try {
        const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/pages/count`;
        const response = await this.fetchWithAuth(url, { signal });
        if (!response.ok) return { count: 0 };
        return response.json();
      } catch (err) {
        console.warn(`[APIClient] Failed to get page count for ${docId}:`, err);
        return { count: 0 };
      }
    }
    return { count: 1 };
  }

  getPageImageUrl(docId: string, pageNum: number): string {
    if (this.mode === 'ailogy') {
      return `${AILOGY_CHAT_URL}/api/documents/${docId}/pages/${pageNum}`;
    }
    return `${this.baseURL}/medias/${docId}/file?inline=true`;
  }

  async getPageImageBlob(
    docId: string,
    pageNum: number,
    signal?: AbortSignal,
    timeout: number = 10000
  ): Promise<string> {
    const url = this.getPageImageUrl(docId, pageNum);
    const response = await this.fetchWithAuth(url, { signal, timeout });
    if (!response.ok) {
      throw new Error(`Failed to fetch page image: ${response.status}`);
    }

    const blob = await response.blob();
    return window.URL.createObjectURL(blob);
  }

  async getStructuredResult(docId: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') {
      return null;
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/structured-result`;
    const response = await this.fetchWithAuth(url, { signal });
    if (!response.ok) {
      return null;
    }
    return response.json();
  }

  async getCanonicalRecord(docId: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') {
      return null;
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/canonical-record`;
    const response = await this.fetchWithAuth(url, { signal });
    if (!response.ok) {
      return null;
    }
    return response.json();
  }

  async updateCanonicalRecord(docId: string, payload: any, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') {
      throw new Error('Canonical record update is only available in AILOGY mode');
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/canonical-record`;
    const response = await this.fetchWithAuth(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    if (!response.ok) {
      throw new Error(`Canonical record update failed: ${response.status}`);
    }
    return response.json();
  }

  async getHandwritingReview(docId: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') {
      return null;
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/handwriting-review`;
    const response = await this.fetchWithAuth(url, { signal });
    if (!response.ok) {
      return null;
    }
    return response.json();
  }

  async getOcrPages(docId: string, timeout: number = 10000, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') {
      return null;
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/ocr-pages`;
    const response = await this.fetchWithAuth(url, { signal, timeout });
    if (!response.ok) {
      return null;
    }
    return response.json();
  }

  async updateReviewStatus(docId: string, status: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') {
      throw new Error('Review status update is only available in AILOGY mode');
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/review-status`;
    const response = await this.fetchWithAuth(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
      signal,
    });
    if (!response.ok) {
      throw new Error(`Review status update failed: ${response.status}`);
    }
    return response.json();
  }

  async listRecentDocuments(limit: number = 8, signal?: AbortSignal): Promise<any[]> {
    if (this.mode === 'ailogy') {
      if (!AILOGY_CHAT_URL) return [];
      try {
        const url = `${AILOGY_CHAT_URL}/api/documents/recent?limit=${limit}`;
        const response = await this.fetchWithAuth(url, { signal });
        if (!response.ok) return [];
        return response.json();
      } catch (err) {
        console.warn("[APIClient] Failed to list recent documents:", err);
        return [];
      }
    }

    // Veritas Fallback
    const medias = await this.getMedias({ limit }, signal);
    return medias.data;
  }

  async getCanonicalAuditGrid(docId: string, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') {
      return { rows: [], fields: [], message: 'Canonical audit grid is only available in AILOGY mode' };
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/canonical-audit-grid`;
    const response = await this.fetchWithAuth(url, { signal });
    if (!response.ok) {
      throw new Error(`Canonical audit grid failed: ${response.status}`);
    }
    return response.json();
  }

  async exportCanonicalRecordsExcel(docIds: string[], signal?: AbortSignal): Promise<void> {
    if (this.mode !== 'ailogy') {
      throw new Error('Canonical Excel export is only available in AILOGY mode');
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/canonical-records.xlsx`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doc_ids: docIds, document_ids: docIds }),
      signal,
      timeout: 30000,
    });

    if (!response.ok) {
      throw new Error(`Excel export failed: ${response.status}`);
    }

    const blob = await response.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = docIds.length === 1
      ? `canonical-record-${docIds[0]}.xlsx`
      : `canonical-records-${docIds.length}-documents.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
  }

  async downloadCanonicalRecordExcel(docId: string, signal?: AbortSignal): Promise<void> {
    return this.exportCanonicalRecordsExcel([docId], signal);
  }

  async downloadCanonicalRecordsExcel(docIds: string[], signal?: AbortSignal): Promise<void> {
    return this.exportCanonicalRecordsExcel(docIds, signal);
  }

  async downloadHsqComponentsZip(docId: string, signal?: AbortSignal): Promise<void> {
    if (this.mode !== 'ailogy') {
      throw new Error('HSQ component export is only available in AILOGY mode');
    }

    const url = `${AILOGY_CHAT_URL}/api/documents/${docId}/components.zip`;
    const response = await this.fetchWithAuth(url, { signal, timeout: 30000 });
    if (!response.ok) {
      throw new Error(`HSQ components export failed: ${response.status}`);
    }

    const blob = await response.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `hsq-components-${docId}.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
  }

  async exportPL03(payload: any, signal?: AbortSignal): Promise<any> {
    if (this.mode !== 'ailogy') {
      throw new Error('PL03 export is only available in AILOGY mode');
    }

    const url = `${AILOGY_CHAT_URL}/api/export/pl03`;
    const response = await this.fetchWithAuth(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
      timeout: 30000,
    });
    if (!response.ok) {
      throw new Error(`PL03 export failed: ${response.status}`);
    }
    return response.json().catch(() => null);
  }

  /**
   * Authentication Helpers
   */
  async login(credentials: any): Promise<any> {
    if (this.mode === 'ailogy') {
      const url = `${AILOGY_CHAT_URL}/api/auth/login`;

      // AILOGY uses form-data / x-www-form-urlencoded for login
      const params = new URLSearchParams();
      params.append('username', credentials.username || credentials.email);
      params.append('password', credentials.password);

      const response = await fetch(url, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json'
        },
        body: params.toString(),
      });

      if (!response.ok) {
        throw new Error(`Login failed: ${response.status}`);
      }

      const data = await response.json();
      if (data.access_token) {
        localStorage.setItem('accessToken', data.access_token);
      }
      return data;
    }

    // Veritas BFF Path
    const data = await this.request<any>('/bff/user/login', {
      method: 'POST',
      body: JSON.stringify(credentials)
    });
    if (data.accessToken) {
      localStorage.setItem('accessToken', data.accessToken);
    }
    return data;
  }

  async register(data: any): Promise<any> {
    if (this.mode === 'ailogy') {
      const url = `${AILOGY_CHAT_URL}/api/auth/register`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: data.username,
          password: data.password,
          role: data.role || 'user'
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.message || `Registration failed: ${response.status}`);
      }
      return response.json();
    }

    return this.request<any>('/bff/user/register', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async verifyOTP(email: string, otp: string): Promise<any> {
    return this.request<any>('/bff/user/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ email, otp })
    });
  }

  async forgotPassword(email: string): Promise<any> {
    return this.request<any>('/bff/user/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email })
    });
  }

  async resetPassword(data: any): Promise<any> {
    return this.request<any>('/bff/user/reset-password', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  async logout(): Promise<void> {
    localStorage.removeItem('accessToken');
    if (this.mode === 'ailogy') return; // AILOGY logout is often pure client-side token removal
    await this.request<any>('/bff/user/logout', { method: 'POST' }).catch(() => { });
  }

  async refreshToken(): Promise<any> {
    const newToken = await this.refreshTokens();
    return { accessToken: newToken };
  }

  async getProfile(): Promise<any> {
    if (this.mode === 'ailogy') {
      const url = `${AILOGY_CHAT_URL}/api/auth/me`;
      // We don't want to log a loud error in the console if 'me' 404s, as it's common in this mode
      const response = await fetch(url, {
        headers: this.getAuthHeader(),
        credentials: 'omit'
      }).catch(() => null);
      
      if (response && response.ok) return response.json();

      // Fallback: If 'me' doesn't exist, we just trust the token if present
      const token = localStorage.getItem('accessToken');
      if (token) {
        return { username: 'Ailogy User', role: 'user' };
      }
      return null;
    }
    return this.request<any>('/bff/user/profile');
  }

  // Health check
  async health(): Promise<any> {
    if (this.mode === 'ailogy') {
      const url = `${AILOGY_CHAT_URL}/health`;
      const response = await this.fetchWithAuth(url, { signal: AbortSignal.timeout(2000) });
      return response.json();
    }
    // Veritas BFF Health
    return this.request<{ status: string; version: string }>('/bff/predict/config');
  }

  async readyz(): Promise<any> {
    if (this.mode !== 'ailogy') return { status: 'ready' };
    const url = `${AILOGY_CHAT_URL}/readyz`;
    const response = await this.fetchWithAuth(url, { signal: AbortSignal.timeout(2000) });
    return response.json();
  }

  /**
   * Log critical frontend errors to the backend terminal
   */
  async logRemote(
    level: 'INFO' | 'WARN' | 'ERROR',
    message: string,
    context?: any
  ): Promise<void> {
    // 1. Basic circuit breaker to avoid spamming a dead backend
    if (typeof window !== 'undefined' && (window as any).__backend_is_down) {
      return;
    }

    try {
      // 2. Prepare context: serialize error objects to strings to ensure they reach the backend
      const sanitizedContext = context ? JSON.parse(JSON.stringify(context, (key, value) => {
        if (value instanceof Error) {
          return {
            message: value.message,
            stack: value.stack,
            name: value.name
          };
        }
        return value;
      })) : undefined;

      const url = `${this.baseURL}/bff/predict/log`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...this.getAuthHeader()
        },
        body: JSON.stringify({
          level,
          message,
          context: sanitizedContext,
          url: typeof window !== 'undefined' ? window.location.href : 'SSR'
        }),
        credentials: 'include',
        // Add a short timeout to logging requests
        signal: AbortSignal.timeout(2000),
      });

      if (!response.ok && response.status !== 401 && response.status !== 403) {
        console.warn(`[APIClient] Remote logging failed with status ${response.status}`);
      }
    } catch (err) {
      // If logging fails due to network, mark backend as probably down for this session
      if (err instanceof Error && (err.name === 'AbortError' || err.message.includes('fetch'))) {
        if (typeof window !== 'undefined') {
          (window as any).__backend_is_down = true;
          // Reset after 1 minute
          setTimeout(() => { (window as any).__backend_is_down = false; }, 60000);
        }
      }
      console.warn('[APIClient] Remote logging failed (server likely down):', err);
    }
  }

  /**
   * Tải xuống tài liệu (Download document via filename)
   */
  public async downloadDocument(filename: string): Promise<void> {
    const safeName = filename.split(/[/\\]/).pop()?.trim() || filename.trim();
    if (!safeName) return;

    const encodedName = encodeURIComponent(safeName);
    const urls = [
      ...(this.mode !== 'ailogy' ? [`${this.baseURL}/documents/download/${encodedName}`] : []),
      ...(AILOGY_CHAT_URL
        ? [
            `${AILOGY_CHAT_URL}/api/documents/download/${encodedName}`,
            `${AILOGY_CHAT_URL}/api/v1/actions/download/${encodedName}`,
          ]
        : []),
    ];

    for (const url of urls) {
      try {
        const response = await this.fetchWithAuth(url, { method: 'GET' });
        if (!response.ok) {
          const body = await response.text().catch(() => '');
          console.warn(`[APIClient] Download endpoint failed (${response.status}) for ${url}`, body);
          continue;
        }

        const blob = await response.blob();
        if (blob.size === 0) {
          console.warn(`[APIClient] Download endpoint returned an empty file for ${url}`);
          continue;
        }

        const downloadUrl = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.setAttribute('download', safeName);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(downloadUrl);
        return;
      } catch (err) {
        console.warn(`[APIClient] Download attempt failed for ${url}:`, err);
      }
    }

    console.warn(`[APIClient] Could not download citation file "${safeName}". Backend did not return a valid file.`);
  }
}

// logger placeholder
const logger = { warn: (msg: string) => console.warn(msg) };

// Export singleton instance
export const apiClient = new APIClient();

// Export class for testing
export { APIClient };
