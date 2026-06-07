# API Integration Guide

This document describes how the Veritas frontend integrates with the backend API and how to extend it.

## Architecture

### Type-Safe API Client

All API communication goes through a centralized client in `lib/api/client.ts` that provides:
- Type-safe requests and responses
- Automatic validation with Zod
- Error handling and abort support
- Request cancellation

### Request Flow

```
Component → useI18n/useTheme → API Client → Backend API → Response → Zod Validation → UI
```

## API Endpoints

### Document Extraction

```typescript
// POST /api/document/extract
const response = await apiClient.extract(
  file,                          // File object
  'tesseract' | 'paddle' | 'easyocr',  // OCR engine
  abortSignal?                  // Optional abort signal
);

// Response Type
type ExtractResponse = {
  success: boolean;
  data?: {
    type: 'invoice' | 'receipt' | 'identity' | 'contract' | 'other';
    trustScore: number;          // 0-100
    validationFlags: string[];
    extractedData: Record<string, unknown>;
    rawText: string;
    confidence: number;          // 0-1
  };
  error?: string;
  processingTime: number;        // milliseconds
};
```

### VLM Chat

```typescript
// POST /api/vlm/chat
const response = await apiClient.chat(
  {
    message: string;             // User message
    fileContext?: string;        // Optional document context
    params: {
      temperature: number;       // 0-1
      topP: number;              // 0-1
      topK: number;              // 1-100
      maxTokens?: number;
    };
    conversationId?: string;     // For multi-turn conversations
  },
  abortSignal?
);

// Response Type
type ChatResponse = {
  success: boolean;
  message?: string;
  conversationId: string;
  error?: string;
  tokensUsed?: {
    prompt: number;
    completion: number;
    total: number;
  };
};
```

### Document Comparison

```typescript
// POST /api/compare/documents
const response = await apiClient.compare(
  {
    id: string;
    content: string;             // Document 1
  },
  {
    id: string;
    content: string;             // Document 2
  },
  abortSignal?
);

// Response Type
type CompareResponse = {
  success: boolean;
  result?: {
    doc1Id: string;
    doc2Id: string;
    differences: Array<{
      field: string;
      value1: unknown;
      value2: unknown;
      severity: 'low' | 'medium' | 'high';
    }>;
    similarityScore: number;     // 0-100
    htmlDiff: string;            // HTML formatted diff
  };
  error?: string;
};
```

### Metrics & Audit

```typescript
// GET /api/metrics/summary
const response = await apiClient.getMetrics(abortSignal?);

// Response Type
type MetricsResponse = {
  success: boolean;
  metrics?: {
    documentsProcessed: number;
    totalTokensUsed: number;
    averageProcessingTime: number;  // milliseconds
    successRate: number;            // 0-100
    commonDocumentTypes: Record<string, number>;
  };
  recentLogs?: Array<{
    id: string;
    timestamp: Date;
    action: string;
    userId?: string;
    details: Record<string, unknown>;
    status: 'success' | 'error' | 'pending';
  }>;
  error?: string;
};

// GET /api/metrics/logs?limit=50&offset=0
const response = await apiClient.getAuditLogs(limit, offset, abortSignal?);
```

## Adding New Endpoints

### Step 1: Define Zod Schema

Edit `lib/api/schemas.ts`:

```typescript
export const MyEndpointRequestSchema = z.object({
  field1: z.string(),
  field2: z.number(),
});

export const MyEndpointResponseSchema = z.object({
  success: z.boolean(),
  data: z.any().optional(),
  error: z.string().optional(),
});

export type MyEndpointRequest = z.infer<typeof MyEndpointRequestSchema>;
export type MyEndpointResponse = z.infer<typeof MyEndpointResponseSchema>;
```

### Step 2: Add API Client Method

Edit `lib/api/client.ts`:

```typescript
async myEndpoint(
  request: schemas.MyEndpointRequest,
  signal?: AbortSignal
): Promise<schemas.MyEndpointResponse> {
  const data = await this.request<schemas.MyEndpointResponse>(
    '/my/endpoint',
    {
      method: 'POST',
      body: JSON.stringify(schemas.MyEndpointRequestSchema.parse(request)),
      signal,
    }
  );
  return schemas.MyEndpointResponseSchema.parse(data);
}
```

