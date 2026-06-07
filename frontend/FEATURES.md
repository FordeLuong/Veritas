# Veritas Features Documentation

## Overview

Veritas is a professional document intelligence platform with four core features:
1. **Extract** - OCR-based document extraction
2. **Chat** - AI-powered VLM conversations
3. **Compare** - Document comparison and analysis
4. **Audit** - System metrics and audit logs

---

## 1. Extract Feature

### Purpose
Extract and analyze structured data from document images using advanced OCR engines.

### Key Capabilities

- **Multiple OCR Engines**
  - Tesseract: Fast, lightweight, good for standard documents
  - Paddle: High accuracy, supports multiple languages
  - EasyOCR: Balanced performance and accuracy

- **Smart Document Classification**
  - Automatic document type detection (invoice, receipt, identity, contract, other)
  - Confidence scoring (0-100%)
  - Trust score indicating data reliability

- **Validation & Quality Assurance**
  - Validation flags for common issues
  - Confidence metrics for extracted fields
  - Raw text output for verification

- **Structured Data Extraction**
  - Extracts key-value pairs from documents
  - Handles complex layouts
  - Maintains formatting information

### User Flow

1. Select OCR engine (Tesseract, Paddle, EasyOCR)
2. Upload document (PDF, PNG, JPG, TIFF, BMP)
3. System processes and validates
4. View extracted data with quality metrics
5. Review validation flags and confidence scores

### Technical Details

- Supports file sizes up to 50MB (configurable)
- Async processing with progress indication
- Request cancellation support
- Error handling with retry capability

### API Integration

```typescript
await apiClient.extract(file, 'paddle');
// Returns: { success, data, processingTime, error }
```

---

## 2. Chat Feature

### Purpose
Interactive conversation about document content using Vision Language Models.

### Key Capabilities

- **Multi-turn Conversations**
  - Maintains conversation history
  - Context-aware responses
  - Session management

- **Document Context**
  - Optional file context for relevance
  - Extracts insights from documents
  - Answers questions about document content

- **Configurable Parameters**
  - **Temperature** (0-1): Controls randomness
    - 0.0 = deterministic, focused
    - 0.7 = balanced
    - 1.0 = creative, diverse
  - **Top P** (0-1): Nucleus sampling for diversity
  - **Top K** (1-100): Limits token choices

- **Token Usage Tracking**
  - Shows prompt/completion token counts
  - Helps monitor API costs
  - Performance metrics

### User Flow

1. Configure VLM parameters (optional)
2. Optionally paste document context
3. Ask questions in natural language
4. View AI responses in chat interface
5. Continue conversation with follow-ups

### Technical Details

- Real-time streaming responses
- Automatic session ID management
- Request timeout: 5 minutes
- Maximum context: 8000 tokens (configurable)

### API Integration

```typescript
await apiClient.chat({
  message: 'What is the total amount?',
  fileContext: documentContent,
  params: { temperature: 0.7, topP: 0.9, topK: 40 }
});
// Returns: { success, message, conversationId, tokensUsed }
```

---

## 3. Compare Feature

### Purpose
Analyze differences and similarities between two documents.

### Key Capabilities

- **Document Comparison**
  - Field-by-field comparison
  - Similarity scoring (0-100%)
  - Difference highlighting

- **Severity Assessment**
  - **High**: Critical differences (e.g., amounts, dates)
  - **Medium**: Important but not critical
  - **Low**: Minor differences (e.g., formatting)

- **Visual Comparison**
  - HTML-formatted diff view
  - Side-by-side display
  - Color-coded changes

- **Validation Use Cases**
  - Verify document authenticity
  - Detect fraudulent alterations
  - Track document versions
  - Quality assurance workflows

### User Flow

1. Paste content of first document
2. Paste content of second document
3. Click Compare
4. View similarity score and differences
5. Review severity levels and HTML diff

### Technical Details

- Handles large documents (up to 100KB)
- Proprietary diff algorithm
- Millisecond response times
- Memory-efficient processing

### API Integration

```typescript
await apiClient.compare(
  { id: 'doc1', content: content1 },
  { id: 'doc2', content: content2 }
);
// Returns: { success, result { similarities, differences, htmlDiff } }
```

---

## 4. Audit Feature

### Purpose
Monitor system performance, track usage, and review activity logs.

### Key Capabilities

- **System Metrics**
  - Documents processed: Total count
  - Tokens used: Total API token consumption
  - Average processing time: Performance indicator
  - Success rate: System reliability metric
  - Common document types: Usage patterns

