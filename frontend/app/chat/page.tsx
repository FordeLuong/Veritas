'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import NotebookUnified from '@/components/chat/notebook-unified';
import { useAuth } from '@/lib/auth/context';
import { Loader2 } from 'lucide-react';

export default function ChatPage() {
  return <NotebookUnified />;
}
