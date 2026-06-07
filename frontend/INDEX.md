# Veritas - Complete Documentation Index

Welcome to Veritas! This is your complete guide to understanding, developing, and deploying the Veritas Document Intelligence Platform.

## Quick Navigation

### Getting Started (Start Here!)
- **[QUICK_START.md](./QUICK_START.md)** - 60-second setup and common tasks
- **[README.md](./README.md)** - Project overview and installation

### Understanding the Architecture
- **[IMPLEMENTATION_SUMMARY.md](./IMPLEMENTATION_SUMMARY.md)** - Complete feature breakdown and architecture
- **[COMPONENTS_GUIDE.md](./COMPONENTS_GUIDE.md)** - UI components reference with examples
- **[API_INTEGRATION.md](./API_INTEGRATION.md)** - API client setup and endpoints

### Development & Deployment
- **[DEVELOPMENT.md](./DEVELOPMENT.md)** - Development guidelines and patterns
- **[DEPLOYMENT.md](./DEPLOYMENT.md)** - Deployment to Vercel, Docker, etc.
- **[TROUBLESHOOTING.md](./TROUBLESHOOTING.md)** - Common issues and solutions

### Features Guide
- **[FEATURES.md](./FEATURES.md)** - Detailed feature documentation

---

## System Overview

### What is Veritas?

Veritas is a professional document intelligence platform that helps users:
- Extract text from documents using advanced OCR engines
- Analyze documents with AI assistance
- Compare multiple documents side-by-side
- Track system performance and usage metrics
- Manage users and permissions (admin panel)

### Architecture Highlights

**Frontend:** Next.js 16 + React 19 + TypeScript  
**Styling:** Tailwind CSS 4 + Custom gradient system  
**State Management:** React Context (i18n, auth)  
**Deployment:** Vercel, Docker, Traditional servers  

**Key Features:**
- Unified chat interface (no tab switching)
- Admin dashboard with analytics
- Mobile-responsive design
- i18n support (English & Vietnamese)
- Vibrant gradient UI with dark/light modes
- Collapsible sidebar navigation
- Sliding processor panels for Extract/Compare
- Document preview panel

---

## Project Structure

```
veritas/
├── /app                        # Next.js app directory
│   ├── page.tsx               # Home (redirects to /chat)
│   ├── layout.tsx             # Root layout with metadata
│   ├── globals.css            # Theme colors & gradients
│   ├── /chat                  # Chat interface routes
│   │   ├── page.tsx           # Main chat page
│   │   └── layout.tsx         # Chat layout
│   └── /admin                 # Admin dashboard routes
│       ├── /login             # Login page
│       ├── /dashboard         # Main dashboard
│       └── layout.tsx         # Protected layout
│
├── /components                # React components
│   ├── /chat                  # Chat components
│   ├── /admin                 # Admin components
│   ├── /ui                    # Reusable UI components
│   ├── /layout                # Layout components (legacy)
│   ├── /features              # Feature tabs (legacy)
│   └── providers.tsx          # Root providers
│
├── /lib                       # Utilities and config
│   ├── /i18n                  # Internationalization
│   ├── /admin                 # Admin auth context
│   ├── /api                   # API client
│   └── utils.ts               # Helper functions
│
├── /hooks                     # React hooks
│   ├── use-i18n.ts            # i18n hook
│   ├── use-theme.ts           # Theme hook
│   └── use-mobile.tsx         # Mobile detection
│
├── /public                    # Static assets
│
├── /scripts                   # Build scripts
│
└── /docs (this documentation)
    ├── INDEX.md              # This file
    ├── QUICK_START.md        # Quick start guide
    ├── IMPLEMENTATION_SUMMARY.md
    ├── COMPONENTS_GUIDE.md
    ├── API_INTEGRATION.md
    ├── FEATURES.md
    ├── DEVELOPMENT.md
    ├── DEPLOYMENT.md
    ├── TROUBLESHOOTING.md
    ├── PROJECT_SUMMARY.md
    └── README.md
```

