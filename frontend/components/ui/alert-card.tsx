import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/utils';

type AlertType = 'success' | 'error' | 'warning' | 'info';

interface AlertCardProps {
  type: AlertType;
  title: string;
  message: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  onClose?: () => void;
}

const alertConfig = {
  success: {
    bg: 'bg-green-500/10',
    border: 'border-green-500/20',
    icon: CheckCircle2,
    iconColor: 'text-green-400',
  },
  error: {
    bg: 'bg-red-500/10',
    border: 'border-red-500/20',
    icon: AlertCircle,
    iconColor: 'text-red-400',
  },
  warning: {
    bg: 'bg-yellow-500/10',
    border: 'border-yellow-500/20',
    icon: AlertCircle,
    iconColor: 'text-yellow-400',
  },
  info: {
    bg: 'bg-cyan-500/10',
    border: 'border-cyan-500/20',
    icon: Info,
    iconColor: 'text-cyan-400',
  },
};

export function AlertCard({
  type,
  title,
  message,
  action,
  onClose,
}: AlertCardProps) {
  const config = alertConfig[type];
  const Icon = config.icon;

  return (
    <div
      className={cn(
        `flex gap-4 p-4 rounded-lg border animate-in fade-in slide-in-from-top`,
        config.bg,
        config.border
      )}
    >
      <Icon className={cn('w-5 h-5 flex-shrink-0 mt-0.5', config.iconColor)} />

      <div className="flex-1 min-w-0">
        <p className="font-medium text-white text-sm">{title}</p>
        <p className="text-xs text-slate-300 mt-1">{message}</p>

        {action && (
          <button
            onClick={action.onClick}
            className="text-xs font-semibold mt-3 text-cyan-400 hover:text-cyan-300 transition-colors"
          >
            {action.label}
          </button>
        )}
      </div>

      {onClose && (
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-slate-300 flex-shrink-0 mt-0.5"
        >
          ✕
        </button>
      )}
    </div>
  );
}
