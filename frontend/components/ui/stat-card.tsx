import { Card } from '@/components/ui/card';
import { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: string | number;
  change?: string;
  gradient: string;
  iconColor: string;
  className?: string;
}

export function StatCard({
  icon: Icon,
  label,
  value,
  change,
  gradient,
  iconColor,
  className,
}: StatCardProps) {
  return (
    <Card
      className={cn(
        `bg-gradient-to-br ${gradient} border-slate-700/50 hover:border-slate-600/50 transition-all duration-300 hover:shadow-lg hover:shadow-slate-900/50 group p-6`,
        className
      )}
    >
      <div className="flex items-start justify-between mb-4">
        <div className={`p-3 rounded-lg bg-slate-800/50 ${iconColor} group-hover:scale-110 transition-transform`}>
          <Icon className="w-5 h-5" />
        </div>
        {change && (
          <span
            className={`text-xs font-semibold ${
              change.startsWith('+') ? 'text-green-400' : 'text-yellow-400'
            }`}
          >
            {change}
          </span>
        )}
      </div>

      <p className="text-slate-400 text-sm mb-1">{label}</p>
      <p className="text-2xl font-bold text-white">{value}</p>
    </Card>
  );
}