- **Activity Logs**
  - Timestamp: When action occurred
  - Action: What was performed
  - Status: Success/error/pending
  - User ID: Who performed action (if applicable)
  - Details: Additional context

- **Real-time Updates**
  - Refresh metrics on demand
  - Automatic log pagination
  - Latest 50 logs by default

- **Performance Monitoring**
  - Identify bottlenecks
  - Track API usage patterns
  - Monitor success rates
  - Optimize document routing

### User Flow

1. Open Audit tab
2. View system metrics (auto-refreshed)
3. Scroll through activity logs
4. Click refresh for latest data
5. Analyze trends and patterns

### Technical Details

- Metrics cached for 1 minute
- Logs limited to 50 per page
- Real-time update support
- Efficient pagination

### API Integration

```typescript
await apiClient.getMetrics();
// Returns metrics and recent logs

await apiClient.getAuditLogs(limit, offset);
// Returns paginated logs
```

---

## UI/UX Features

### Theme System
- **Light Mode**: Professional white with dark text
- **Dark Mode**: Deep navy (#0a0e27) for reduced eye strain
- Persistent theme preference
- System preference detection

### Internationalization
- **English**: Full English interface
- **Vietnamese (Tiếng Việt)**: Complete Vietnamese translations
- Client-side language switching
- Persistent language preference
- No page reload required

### Responsive Design
- Mobile-first approach
- Tablet optimization
- Desktop full-featured view
- Touch-friendly on mobile
- Adjusts to screen size

### Accessibility
- Semantic HTML elements
- ARIA labels for interactive components
- Keyboard navigation support
- Screen reader friendly
- High contrast ratios

### Error Handling
- User-friendly error messages
- Error cards with icons
- Retry buttons where applicable
- Request cancellation support
- Network error detection

---

## Performance Optimizations

### Client-side
- Component code splitting
- Lazy loading of features
- Minimal re-renders with hooks
- Request cancellation
- Memory-efficient data structures

### API Layer
- Type-safe with Zod validation
- Single API client instance
- Connection reuse
- Automatic cleanup
- Error recovery

### UI/UX
- Optimistic updates
- Loading states
- Progress indicators
- Smooth animations
- Efficient rendering

---

## Security Features

### Data Handling
- No sensitive data storage
- Client-side processing
- Secure API communication (HTTPS)
- Request validation
- Response validation

### API Client
- Type-safe requests prevent injection
- Zod schema validation
- Error boundary protection
- CORS compliance

### Theme & Language
- LocalStorage for preferences only
- No personal data collection
- Browser-native APIs

---

## Extension Points

### Adding New Features

1. **Create component** in `components/features/`
2. **Define API schema** in `lib/api/schemas.ts`
3. **Add API method** in `lib/api/client.ts`
4. **Add translations** in `lib/i18n/config.ts`
5. **Add tab** in `TabNav` component

### Custom Components

Leverage existing shadcn/ui components:
- Button, Input, Textarea for forms
- Card for containers
- Dialog for modals
- Tabs for navigation
- Badge, Alert for feedback

### State Management

- Use React hooks for local state
- `useI18n()` for translations
- `useTheme()` for theme
- Custom hooks for API calls

---

## Troubleshooting

### Extract Not Working
- Verify backend is running
- Check file format is supported
- Ensure file size < 50MB
- Try different OCR engine

### Chat Slow
- Check network latency
- Reduce context size
- Lower token limit
- Check backend performance

### Compare Issues
- Verify content is valid
- Check for special characters
- Try smaller documents
- Clear browser cache

### Audit Logs Empty
- System needs activity first
- Check backend logging
- Verify permissions
- Try refreshing

---

## Best Practices

### Extract Feature
- Start with Tesseract for speed
- Use Paddle for complex documents
- Validate trust scores before processing
- Review validation flags

### Chat Feature
- Provide clear context for better answers
- Start with lower temperature (0.5-0.7)
- Use for document questions, not general chat
- Monitor token usage for costs

### Compare Feature
- Use for version control
- Verify high-severity differences
- Review HTML diff for details
- Compare similar document types

### Audit Feature
- Monitor success rate regularly
- Track common document types
- Identify processing bottlenecks
- Plan capacity based on trends

---

## Future Enhancements

Planned features:
- Batch document processing
- Advanced document classification
- Custom OCR model training
- Real-time collaboration
- Document storage & history
- Advanced analytics
- API usage analytics
- Scheduled reports
- Webhook integrations
- Custom themes
