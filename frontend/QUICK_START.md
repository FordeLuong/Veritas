# Veritas - Quick Start Guide

## Setup (60 seconds)

```bash
# Install dependencies
pnpm install

# Start development server
pnpm dev

# Open browser to http://localhost:3000
# Auto-redirects to /chat
```

## Project Structure

```
App
├── /chat                    # Main chat interface
├── /admin/login             # Admin login page
├── /admin/dashboard         # Admin dashboard
└── /                        # Home (redirects to /chat)
```

## Common Tasks

### Using i18n

```tsx
import { useI18n } from '@/hooks/use-i18n';

export default function MyComponent() {
  const { t, locale, setLocale } = useI18n();
  
  return (
    <div>
      <p>{t('chat.title')}</p>
      <select value={locale} onChange={(e) => setLocale(e.target.value as any)}>
        <option value="en">English</option>
        <option value="vi">Tiếng Việt</option>
      </select>
    </div>
  );
}
```

### Using Admin Auth

```tsx
import { useAdmin } from '@/lib/admin/context';
import { useRouter } from 'next/navigation';

export default function ProtectedComponent() {
  const { user, logout } = useAdmin();
  const router = useRouter();
  
  if (!user) return <div>Not authenticated</div>;
  
  return (
    <div>
      <p>Welcome, {user.name}</p>
      <button onClick={() => {
        logout();
        router.push('/admin/login');
      }}>Logout</button>
    </div>
  );
}
```

### Using UI Components

```tsx
import { StatCard } from '@/components/ui/stat-card';
import { AlertCard } from '@/components/ui/alert-card';
import { DocumentCard } from '@/components/ui/document-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { Skeleton, CardSkeleton } from '@/components/ui/skeleton';

// StatCard
<StatCard
  icon={BarChart3}
  label="Documents Processed"
  value="24,580"
  change="+12.5%"
  gradient="from-cyan-400/10 to-cyan-400/5"
  iconColor="text-cyan-400"
/>

// AlertCard
<AlertCard
  type="success"
  title="Success"
  message="Operation completed successfully"
  onClose={() => console.log('closed')}
/>

// DocumentCard
<DocumentCard
  name="Invoice_2024.pdf"
  type="pdf"
  size="2.4 MB"
  date="Mar 15, 2024"
  trustScore={98.5}
  onView={() => console.log('view')}
  onDownload={() => console.log('download')}
  onDelete={() => console.log('delete')}
/>

// StatusBadge
<StatusBadge status="active" label="Active" />
<StatusBadge status="processing" label="Processing" />

// Skeleton
<CardSkeleton />
<Skeleton className="h-32 w-full" />
```

### Styling with Theme Colors

```tsx
// Use CSS variables
export default function Component() {
  return (
    <div>
      {/* Use Tailwind classes with theme colors */}
      <div className="bg-gradient-to-r from-cyan-500 to-purple-500">
        Gradient button
      </div>
      
      {/* Use card gradient */}
      <div className="card-gradient p-4 rounded-lg">
        Card with gradient bg
      </div>
      
      {/* Use gradient text */}
      <p className="gradient-text text-2xl font-bold">
        Gradient text heading
      </p>
    </div>
  );
}
```

### Adding New Translations

Edit `/lib/i18n/config.ts`:

```typescript
export const translations: Record<Locale, Record<string, string>> = {
  en: {
    // ... existing translations
    'myfeature.title': 'My Feature Title',
  },
  vi: {
    // ... existing translations
    'myfeature.title': 'Tiêu đề Tính năng Của Tôi',
  },
};
```

Then use: `t('myfeature.title')`

### Responsive Design Pattern

```tsx
// Mobile-first approach
export default function Component() {
  return (
    <div className="p-3 md:p-6">
      <h1 className="text-lg md:text-3xl">Heading</h1>
      
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 md:gap-6">
        {/* Items automatically respond to screen size */}
      </div>
      
      <button className="w-full md:w-auto px-4 py-2 md:px-6 md:py-3">
        Responsive button
      </button>
    </div>
  );
}
```

## Key Files Reference

| File | Purpose |
|------|---------|
| `/lib/i18n/config.ts` | All translations (EN & VI) |
| `/lib/i18n/context.tsx` | i18n provider & context |
| `/lib/admin/context.tsx` | Admin auth & state |
| `/app/globals.css` | Theme colors & gradients |
| `/app/chat/page.tsx` | Chat main interface |
| `/app/admin/dashboard/page.tsx` | Admin panel |
| `/components/chat/*` | Chat components |
| `/components/admin/*` | Admin components |
| `/components/ui/*` | Reusable UI components |

## Color Tokens

```css
/* Accent Colors */
--accent: #00d4ff (cyan)
--accent-secondary: #7c3aed (purple) / #a78bfa (light purple)
--accent-tertiary: #ec4899 (pink) / #f472b6 (light pink)

/* Neutrals */
--background: Gradient (light/dark)
--card: #ffffff (light) / #0f1535 (dark)
--border: #e2e8f0 (light) / #1e293b (dark)

/* Status */
Success: #22c55e
Error: #ef4444
Warning: #f59e0b
Info: #00d4ff
```

## Admin Login Credentials

- Email: `admin@veritas.com`
- Password: `admin123`

(Replace with real auth in production)

## Common Issues

### i18n not updating on language switch
- Make sure you're using `useI18n()` hook in component
- Component must be inside `<I18nProvider>`

### Admin dashboard not accessible
- Check if logged in: visit `/admin/login` first
- Use demo credentials: admin@veritas.com / admin123

### Styling not applying
- Check if Tailwind classes are in `globals.css`
- Verify CSS variables are set in `:root` or `.dark`
- Clear `.next` folder and rebuild

### Mobile layout broken
- Ensure parent has proper height constraints
- Check for `overflow-hidden` on container
- Use responsive prefixes (sm:, md:, lg:)

## Deployment

```bash
# Build for production
pnpm build

# Start production server
pnpm start
```

Deploy to Vercel:
```bash
vercel deploy
```

## Performance Tips

1. Use `<Skeleton>` components while loading
2. Use `cn()` utility for conditional classes
3. Memoize expensive components with `React.memo()`
4. Use `useCallback()` for event handlers in lists
5. Lazy load routes with `dynamic()`

## Next Steps

1. Connect real API endpoints in `/lib/api/client.ts`
2. Add real authentication to admin panel
3. Implement actual document processing
4. Add database integration
5. Set up error tracking (Sentry)
6. Add analytics tracking
7. Configure CI/CD pipeline

---

**Last Updated:** March 2026  
**Version:** 1.0.0
