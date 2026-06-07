import { FileText, Trash2, Download, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface DocumentCardProps {
  name: string;
  type: 'pdf' | 'word' | 'excel' | 'image' | 'text';
  size: string;
  date: string;
  trustScore?: number;
  onView?: () => void;
  onDownload?: () => void;
  onDelete?: () => void;
  className?: string;
}

const typeConfig = {
  pdf: { color: 'text-red-400', bg: 'bg-red-500/10' },
  word: { color: 'text-blue-400', bg: 'bg-blue-500/10' },
  excel: { color: 'text-green-400', bg: 'bg-green-500/10' },
  image: { color: 'text-purple-400', bg: 'bg-purple-500/10' },
  text: { color: 'text-cyan-400', bg: 'bg-cyan-500/10' },
};

export function DocumentCard({
  name,
  type,
  size,
  date,
  trustScore,
  onView,
  onDownload,
  onDelete,
  className,
}: DocumentCardProps) {
  const config = typeConfig[type];

  return (
    <div
      className={cn(
        'p-4 rounded-lg border border-slate-700/50 bg-slate-800/20 hover:bg-slate-800/40 transition-all duration-200 group',
        className
      )}
    >
      <div className="flex gap-3">
        {/* Icon */}
        <div className={cn('p-2 rounded-lg flex-shrink-0', config.bg)}>
          <FileText className={cn('w-5 h-5', config.color)} />
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <p className="font-medium text-white text-sm truncate group-hover:text-cyan-400 transition-colors">
            {name}
          </p>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs text-slate-400">{size}</span>
            <span className="text-xs text-slate-500">•</span>
            <span className="text-xs text-slate-400">{date}</span>
          </div>

          {trustScore !== undefined && (
            <div className="mt-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-slate-400">Trust Score</span>
                <span className="text-xs font-semibold text-cyan-400">{trustScore}%</span>
              </div>
              <div className="w-full bg-slate-700/50 rounded-full h-1.5">
                <div
                  className="bg-gradient-to-r from-cyan-400 to-purple-400 h-full rounded-full"
                  style={{ width: `${trustScore}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 flex-shrink-0">
          {onView && (
            <Button
              onClick={onView}
              variant="ghost"
              size="sm"
              className="text-slate-400 hover:text-cyan-400 h-8 w-8 p-0"
              title="View"
            >
              <Eye className="w-4 h-4" />
            </Button>
          )}

          {onDownload && (
            <Button
              onClick={onDownload}
              variant="ghost"
              size="sm"
              className="text-slate-400 hover:text-cyan-400 h-8 w-8 p-0"
              title="Download"
            >
              <Download className="w-4 h-4" />
            </Button>
          )}

          {onDelete && (
            <Button
              onClick={onDelete}
              variant="ghost"
              size="sm"
              className="text-slate-400 hover:text-red-400 h-8 w-8 p-0"
              title="Delete"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
