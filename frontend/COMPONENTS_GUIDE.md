# Veritas Components Guide

## UI Components Library

A reference guide for all reusable UI components in the Veritas application.

---

## StatCard

Display key metrics with icon, value, and change percentage.

**Location:** `/components/ui/stat-card.tsx`

**Props:**
```typescript
{
  icon: LucideIcon;              // Lucide icon component
  label: string;                 // Metric label
  value: string | number;        // Metric value
  change?: string;               // Change indicator ("+12.5%", "-0.3s")
  gradient: string;              // Tailwind gradient class
  iconColor: string;             // Icon color class (e.g., "text-cyan-400")
  className?: string;            // Additional CSS classes
}
```

**Usage:**
```tsx
import { StatCard } from '@/components/ui/stat-card';
import { FileText, Zap } from 'lucide-react';

<StatCard
  icon={FileText}
  label="Documents Processed"
  value="24,580"
  change="+12.5%"
  gradient="from-cyan-400/10 to-cyan-400/5"
  iconColor="text-cyan-400"
/>

<StatCard
  icon={Zap}
  label="Total Tokens Used"
  value="1,245,890"
  change="+8.2%"
  gradient="from-purple-400/10 to-purple-400/5"
  iconColor="text-purple-400"
/>
```

**Features:**
- Gradient background
- Icon with background container
- Change indicator with color (green for +, yellow for -)
- Hover scale animation
- Responsive sizing

---

## AlertCard

Display dismissible alerts with different severity types.

**Location:** `/components/ui/alert-card.tsx`

**Props:**
```typescript
{
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;                 // Alert title
  message: string;               // Alert message
  action?: {                      // Optional action button
    label: string;
    onClick: () => void;
  };
  onClose?: () => void;          // Close callback
}
```

**Usage:**
```tsx
import { AlertCard } from '@/components/ui/alert-card';

<AlertCard
  type="success"
  title="Success!"
  message="Document extracted successfully"
  onClose={() => setShowAlert(false)}
/>

<AlertCard
  type="error"
  title="Error"
  message="Failed to process file"
  action={{
    label: "Retry",
    onClick: () => handleRetry()
  }}
/>

<AlertCard
  type="warning"
  title="Warning"
  message="High token usage detected"
/>

<AlertCard
  type="info"
  title="Info"
  message="New features available"
/>
```

**Features:**
- 4 severity types with distinct colors
- Icon based on type
- Optional action button
- Close button
- Slide-in animation

---

## DocumentCard

Display document information with actions.

**Location:** `/components/ui/document-card.tsx`

**Props:**
```typescript
{
  name: string;                  // Document filename
  type: 'pdf' | 'word' | 'excel' | 'image' | 'text';
  size: string;                  // File size (e.g., "2.4 MB")
  date: string;                  // Upload date
  trustScore?: number;           // Optional trust score (0-100)
  onView?: () => void;           // View action
  onDownload?: () => void;       // Download action
  onDelete?: () => void;         // Delete action
  className?: string;            // Additional CSS classes
}
```

**Usage:**
```tsx
import { DocumentCard } from '@/components/ui/document-card';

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

<DocumentCard
  name="Report_Q1.xlsx"
  type="excel"
  size="850 KB"
  date="Mar 10, 2024"
  trustScore={95}
  onDownload={() => downloadFile()}
/>
```

**Features:**
- Type-specific icon coloring
- File metadata display
- Optional trust score with progress bar
- Action buttons (view, download, delete)
- Hover effects

---

## ResultCard

Display processing results with copy functionality.

**Location:** `/components/ui/result-card.tsx`

**Props:**
```typescript
{
  title: string;                 // Result title
  content: string;               // Result content
  type?: 'text' | 'json' | 'table';
  icon?: React.ReactNode;        // Optional header icon
  actionLabel?: string;          // Action button label
  onAction?: () => void;         // Action callback
  className?: string;            // Additional CSS classes
}
```

**Usage:**
```tsx
import { ResultCard } from '@/components/ui/result-card';
import { FileText } from 'lucide-react';

<ResultCard
  title="Extracted Text"
  content="Lorem ipsum dolor sit amet..."
  type="text"
  icon={<FileText className="w-5 h-5" />}
  onAction={() => downloadText()}
/>

<ResultCard
  title="Structured Data"
  content='{"name": "Invoice", "amount": 1000}'
  type="json"
  actionLabel="Download JSON"
  onAction={() => downloadJSON()}
/>

<ResultCard
  title="Processing Results"
  content="Successfully extracted 45 entries..."
  type="text"
/>
```

**Features:**
- Copy to clipboard button
- JSON pretty-printing
- Scrollable overflow
- Optional download button
- Color-coded header

---

## StatusBadge

Display status indicators with animated dots.

**Location:** `/components/ui/status-badge.tsx`

**Props:**
```typescript
{
  status: 'active' | 'inactive' | 'pending' | 'processing' | 'success' | 'error' | 'warning';
  label: string;                 // Status label
  className?: string;            // Additional CSS classes
  size?: 'sm' | 'md';            // Badge size
}
```

**Usage:**
```tsx
import { StatusBadge } from '@/components/ui/status-badge';

<StatusBadge status="active" label="Active" />
<StatusBadge status="processing" label="Processing" size="md" />
<StatusBadge status="success" label="Completed" />
<StatusBadge status="error" label="Failed" />
<StatusBadge status="warning" label="Warning" />
<StatusBadge status="pending" label="Pending" />
<StatusBadge status="inactive" label="Inactive" />
```

