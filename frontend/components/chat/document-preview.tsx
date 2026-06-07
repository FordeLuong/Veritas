'use client';

import { X, Download, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface DocumentPreviewProps {
  documentId: string;
  onClose: () => void;
}

export default function DocumentPreview({
  documentId,
  onClose,
}: DocumentPreviewProps) {
  return (
    <div className={cn(
      'hidden lg:flex fixed right-0 top-0 h-screen w-80 bg-gradient-to-b from-slate-800 to-slate-900 border-l border-slate-700/50 flex-col',
      'animate-in slide-in-from-right'
    )}>
      {/* Header */}
      <div className="border-b border-slate-700/50 bg-slate-800/80 backdrop-blur-xl p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-white">Document Preview</h3>
          <Button
            onClick={onClose}
            variant="ghost"
            size="sm"
            className="text-slate-400 hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </Button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Document Info */}
        <div className="bg-slate-700/30 rounded-lg p-4 space-y-3">
          <div>
            <p className="text-xs text-slate-400 mb-1">Filename</p>
            <p className="text-sm font-medium text-white">Invoice_2024.pdf</p>
          </div>
          <div>
            <p className="text-xs text-slate-400 mb-1">File Size</p>
            <p className="text-sm font-medium text-white">2.4 MB</p>
          </div>
          <div>
            <p className="text-xs text-slate-400 mb-1">Upload Date</p>
            <p className="text-sm font-medium text-white">Mar 15, 2024</p>
          </div>
        </div>

        {/* Preview */}
        <div className="bg-slate-700/30 rounded-lg p-4">
          <p className="text-xs text-slate-400 mb-3">Preview</p>
          <div className="bg-slate-900/50 rounded border border-slate-600/30 aspect-[3/4] flex items-center justify-center">
            <div className="text-center">
              <Eye className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-xs text-slate-400">PDF Preview</p>
            </div>
          </div>
        </div>

        {/* Extracted Info */}
        <div className="bg-slate-700/30 rounded-lg p-4 space-y-2">
          <p className="text-xs font-semibold text-slate-300 uppercase">Extracted Data</p>
          <div className="space-y-2 text-sm">
            <div>
              <p className="text-xs text-slate-400">Document Type</p>
              <p className="text-white">Invoice</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Trust Score</p>
              <p className="text-cyan-400 font-medium">98.5%</p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Pages</p>
              <p className="text-white">1</p>
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="border-t border-slate-700/50 bg-slate-800/80 backdrop-blur-xl p-4 space-y-2">
        <Button
          className="w-full bg-gradient-to-r from-cyan-500 to-purple-500 hover:shadow-lg hover:shadow-cyan-500/50 text-white gap-2"
        >
          <Download className="w-4 h-4" />
          Download
        </Button>
      </div>
    </div>
  );
}
