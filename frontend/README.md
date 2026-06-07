# Veritas - Document Intelligence Platform

Professional document extraction, analysis, and comparison frontend built with Next.js 16, React 19, and TypeScript.

## Features

### Extract
Advanced OCR document extraction with multiple engine options (Tesseract, Paddle, EasyOCR) for extracting structured data from documents with confidence scoring and validation flags.

### Chat
VLM-powered conversational interface for asking questions about documents with configurable parameters (temperature, top-p, top-k) and conversation context management.

### Compare
Side-by-side document comparison with similarity scoring, difference highlighting, and severity categorization for document validation workflows.

### Audit
Real-time system metrics and activity logs including document processing statistics, token usage, success rates, and common document type analysis.

## Tech Stack

- **Framework**: Next.js 16 with React 19
- **Language**: TypeScript
- **Styling**: Tailwind CSS 4 + shadcn/ui components
- **API Client**: Custom type-safe client with Zod validation
- **i18n**: English & Vietnamese support with client-side switching
- **Theme**: Professional dark/light mode with CSS variables
- **State Management**: Custom hooks with localStorage persistence

## Color System

**Light Mode:**
- Background: `#f8f9fb`
- Foreground: `#0f172a`
- Accent: `#06b6d4` (cyan)
- Secondary: `#e2e8f0`

**Dark Mode:**
- Background: `#0a0e27`
- Foreground: `#f1f5f9`
- Accent: `#06b6d4` (cyan)
- Secondary: `#1e293b`

## Setup

### Prerequisites
- Node.js 18+ (pnpm is the default package manager)
- Running Veritas backend API

### Installation

```bash
# Install dependencies
pnpm install

# Create environment configuration
cp .env.example .env.local

# Update .env.local with your backend API URL
# NEXT_PUBLIC_API_URL=http://localhost:8000/api
```

### Development

```bash
# Start development server
pnpm dev

# Open in browser
# http://localhost:3000
```

### Production Build

```bash
# Build for production
pnpm build

# Start production server
pnpm start
```

## Project Structure

```
├── app/
│   ├── layout.tsx           # Root layout with providers
│   ├── page.tsx             # Main dashboard page
│   └── globals.css          # Global styles with CSS variables
├── components/
│   ├── layout/
│   │   ├── navbar.tsx       # Top navigation with theme/language toggles
│   │   └── tab-nav.tsx      # Tab-based feature navigation
│   ├── features/
│   │   ├── extract-tab.tsx  # Document extraction component
│   │   ├── chat-tab.tsx     # VLM chat component
│   │   ├── compare-tab.tsx  # Document comparison component
│   │   └── audit-tab.tsx    # Metrics and audit component
│   ├── ui/                  # shadcn/ui components
│   └── providers.tsx        # Client providers (theme, hydration)
├── hooks/
│   ├── use-i18n.ts          # i18n hook for translations
│   └── use-theme.ts         # Theme toggle hook
├── lib/
│   ├── api/
│   │   ├── client.ts        # Type-safe API client
│   │   └── schemas.ts       # Zod validation schemas
│   └── i18n/
│       └── config.ts        # i18n configuration and translations
└── public/                  # Static assets
```

## API Integration

The frontend communicates with the Veritas backend API. Configure the base URL via `NEXT_PUBLIC_API_URL` environment variable.

### API Endpoints Used

- `POST /api/document/extract` - Extract text from documents
- `POST /api/vlm/chat` - Chat with VLM model
- `POST /api/compare/documents` - Compare two documents
- `GET /api/metrics/summary` - Get system metrics
- `GET /api/metrics/logs` - Get audit logs
- `GET /api/health` - Health check

### Type Safety

All API requests and responses are validated using Zod schemas defined in `lib/api/schemas.ts`. This ensures type safety and runtime validation.

## Internationalization

The application supports English and Vietnamese with client-side language switching via the navbar dropdown.

**Adding new translations:**
1. Edit `lib/i18n/config.ts`
2. Add your key-value pairs to the `translations` object for each locale
3. Use `useI18n()` hook in components: `const { t } = useI18n(); t('your.key')`

## Theme System

Dark/light mode is controlled via CSS variables in `app/globals.css` and managed by the `useTheme()` hook.

**Customizing colors:**
1. Edit CSS variables in `app/globals.css`
2. Update both `:root` (light) and `.dark` (dark) sections
3. All components automatically adapt to theme changes

## Error Handling

All features include comprehensive error handling with user-friendly error messages displayed in error cards. API errors are caught and displayed with retry options where applicable.

## Performance Considerations

- Lazy loading of components
- Request cancellation support via AbortController
- Optimized re-renders with proper dependency arrays
- Minimal bundle size through tree-shaking

## Browser Support

- Chrome/Edge: Latest
- Firefox: Latest
- Safari: Latest
- Requires JavaScript enabled

## Contributing

When adding new features:
1. Create components in appropriate feature folder
2. Add i18n translations to `lib/i18n/config.ts`
3. Use existing hooks and API client patterns
4. Follow the established component structure

## License

© 2024 Veritas. All rights reserved.
