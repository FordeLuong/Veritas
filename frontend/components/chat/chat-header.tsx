'use client';

import { Button } from '@/components/ui/button';
import { Menu, FileUp, GitCompare, Settings } from 'lucide-react';

interface ChatHeaderProps {
  onToggleSidebar: () => void;
  onExtractClick: () => void;
  onCompareClick: () => void;
}

export default function ChatHeader({
  onToggleSidebar,
  onExtractClick,
  onCompareClick,
}: ChatHeaderProps) {
  return (
    <div className="border-b border-slate-700/50 bg-slate-800/50 backdrop-blur-xl sticky top-0 z-40 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button
            onClick={onToggleSidebar}
            variant="ghost"
            size="sm"
            className="text-slate-400 hover:text-cyan-400 lg:hidden"
          >
            <Menu className="w-5 h-5" />
          </Button>

          <div>
            <h1 className="text-lg font-semibold text-white">Veritas Chat</h1>
            <p className="text-xs text-slate-400">Document Intelligence Assistant</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={onExtractClick}
            variant="outline"
            size="sm"
            className="gap-2 border-slate-600/50 hover:border-cyan-400/50 hover:text-cyan-400"
          >
            <FileUp className="w-4 h-4" />
            <span className="hidden sm:inline">Extract</span>
          </Button>

          <Button
            onClick={onCompareClick}
            variant="outline"
            size="sm"
            className="gap-2 border-slate-600/50 hover:border-purple-400/50 hover:text-purple-400"
          >
            <GitCompare className="w-4 h-4" />
            <span className="hidden sm:inline">Compare</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="text-slate-400 hover:text-slate-300"
          >
            <Settings className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
