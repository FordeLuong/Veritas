# Development Guide

Quick reference for developing with Veritas frontend.

## Project Structure

```
veritas/
├── app/
│   ├── layout.tsx              # Root layout with metadata
│   ├── page.tsx                # Main dashboard page
│   └── globals.css             # Global styles + CSS variables
├── components/
│   ├── layout/
│   │   ├── navbar.tsx          # Header with theme/language toggle
│   │   └── tab-nav.tsx         # Tab navigation
│   ├── features/
│   │   ├── extract-tab.tsx     # Document extraction UI
│   │   ├── chat-tab.tsx        # VLM chat UI
│   │   ├── compare-tab.tsx     # Document comparison UI
│   │   └── audit-tab.tsx       # Metrics & logs UI
│   ├── ui/                     # shadcn/ui components
│   └── providers.tsx           # Client context providers
├── hooks/
│   ├── use-i18n.ts             # i18n hook
│   └── use-theme.ts            # Theme hook
├── lib/
│   ├── api/
│   │   ├── client.ts           # API client wrapper
│   │   └── schemas.ts          # Zod validation schemas
│   └── i18n/
│       └── config.ts           # i18n configuration
├── public/                     # Static assets
├── .env.example                # Environment template
├── README.md                   # Project overview
├── DEPLOYMENT.md               # Deployment guide
├── API_INTEGRATION.md          # API documentation
├── FEATURES.md                 # Feature documentation
└── DEVELOPMENT.md              # This file
```

## Getting Started

```bash
# Install dependencies
pnpm install

# Set up environment
cp .env.example .env.local
# Update NEXT_PUBLIC_API_URL

# Start dev server
pnpm dev

# Open http://localhost:3000
```

## Common Tasks

### Add New Feature Component

1. Create component in `components/features/`
```typescript
// components/features/my-feature.tsx
'use client';

import { useI18n } from '@/hooks/use-i18n';

export function MyFeatureTab() {
  const { t, mounted } = useI18n();
  if (!mounted) return null;
  
  return <div>{t('my.feature.title')}</div>;
}
```

2. Add to `app/page.tsx` in `renderTabContent()`

3. Add translations to `lib/i18n/config.ts`

### Add New API Endpoint

1. Define schema in `lib/api/schemas.ts`
```typescript
export const MyRequestSchema = z.object({ /* ... */ });
export const MyResponseSchema = z.object({ /* ... */ });
export type MyRequest = z.infer<typeof MyRequestSchema>;
export type MyResponse = z.infer<typeof MyResponseSchema>;
```

2. Add method to `lib/api/client.ts`
```typescript
async myEndpoint(req: schemas.MyRequest) {
  const data = await this.request<schemas.MyResponse>(
    '/my/endpoint',
    { method: 'POST', body: JSON.stringify(req) }
  );
  return schemas.MyResponseSchema.parse(data);
}
```

3. Use in component
```typescript
const response = await apiClient.myEndpoint(request);
```

### Add New Translations

1. Edit `lib/i18n/config.ts`
2. Add key-value pairs to both `en` and `vi` objects
3. Use in component: `const { t } = useI18n(); t('my.key')`

### Customize Colors

1. Edit `app/globals.css`
2. Update CSS variables in `:root` and `.dark` sections
3. Test in both light and dark modes

## Hooks

### useI18n()
```typescript
const { t, locale, setLocale, mounted } = useI18n();

t('key')                   // Get translation
setLocale('vi')            // Change language
mounted                    // Hydration check
```

### useTheme()
```typescript
const { theme, setTheme, toggleTheme, mounted } = useTheme();

toggleTheme()              // Switch light/dark
setTheme('dark')           // Set theme
theme === 'dark'           // Check current theme
mounted                    // Hydration check
```

## API Client

### Basic Usage
```typescript
import { apiClient } from '@/lib/api/client';

// Extract documents
const result = await apiClient.extract(file, 'paddle');

// Chat with VLM
const response = await apiClient.chat({
  message: 'Hello',
  params: { temperature: 0.7, topP: 0.9, topK: 40 }
});

// Compare documents
const comparison = await apiClient.compare(
  { id: 'd1', content: content1 },
  { id: 'd2', content: content2 }
);

// Get metrics
const metrics = await apiClient.getMetrics();

// Get audit logs
const logs = await apiClient.getAuditLogs(50, 0);
```

### Request Cancellation
```typescript
const controller = new AbortController();
const promise = apiClient.extract(file, 'paddle', controller.signal);

// Later, cancel:
controller.abort();

// Handle cancellation:
try {
  await promise;
} catch (err) {
  if (err?.name === 'AbortError') {
    console.log('Cancelled');
  }
}
```

## UI Components

### From shadcn/ui