---

## Key Concepts

### Unified Chat Interface
Instead of navigating between tabs, everything flows through the chat:
- **Main chat area** - Primary interaction point
- **Processor panel** - Extract/Compare features slide in from right
- **Document preview** - File details show on far right (desktop)
- **Sidebar** - Recent documents and chat history

### Admin Dashboard
Separate authentication and dashboard for system management:
- **Login** - `/admin/login` (demo: admin@veritas.com / admin123)
- **Overview** - System metrics and KPIs
- **Users** - User management table
- **Logs** - System activity feed
- **Settings** - Configuration (coming soon)

### i18n System
Simple context-based internationalization:
- Supports English (en) and Vietnamese (vi)
- Persistent language preference via localStorage
- 169+ translation strings
- Easy to add new languages

### Theme System
CSS variable-based theming:
- Light mode: Bright backgrounds, dark text
- Dark mode: Deep backgrounds, light text
- Vibrant gradients (cyan, purple, pink)
- Automatically switches with system preference

---

## Development Workflow

### Starting Development

```bash
# 1. Install dependencies
pnpm install

# 2. Start dev server
pnpm dev

# 3. Open http://localhost:3000
```

### Making Changes

1. **Components** - Create new components in `/components`
2. **Pages** - Add routes in `/app`
3. **Styles** - Use Tailwind CSS with theme tokens
4. **Translations** - Add to `/lib/i18n/config.ts`
5. **State** - Use context providers in `/lib`

### Best Practices

- ✅ Use TypeScript for type safety
- ✅ Make components reusable and composable
- ✅ Mobile-first responsive design
- ✅ Follow existing patterns and conventions
- ✅ Use semantic HTML for accessibility
- ✅ Test on multiple screen sizes
- ✅ Add translations for all user-facing text

### Common Commands

```bash
pnpm dev              # Start development server
pnpm build            # Build for production
pnpm start            # Run production build
pnpm lint             # Run linter (if configured)
pnpm format           # Format code (if configured)
```

---

## Feature Overview

### Extract
Upload documents and extract text using advanced OCR engines:
- **Tesseract** - Fast, good for simple documents
- **Paddle** - Accurate, best for complex documents
- **EasyOCR** - Balanced performance and accuracy
- **Results** - Document type, trust score, extracted text

### Chat
Ask AI questions about your documents:
- Context-aware responses
- Parameter controls (temperature, top-p, top-k)
- Message history with timestamps
- Copy results functionality

### Compare
Compare two documents side-by-side:
- Similarity scoring
- Highlight differences
- Multiple comparison types
- Detailed analysis

### Audit
Track system usage and performance:
- Documents processed count
- Token usage tracking
- Processing time metrics
- Success rate monitoring
- Detailed activity logs

### Admin
Manage users and system configuration:
- User management and permissions
- System metrics and analytics
- Activity logging and monitoring
- Configuration controls

---

## Common Tasks

### Add a New Component

```tsx
// 1. Create file: /components/MyComponent.tsx
'use client';
import { cn } from '@/lib/utils';

interface MyComponentProps {
  title: string;
  className?: string;
}

export function MyComponent({ title, className }: MyComponentProps) {
  return <div className={cn('p-4 rounded-lg', className)}>{title}</div>;
}

// 2. Export from index (if exists)
// 3. Use in other components
```

### Add a New Page

```tsx
// 1. Create file: /app/mypage/page.tsx
'use client';

export default function MyPage() {
  return <div>My Page Content</div>;
}

// 2. Route automatically available at /mypage
```

### Add Translations

```typescript
// 1. Edit /lib/i18n/config.ts
export const translations = {
  en: {
    'myfeature.title': 'My Feature Title',
  },
  vi: {
    'myfeature.title': 'Tiêu đề Tính năng Của Tôi',
  },
};

// 2. Use in component
const { t } = useI18n();
<h1>{t('myfeature.title')}</h1>
```

### Update Theme Colors