**Features:**
- 7 different status types
- Animated pulse for processing state
- Small and medium sizes
- Color-coded status dots
- Light background with border

---

## Skeleton Loaders

Show loading states with animated gradient skeletons.

**Location:** `/components/ui/skeleton.tsx`

**Components:**

### Skeleton (Base)
```tsx
import { Skeleton } from '@/components/ui/skeleton';

<Skeleton className="h-8 w-32" />
<Skeleton className="h-32 w-full" />
<Skeleton className="h-12 w-12 rounded-full" />
```

### CardSkeleton
```tsx
import { CardSkeleton } from '@/components/ui/skeleton';

<CardSkeleton /> // Pre-configured card loading skeleton
```

### TableSkeleton
```tsx
import { TableSkeleton } from '@/components/ui/skeleton';

<TableSkeleton rows={5} /> // Shows 5 row skeletons
```

### MessageSkeleton
```tsx
import { MessageSkeleton } from '@/components/ui/skeleton';

<MessageSkeleton /> // Chat message loading skeleton
```

**Features:**
- Gradient animation
- Pulse effect
- Customizable dimensions
- Pre-built patterns for common layouts

---

## Chat Components

Main chat interface components for the unified chat experience.

### ChatInterface
Orchestrates the entire chat experience.

**Location:** `/components/chat/chat-interface.tsx`

**Props:**
```typescript
{
  onProcessorModeChange: (mode: 'extract' | 'compare' | null) => void;
  onDocumentSelect: (docId: string) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
}
```

### ChatHeader
Sticky header with action buttons.

```tsx
<ChatHeader
  onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
  onExtractClick={() => setProcessorMode('extract')}
  onCompareClick={() => setProcessorMode('compare')}
/>
```

### ChatMessages
Scrollable message list with timestamps.

```tsx
<ChatMessages
  messages={messages}
  loading={isLoading}
  messagesEndRef={messagesEndRef}
/>
```

### ChatInput
Message input with file attachment.

```tsx
<ChatInput
  value={inputValue}
  onChange={setInputValue}
  onSendMessage={handleSend}
  loading={isLoading}
/>
```

### ChatSidebar
Sidebar with recent documents and history.

```tsx
<ChatSidebar
  open={sidebarOpen}
  onClose={() => setSidebarOpen(false)}
  onDocumentSelect={setSelectedDocument}
/>
```

### ProcessorPanel
Sliding panel for Extract/Compare modes.

```tsx
<ProcessorPanel
  mode={processorMode}
  onClose={() => setProcessorMode(null)}
/>
```

### DocumentPreview
Right-side document preview panel (desktop only).

```tsx
<DocumentPreview
  documentId={selectedDocument}
  onClose={() => setSelectedDocument(null)}
/>
```

---

## Admin Components

Dashboard components for the admin panel.

### AdminNavbar
Top navigation with user info and logout.

```tsx
<AdminNavbar
  user={adminUser}
  onLogout={() => {
    logout();
    router.push('/admin/login');
  }}
/>
```

### AdminSidebar
Navigation sidebar with active states.

```tsx
<AdminSidebar
  activeTab={activeTab}
  onTabChange={setActiveTab}
  sidebarOpen={sidebarOpen}
/>
```

### DashboardOverview
Main dashboard with stats and charts.

```tsx
<DashboardOverview />
```

### UsersManagement
User table with search and actions.

```tsx
<UsersManagement />
```

### SystemLogs
Activity log feed with filtering.

```tsx
<SystemLogs />
```

---

## Component Best Practices

### Composition
```tsx
// Good: Compose components
<Card>
  <StatCard {...props} />
</Card>

// Bad: Don't nest too deeply
<div><div><div><StatCard /></div></div></div>
```

### Props
```tsx
// Good: Type-safe props
interface MyComponentProps {
  title: string;
  icon: LucideIcon;
  onClick?: () => void;
}

// Bad: No types
const MyComponent = (props: any) => {}
```

### Styling
```tsx
// Good: Use cn() utility
<div className={cn('base-class', condition && 'extra-class')}>

// Bad: String concatenation
<div className={'base-class' + (condition ? ' extra-class' : '')}>
```

### Responsive
```tsx
// Good: Mobile-first
<div className="p-3 md:p-6 text-sm md:text-base">

// Bad: Desktop-first only
<div className="p-6 text-base">
```

---

## Theme Integration

All components automatically adapt to light/dark mode through CSS variables.

**Light Mode:**
- Clean, bright backgrounds
- Dark text and icons
- Subtle shadows

**Dark Mode:**
- Deep, dark backgrounds
- Light text and icons
- Prominent borders

**No code changes needed** - just add the `.dark` class to `<html>` element.

---

## Accessibility

All components include:
- Semantic HTML (`button`, `div`, `section`, etc.)
- ARIA labels where needed
- Keyboard navigation support
- Focus states for keyboard users
- Color contrast compliance (WCAG AA)

---

## Performance

- Components use `React.memo()` for shallow prop comparison
- Event handlers use `useCallback()` to prevent unnecessary re-renders
- Lists use stable keys
- Lazy loading for heavy components

---

Last Updated: March 2026
