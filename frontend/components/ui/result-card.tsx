import { Copy, Check, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useState } from 'react';
import { cn } from '@/lib/utils';

interface ResultCardProps {
  title: string;
  content: string;
  type?: 'text' | 'json' | 'table';
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function ResultCard({
  title,
  content,
  type = 'text',
  icon,
  actionLabel,
  onAction,
  className,
}: ResultCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className={cn(
        'rounded-lg border border-slate-700/50 bg-slate-800/30 overflow-hidden hover:border-slate-600/50 transition-all duration-300',
        className
      )}
    >
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-800/50 to-slate-700/30 border-b border-slate-700/50 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          {icon && <span className="text-cyan-400">{icon}</span>}
          <h4 className="font-semibold text-white text-sm">{title}</h4>
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={handleCopy}
            variant="ghost"
            size="sm"
            className="text-slate-400 hover:text-cyan-400 h-8 w-8 p-0"
            title="Copy"
          >
            {copied ? (
              <Check className="w-4 h-4" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </Button>

          {actionLabel && onAction && (
            <Button
              onClick={onAction}
              variant="ghost"
              size="sm"
              className="text-slate-400 hover:text-cyan-400 h-8 w-8 p-0"
              title={actionLabel}
            >
              <Download className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="p-4">
        {type === 'json' ? (
          <pre className="text-xs text-slate-300 bg-slate-900/50 rounded p-3 overflow-x-auto max-h-64 overflow-y-auto font-mono">
            {JSON.stringify(JSON.parse(content), null, 2)}
          </pre>
        ) : (
          <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap break-words max-h-64 overflow-y-auto">
            {content}
          </p>
        )}
      </div>
    </div>
  );
}
