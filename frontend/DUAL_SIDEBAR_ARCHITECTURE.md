# Dual-Sidebar Architecture Guide

## Overview

Veritas now features an intelligent dual-sidebar architecture that integrates all API endpoints into a unified, professional interface. The system uses smart routing to automatically present the right tools and display results in context.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    NotebookNav (Top)                         │
├─────────────────────────────────────────────────────────────┤
│               │                          │                   │
│  LeftSidebar  │   Main Chat Area        │  RightSidebar    │
│  (Tools)      │   (Messages + Input)    │  (Results)       │
│               │                          │                   │
│ • Extract     │  [Message Threads]      │  • Extracted Data│
│ • Chat        │  [Upload / Input]       │  • Validation    │
│ • Compare     │                          │  • Compare Diff  │
│ • Validate    │                          │  • Chat Responses│
│ • Metrics     │                          │  • Metrics       │
│ • Settings    │                          │  • Audit Logs    │
│               │                          │                   │
└─────────────────────────────────────────────────────────────┘
```

## Components

### Left Sidebar (`left-sidebar.tsx`)

Organized tool panel with 4 main sections:

1. **Extract & Validate**
   - OCR Extraction (with document count badge)
   - JSON Extraction
   - Validate Data (checks integrity & math)

2. **Smart Chat**
   - VLM Chat (ask questions)
   - Compare Documents

3. **Analysis**
   - System Metrics
   - Audit Trail

4. **Configuration**
   - OCR Settings
   - VLM Settings

Features:
- Collapsible sections for better organization
- Quick access to all features
- Document count indicator
- Active tool highlighting

### Main Chat Area

- **Document Tabs**: Switch between uploaded documents
- **Message Thread**: Conversation history
- **Upload/Input**: File upload + text input
- **Auto-scroll**: Follows latest message

### Right Sidebar (`right-sidebar.tsx`)

Context-aware results display:

- **OCR Results**: Document type, confidence score, extracted text with copy button
- **Validation**: Trust score, flags with severity levels, summary
- **Compare**: Similarity score, HTML diff preview
- **Chat**: AI responses with copy functionality
- **Metrics**: System performance KPIs
- **Export**: Download results as needed

## Hooks Integration

### Core Hooks

1. **`useDocumentExtract`** - OCR processing
   ```typescript
   const { extract } = useDocumentExtract();
   const doc = await extract(file);
   ```

2. **`useDocumentChat`** - VLM conversations
   ```typescript
   const { chat } = useDocumentChat();
   const response = await chat(prompt, docId, text, history);
   ```

3. **`useDocumentValidate`** - Data validation
   ```typescript
   const { validate } = useDocumentValidate();
   const result = await validate(docType, data, confidence);
   ```

4. **`useDocumentCompare`** - Document comparison
   ```typescript
   const { compare } = useDocumentCompare();
   const result = await compare(fileA, fileB);
   ```

5. **`useDocuments`** - Document management
   ```typescript
   const { documents, selectedDocument, addDocument, selectDocument } = useDocuments();
   ```

6. **`useMessages`** - Chat history
   ```typescript
   const { messages, addUserMessage, addAssistantMessage } = useMessages();
   ```

7. **`useSystemMetrics`** - Performance monitoring (auto-refreshes every 30s)
   ```typescript
   const { metrics, loading, refetch } = useSystemMetrics();
   ```

8. **`useSystemSettings`** - Configuration retrieval
   ```typescript
   const { settings, loading } = useSystemSettings();
   ```

## API Endpoints Integrated

| Endpoint | Hook | Tool | Purpose |
|----------|------|------|---------|
| `/document/extract` | useDocumentExtract | OCR Extraction | Extract text with confidence |
| `/document/validate` | useDocumentValidate | Validate | Check integrity & math |
| `/vlm/chat` | useDocumentChat | VLM Chat | Ask questions about docs |
| `/document/compare` | useDocumentCompare | Compare | Find differences |
| `/metrics` | useSystemMetrics | Metrics | System performance |
| `/settings` | useSystemSettings | Settings | Configuration |

## Smart Tool Routing

The system automatically routes based on selected tool:

```typescript
// User clicks "Validate Data"
↓
// System auto-triggers validation
↓
// Results display in right sidebar
↓
// Flags and summary show in context
```

## Usage Examples

### Basic Document Processing Flow

```typescript
1. User uploads document
   ↓
2. Left sidebar shows "OCR Extraction" available
   ↓
3. Click "OCR Extraction" tool
   ↓
4. Right sidebar shows extracted data, confidence, type
   ↓
5. Click "Validate Data"
   ↓
6. Right sidebar updates with validation flags
```

### Chat with Document

```typescript
1. Document selected (tab highlight)
   ↓
2. Type message in input
   ↓
3. Click Send or press Enter
   ↓
4. Left sidebar highlights "VLM Chat"
   ↓
5. Right sidebar shows AI response
   ↓
6. Can copy response or continue conversation
```

### Compare Documents

```typescript
1. Upload first document
   ↓
2. Click "Compare Documents" in left sidebar
   ↓
3. Upload second document via file input
   ↓
4. Right sidebar shows similarity % and diff preview
```

## Scaling Guide

### Add New Tool

1. Create hook in `/hooks/use-[feature].ts`
2. Add tool button to `left-sidebar.tsx` sections
3. Add result display to `right-sidebar.tsx`
4. Wire in `notebook-unified.tsx` handler
5. Update translations in `lib/i18n/config.ts`

### Add New API Service

1. Create hook following pattern:
   ```typescript
   export function useNewService() {
     const [result, setResult] = useState(null);
     const [loading, setLoading] = useState(false);
     
     const perform = async (params) => {
       setLoading(true);
       try {
         const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/endpoint`, {
           method: 'POST',
           body: JSON.stringify(params),
         });
         const data = await response.json();
         setResult(data);
         return data;
       } finally {
         setLoading(false);
       }
     };
     
     return { perform, loading, result };
   }
   ```

2. Integrate in `notebook-unified.tsx`
3. Connect UI handler
4. Add result display in right sidebar

### Customize Sidebars

Edit sidebar components directly:
- Add/remove tool categories
- Reorganize sections
- Change styling/colors
- Add badges or indicators

All changes automatically reflect in the main interface without touching core logic.

## Keyboard Shortcuts (Future Enhancement)

Planned shortcuts to add:
- `Cmd+K` - Quick tool search
- `Cmd+U` - Upload document
- `Cmd+E` - Extract
- `Cmd+V` - Validate
- `Cmd+C` - Compare

## Performance Optimization

- Metrics auto-refresh: 30 seconds
- Lazy loading for large extracted texts
- Copy-to-clipboard feedback
- Export results as JSON/PDF (future)

## Mobile Responsiveness

- Left sidebar: Collapsible drawer on mobile
- Main area: Full width on small screens
- Right sidebar: Hidden on mobile, tap to reveal
- Touch-friendly buttons (44x44px minimum)

## Security Considerations

- All API calls through centralized endpoint
- Environment variable for base URL
- No sensitive data in localStorage
- Validation on client + server