### Step 3: Use in Component

```typescript
import { apiClient } from '@/lib/api/client';

export function MyComponent() {
  const handleClick = async () => {
    try {
      const response = await apiClient.myEndpoint({
        field1: 'value',
        field2: 123,
      });
      
      if (response.success) {
        // Handle success
      }
    } catch (error) {
      // Handle error
    }
  };
}
```

## Error Handling

All API methods throw errors on network failures. Catch and handle appropriately:

```typescript
try {
  const response = await apiClient.extract(file, 'tesseract');
} catch (error) {
  if (error instanceof Error) {
    if (error.name === 'AbortError') {
      console.log('Request cancelled');
    } else {
      console.error('API Error:', error.message);
    }
  }
}
```

## Request Cancellation

Use AbortController for cancellable requests:

```typescript
const controller = new AbortController();

// Make request
const promise = apiClient.extract(file, 'tesseract', controller.signal);

// Cancel if needed
button.addEventListener('click', () => {
  controller.abort();
});

try {
  await promise;
} catch (error) {
  if (error?.name === 'AbortError') {
    console.log('Cancelled by user');
  }
}
```

## Backend Requirements

### Expected Response Format

All endpoints must return JSON with this base structure:

```json
{
  "success": boolean,
  "data": {},        // optional
  "error": "string"  // optional, only if success=false
}
```

### CORS Headers Required

```
Access-Control-Allow-Origin: http://localhost:3000
Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS
Access-Control-Allow-Headers: Content-Type, Authorization
```

### Error Responses

Send appropriate HTTP status codes:
- 200: Success
- 400: Bad Request
- 401: Unauthorized
- 404: Not Found
- 500: Server Error

Error response:
```json
{
  "success": false,
  "error": "Descriptive error message"
}
```

## Performance Considerations

### Request Timeouts

Currently, requests have browser default timeout (~2 minutes). To add custom timeout:

```typescript
private async request<T>(
  endpoint: string,
  options: RequestInit & RequestConfig = {}
): Promise<T> {
  const timeoutId = setTimeout(
    () => abortController.abort(),
    30000  // 30 second timeout
  );

  try {
    const response = await fetch(url, {
      signal: abortController.signal,
      ...options,
    });
    // ...
  } finally {
    clearTimeout(timeoutId);
  }
}
```

### Batch Operations

For processing multiple documents, consider:
1. Batch endpoint on backend
2. Client-side queuing with rate limiting
3. WebSocket for real-time updates

### Caching

Current implementation doesn't cache. To add SWR caching:

```bash
pnpm add swr
```

```typescript
import useSWR from 'swr';

export function useMetrics() {
  const { data, error, isLoading } = useSWR(
    '/api/metrics',
    () => apiClient.getMetrics()
  );
  return { data, error, isLoading };
}
```

## Security

### API Authentication

If backend requires authentication:

1. Add token to API client
2. Update request headers

```typescript
private async request<T>(endpoint: string, options = {}) {
  const token = localStorage.getItem('auth_token');
  const headers = {
    'Authorization': `Bearer ${token}`,
    ...options.headers,
  };
  // ...
}
```

### Sensitive Data

Never log or expose:
- Authentication tokens
- API keys
- Personal information
- Raw file contents in errors

## Testing

Mock API responses for testing:

```typescript
// __mocks__/api/client.ts
export const apiClient = {
  extract: jest.fn().mockResolvedValue({
    success: true,
    data: { /* mock data */ },
  }),
  chat: jest.fn(),
  // ...
};
```

## Debugging

Enable API logging:

```typescript
// In lib/api/client.ts
private async request<T>(endpoint: string, options = {}) {
  console.log('[API]', options.method || 'GET', endpoint);
  
  try {
    const response = await fetch(url, options);
    console.log('[API Response]', response.status, endpoint);
    // ...
  } catch (error) {
    console.error('[API Error]', endpoint, error);
    throw error;
  }
}
```

Use browser DevTools Network tab to inspect actual requests and responses.
