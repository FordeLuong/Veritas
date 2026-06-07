'use client';

import { Button } from '@/components/ui/button';
import { Plus, File, Trash2, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Document {
  id: string;
  name: string;
  type: string;
  date: string;
  size: string;
}

interface ChatSidebarProps {
  open: boolean;
  onClose: () => void;
  onDocumentSelect: (docId: string) => void;
}

const mockDocuments: Document[] = [
  {
    id: '1',
    name: 'Invoice_2024.pdf',
    type: 'PDF',
    date: 'Mar 15, 2024',
    size: '2.4 MB',
  },
  {
    id: '2',
    name: 'Contract_Final.docx',
    type: 'Word',
    date: 'Mar 14, 2024',
    size: '1.2 MB',
  },
  {
    id: '3',
    name: 'Report_Q1.xlsx',
    type: 'Excel',
    date: 'Mar 10, 2024',
    size: '850 KB',
  },
];

export default function ChatSidebar({
  open,
  onClose,
  onDocumentSelect,
}: ChatSidebarProps) {
  return (
    <>
      {/* Sidebar */}
      <aside
        className={cn(
          'fixed lg:static inset-y-0 left-0 z-50 w-64 bg-gradient-to-b from-slate-800 to-slate-900 border-r border-slate-700/50 transform transition-transform duration-300 lg:translate-x-0 overflow-y-auto',
          open ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="p-4 space-y-4">
          {/* New Chat Button */}
          <Button
            className="w-full bg-gradient-to-r from-cyan-500 to-purple-500 hover:shadow-lg hover:shadow-cyan-500/50 text-white gap-2"
          >
            <Plus className="w-4 h-4" />
            New Chat
          </Button>

          {/* Recent Section */}
          <div>
            <div className="flex items-center gap-2 px-2 py-3 text-sm font-semibold text-slate-300">
              <Clock className="w-4 h-4" />
              Recent Documents
            </div>

            <div className="space-y-2">
              {mockDocuments.map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => onDocumentSelect(doc.id)}
                  className="w-full text-left p-3 rounded-lg bg-slate-700/20 hover:bg-slate-700/40 transition-colors duration-200 group"
                >
                  <div className="flex items-start gap-2">
                    <File className="w-4 h-4 flex-shrink-0 mt-0.5 text-cyan-400" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white truncate group-hover:text-cyan-400 transition-colors">
                        {doc.name}
                      </p>
                      <p className="text-xs text-slate-400">{doc.date}</p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Clear History */}
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-slate-400 hover:text-red-400 justify-start gap-2"
          >
            <Trash2 className="w-4 h-4" />
            Clear History
          </Button>
        </div>
      </aside>

      {/* Mobile Overlay */}
      {open && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={onClose}
        />
      )}
    </>
  );
}