```css
/* Edit /app/globals.css */
:root {
  --primary: #your-color;
  --accent: #your-color;
}

.dark {
  --primary: #your-dark-color;
  --accent: #your-dark-color;
}
```

---

## Deployment

### Quick Deploy to Vercel

```bash
# 1. Push code to GitHub
git push origin main

# 2. Connect to Vercel via dashboard
# Select repository and branch

# 3. Done! Auto-deploys on push
```

### Environment Variables

Required env vars for production:
- `NEXT_PUBLIC_API_URL` - Backend API endpoint
- `NEXT_PUBLIC_APP_NAME` - App name for branding

### Docker Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for Docker instructions

---

## Troubleshooting

### Common Issues

**Q: Language not changing on switch**
- A: Make sure component uses `useI18n()` hook
- Check: Component is inside `<I18nProvider>`

**Q: Admin dashboard not accessible**
- A: Login first at `/admin/login`
- Use: admin@veritas.com / admin123

**Q: Styling looks wrong**
- A: Clear `.next` folder: `rm -rf .next`
- Rebuild: `pnpm build`

**Q: Mobile layout broken**
- A: Check viewport meta tags in layout.tsx
- Ensure responsive classes (sm:, md:, lg:)

See [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) for more solutions.

---

## Performance Tips

1. **Code Splitting** - Routes automatically split
2. **Image Optimization** - Use Next.js Image component
3. **Lazy Loading** - Use React.lazy() for heavy components
4. **Memoization** - Use React.memo() for expensive renders
5. **CSS** - Tailwind purges unused styles in production

---

## Browser Support

- ✅ Chrome/Chromium (latest)
- ✅ Firefox (latest)
- ✅ Safari (latest)
- ✅ Edge (latest)
- ✅ Mobile browsers (iOS Safari, Chrome Android)

Responsive from 320px (mobile) to 4K displays

---

## Next Steps

### For Developers
1. Read [QUICK_START.md](./QUICK_START.md)
2. Review [COMPONENTS_GUIDE.md](./COMPONENTS_GUIDE.md)
3. Check [DEVELOPMENT.md](./DEVELOPMENT.md)
4. Explore the codebase

### For Deployment
1. Read [DEPLOYMENT.md](./DEPLOYMENT.md)
2. Set up environment variables
3. Deploy to Vercel or Docker
4. Configure CI/CD pipeline

### For Features
1. Check [FEATURES.md](./FEATURES.md)
2. Review [API_INTEGRATION.md](./API_INTEGRATION.md)
3. Plan your enhancements
4. Implement and test

---

## Support & Resources

### Documentation Files
- 📖 [QUICK_START.md](./QUICK_START.md) - Fast setup
- 📖 [COMPONENTS_GUIDE.md](./COMPONENTS_GUIDE.md) - Component reference
- 📖 [API_INTEGRATION.md](./API_INTEGRATION.md) - API setup
- 📖 [DEVELOPMENT.md](./DEVELOPMENT.md) - Development guide
- 📖 [DEPLOYMENT.md](./DEPLOYMENT.md) - Deployment guide
- 📖 [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) - Issue solutions
- 📖 [FEATURES.md](./FEATURES.md) - Feature details
- 📖 [IMPLEMENTATION_SUMMARY.md](./IMPLEMENTATION_SUMMARY.md) - Architecture deep-dive

### External Resources
- [Next.js Docs](https://nextjs.org/docs)
- [React Docs](https://react.dev)
- [Tailwind CSS Docs](https://tailwindcss.com)
- [TypeScript Docs](https://typescriptlang.org)

---

## Project Info

**Project Name:** Veritas  
**Description:** Professional Document Intelligence Platform  
**Version:** 1.0.0  
**Built with:** Next.js 16, React 19, TypeScript, Tailwind CSS 4  
**Last Updated:** March 2026  

---

## License

This project is proprietary software. All rights reserved.

---

**Start with [QUICK_START.md](./QUICK_START.md) for immediate setup instructions!**
