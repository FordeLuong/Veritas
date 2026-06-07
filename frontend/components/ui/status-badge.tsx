import { cn } from '@/lib/utils';

type Status = 'active' | 'inactive' | 'pending' | 'processing' | 'success' | 'error' | 'warning';

interface StatusBadgeProps {
  status: Status;
  label: string;
  className?: string;
  size?: 'sm' | 'md';
}

const statusConfig = {
  active: {
    bg: 'bg-green-500/20',
    border: 'border-green-500/30',
    text: 'text-green-400',
    dot: 'bg-green-400',
  },
  inactive: {
    bg: 'bg-slate-500/20',
    border: 'border-slate-500/30',
    text: 'text-slate-400',
    dot: 'bg-slate-400',
  },
  pending: {
    bg: 'bg-yellow-500/20',
    border: 'border-yellow-500/30',
    text: 'text-yellow-400',
    dot: 'bg-yellow-400',
  },
  processing: {
    bg: 'bg-cyan-500/20',
    border: 'border-cyan-500/30',
    text: 'text-cyan-400',
    dot: 'bg-cyan-400 animate-pulse',
  },
  success: {
    bg: 'bg-green-500/20',
    border: 'border-green-500/30',
    text: 'text-green-400',
    dot: 'bg-green-400',
  },
  error: {
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
    text: 'text-red-400',
    dot: 'bg-red-400',
  },
  warning: {
    bg: 'bg-orange-500/20',
    border: 'border-orange-500/30',
    text: 'text-orange-400',
    dot: 'bg-orange-400',
  },
};

export function StatusBadge({
  status,
  label,
  className,
  size = 'sm',
}: StatusBadgeProps) {
  const config = statusConfig[status];

  return (
    <div
      className={cn(
        `inline-flex items-center gap-2 border rounded-full ${config.bg} ${config.border} ${
          size === 'sm' ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-sm'
        }`,
        className
      )}
    >
      <div className={cn('w-2 h-2 rounded-full', config.dot)} />
      <span className={cn('font-medium', config.text)}>{label}</span>
    </div>
  );
}