```typescript
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { Slider } from '@/components/ui/slider';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
```

### Icons

Use Lucide icons:
```typescript
import { FileText, MessageSquare, Moon, Sun, Globe } from 'lucide-react';

<FileText className="h-5 w-5" />
```

## Styling

### Tailwind Classes

Preferred patterns:
```typescript
// Flexbox
<div className="flex items-center justify-between gap-4">

// Grid
<div className="grid grid-cols-3 gap-4">

// Responsive
<div className="text-sm md:text-base lg:text-lg">

// Dark mode
<div className="bg-white dark:bg-slate-900">

// States
<button className="hover:bg-accent disabled:opacity-50">
```

### CSS Variables

Use design tokens:
```typescript
<div className="bg-card text-card-foreground border-border">
<button className="bg-primary text-primary-foreground">
<span className="text-accent">Highlight</span>
```

## Type Safety

### API Responses

Always use types from schemas:
```typescript
import type { ExtractResponse } from '@/lib/api/schemas';

const response: ExtractResponse = await apiClient.extract(...);

if (response.success && response.data) {
  // response.data is typed
}
```

### Component Props

Define prop interfaces:
```typescript
interface TabProps {
  value: 'extract' | 'chat' | 'compare' | 'audit';
  onChange: (value: TabValue) => void;
}

export function MyTab({ value, onChange }: TabProps) {
  // ...
}
```

## Error Handling

### Try-Catch Pattern
```typescript
try {
  const response = await apiClient.extract(file, 'paddle');
  if (!response.success) {
    setError(response.error);
  }
} catch (err) {
  if (err instanceof Error) {
    setError(err.message);
  }
}
```

### Loading State
```typescript
const [loading, setLoading] = useState(false);
const [error, setError] = useState<string | null>(null);

const handleSubmit = async () => {
  try {
    setLoading(true);
    setError(null);
    const response = await apiClient.extract(...);
  } catch (err) {
    setError(err?.message);
  } finally {
    setLoading(false);
  }
};
```

## Testing

### Mock API Client

```typescript
// __mocks__/api/client.ts
export const apiClient = {
  extract: jest.fn(),
  chat: jest.fn(),
  compare: jest.fn(),
  getMetrics: jest.fn(),
};

// In tests:
import { apiClient } from '@/lib/api/client';

jest.mock('@/lib/api/client');

test('calls extract', () => {
  (apiClient.extract as jest.Mock).mockResolvedValue({
    success: true,
    data: { /* mock */ }
  });
  
  // Run test
});
```

## Debugging

### Console Logging

```typescript
console.log('[v0] Component rendered:', props);
console.log('[v0] API Response:', response);
console.log('[v0] Error:', error);
```

### DevTools
- Network tab: Inspect API requests
- React DevTools: Check component state
- Application: Check localStorage
- Console: View errors and logs

### Environment Variables

```typescript
// Check in browser console
console.log('API URL:', process.env.NEXT_PUBLIC_API_URL);
```

## Performance Tips

1. **Lazy Load Components**
```typescript
const CompareTab = dynamic(() => import('@/components/features/compare-tab'));
```

2. **Memoize Callbacks**
```typescript
const handleChange = useCallback((value) => {
  setData(value);
}, []);
```

3. **Debounce Inputs**
```typescript
import { useCallback } from 'react';

const debouncedSearch = useCallback(
  debounce((term) => search(term), 300),
  []
);
```

4. **Request Cancellation**
```typescript
const abortRef = useRef<AbortController>();

useEffect(() => {
  return () => abortRef.current?.abort();
}, []);
```

## Deployment Checklist

- [ ] Environment variables configured
- [ ] API endpoint verified
- [ ] Theme colors reviewed
- [ ] Translations complete
- [ ] Error handling tested
- [ ] Mobile responsive tested
- [ ] Dark mode tested
- [ ] All features functional
- [ ] No console errors
- [ ] Build succeeds

## Useful Commands

```bash
# Development
pnpm dev              # Start dev server
pnpm build            # Build for production
pnpm start            # Start production server
pnpm lint             # Run linter

# Package management
pnpm add <package>    # Add dependency
pnpm remove <package> # Remove dependency
pnpm update           # Update dependencies

# Useful utilities
pnpm exec next lint   # Check linting
pnpm exec next build  # Dry build
```

## Resources

- Next.js: https://nextjs.org/docs
- React: https://react.dev
- Tailwind: https://tailwindcss.com
- shadcn/ui: https://ui.shadcn.com
- TypeScript: https://www.typescriptlang.org
- Zod: https://zod.dev

## Support

- Check README.md for project overview
- See API_INTEGRATION.md for API docs
- Review FEATURES.md for feature details
- Check DEPLOYMENT.md for deployment help
