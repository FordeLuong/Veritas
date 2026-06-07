# Veritas Hooks Architecture

## Overview

The hooks architecture is designed for **maximum scalability** and **easy service integration**. Each API service, data management operation, and side effect is isolated in its own hook, making it simple to add new services or modify existing ones without touching UI components.

## Core Hooks

### 1. `useDocumentExtract` - Document Processing
**Location:** `/hooks/use-document-extract.ts`

Handles OCR extraction from images and PDFs.

```typescript
const { extract, loading, error } = useDocumentExtract({
  engine: 'easyocr', // 'easyocr' | 'paddle' | 'tesseract'
  refine: true,
  apiUrl: 'http://localhost:8000/api/v1'
});

const doc = await extract(file);
// Returns: ExtractedDocument | null
```

**Returned Document:**
```typescript
interface ExtractedDocument {
  id: string;
  name: string;
  extractedText: string;
  confidence: number;
  documentType: string;
  metadata: Record<string, any>;
  uploadedAt: Date;
}
```

**Adding a New OCR Engine:**
1. Update `ExtractOptions` type to include new engine name
2. Modify API call in `extract()` to use new engine parameter
3. That's it - no component changes needed

---

### 2. `useDocumentChat` - AI Q&A with Documents
**Location:** `/hooks/use-document-chat.ts`

Handles VLM-powered chat interactions with document context.

```typescript
const { chat, loading, error } = useDocumentChat({
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  apiUrl: 'http://localhost:8000/api/v1'
});

const response = await chat(
  message,      // User's question
  documentId,   // Document ID
  extractedText,// Document context
  history       // Previous messages for context
);
```

**Adding a New AI Model:**
1. Extend `ChatOptions` with new model parameter
2. Add model selection to API request in `chat()`
3. Update i18n if needed
4. No component logic changes required

---

### 3. `useDocuments` - Document Collection Management
**Location:** `/hooks/use-documents.ts`

Manages document list state, selection, and CRUD operations.

```typescript
const {
  documents,           // Array of all documents
  selectedDocument,    // Currently selected document or null
  selectedDocId,       // ID of selected document
  addDocument,         // Add new document
  removeDocument,      // Remove by ID
  updateDocument,      // Update document properties
  selectDocument,      // Select by ID
  clearAll,            // Clear all documents
  hasDocuments,        // Boolean flag
} = useDocuments();
```

**Extending:**
- Add `sortDocuments()` for custom sorting
- Add `searchDocuments()` for filtering
- Add `saveToLocalStorage()` for persistence
- Add `exportDocuments()` for batch operations

---

### 4. `useMessages` - Chat History Management
**Location:** `/hooks/use-messages.ts`

Manages message list, creation, and history operations.

```typescript
const {
  messages,           // Array of all messages
  addMessage,         // Add generic message
  addUserMessage,     // Add user message
  addAssistantMessage,// Add assistant message
  clear,              // Clear all messages
  removeMessage,      // Remove by ID
  updateMessage,      // Update message content
  isEmpty,            // Boolean flag
  count,              // Total message count
} = useMessages();
```

**Extending:**
- Add `exportAsMarkdown()` for saving chats
- Add `saveToDatabase()` for persistence
- Add `loadFromDatabase()` for retrieval
- Add `summarizeMessages()` for context compression

---

### 5. `useI18n` - Internationalization
**Location:** `/hooks/use-i18n.ts` + `/lib/i18n/context.tsx`

Provides translation strings with language switching.

```typescript
const { locale, setLocale, t } = useI18n();

t('document_processed') // Gets translated string
setLocale('vi')         // Switch to Vietnamese
setLocale('en')         // Switch to English
```

---

## Component Usage Pattern

### NotebookChat Component
```typescript
export default function NotebookChat() {
  const { t } = useI18n();
  const { extract } = useDocumentExtract();
  const { chat } = useDocumentChat();
  const { documents, selectedDocument, addDocument } = useDocuments();
  const { messages, addUserMessage, addAssistantMessage } = useMessages();

  // Component only handles:
  // - User interactions (click, input)
  // - Passing data between hooks
  // - Rendering UI

  // NO API calls in component
  // NO state management in component
  // NO business logic in component
}
```

---

## Adding a New Service

### Step 1: Create Hook
Create `/hooks/use-[service].ts`:
```typescript
'use client';
import { useState, useCallback } from 'react';

const DEFAULT_API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';

export function use[Service](options = {}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const yourMethod = useCallback(async (params) => {
    setLoading(true);
    try {
      const response = await fetch(`${options.apiUrl || DEFAULT_API_URL}/[endpoint]`);
      // Process response
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      return null;
    } finally {
      setLoading(false);
    }
  }, [options]);

  return { yourMethod, loading, error };
}
```

### Step 2: Update Component
```typescript
const { yourMethod } = use[Service]();

// Use in component methods
const result = await yourMethod(params);
```

### Step 3: Add i18n Strings
Update `/lib/i18n/config.ts`:
```typescript
'common.new_key': 'English text',
// And in vi object:
'common.new_key': 'Văn bản tiếng Việt',
```

---

## Scaling Strategy

### Adding API Endpoints
1. Create new hook following the pattern
2. Import in NotebookChat
3. No component refactoring needed

### Changing API Provider
1. Update `DEFAULT_API_URL` environment variable
2. Adjust hook API calls if different format
3. All components automatically use new provider

### Adding Authentication
1. Create `useAuth` hook
2. Add auth interceptor in fetch calls
3. Update error handling for 401 responses
4. Components need zero changes

### Adding Caching
1. Create `useDocumentCache` hook
2. Wrap existing hooks or use alongside them
3. Add cache invalidation logic
4. No component changes needed

### Adding Analytics
1. Create `useAnalytics` hook
2. Call tracking methods in existing hooks
3. No component impact

---

## File Structure

```
hooks/
├── use-i18n.ts                 # Language/translation
├── use-theme.ts                # Dark/light mode
├── use-documents.ts            # Document CRUD
├── use-messages.ts             # Chat history
├── use-document-extract.ts     # OCR processing
├── use-document-chat.ts        # AI Q&A
├── [future] use-analytics.ts   # Tracking
├── [future] use-auth.ts        # Authentication
└── [future] use-cache.ts       # Caching layer

lib/
├── api/                         # HTTP utilities
├── i18n/
│   ├── config.ts               # Translation strings
│   └── context.tsx             # i18n provider
└── admin/                      # Admin utilities

components/
├── chat/
│   ├── notebook-chat.tsx       # Main component (uses all hooks)
│   ├── notebook-nav.tsx        # Nav bar
│   └── [other UI components]   # Pure UI (no hooks)
└── ui/                         # Reusable UI components
```

---

## Benefits

✅ **Single Responsibility** - Each hook does one thing  
✅ **Easy Testing** - Hooks can be tested independently  
✅ **Simple Scaling** - Add new services without touching UI  
✅ **Clean Components** - No business logic in components  
✅ **Reusability** - Use same hooks in different components  
✅ **Maintainability** - Changes localized to one file  
✅ **Performance** - Optimized state updates per hook  

---

## Next Steps

This architecture is ready for:
- Adding authentication service
- Adding document persistence
- Adding analytics
- Adding real-time features
- Switching API providers
- Adding caching layers
- Multiple concurrent requests
- Offline support

All without touching UI components.
