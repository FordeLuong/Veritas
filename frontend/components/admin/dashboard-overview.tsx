'use client';
import { BarChart3, FileText, Zap, TrendingUp } from 'lucide-react';

const stats = [
  { icon: FileText,  label: 'Tài liệu đã xử lý',    value: '24,580', change: '+12.5%', positive: true  },
  { icon: Zap,       label: 'Tổng token sử dụng',    value: '1,245,890', change: '+8.2%', positive: true  },
  { icon: TrendingUp,label: 'Tỷ lệ thành công',      value: '98.6%',  change: '+2.1%', positive: true  },
  { icon: BarChart3, label: 'Thời gian xử lý TB',    value: '1.24s',  change: '-0.3s', positive: false },
];

const activityData = [45, 52, 38, 65, 48, 72, 55, 61, 58, 70, 65, 75];

const trendData = [
  { month: 'Tháng 1', rate: 94 },
  { month: 'Tháng 2', rate: 96 },
  { month: 'Tháng 3', rate: 98.6 },
];

export default function DashboardOverview() {
  const maxActivity = Math.max(...activityData);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground">Dashboard</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Tổng quan hiệu suất hệ thống</p>
      </div>

      {/* Stat Cards — surface raised on background */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat, idx) => {
          const Icon = stat.icon;
          return (
            <div
              key={idx}
              className="bg-card rounded-lg p-5 surface-interactive border border-border"
            >
              <div className="flex items-start justify-between mb-3">
                <div className="p-2 rounded-md bg-background border border-border"
                     style={{ boxShadow: 'var(--shadow-inset)' }}>
                  <Icon className="w-4 h-4 text-primary" />
                </div>
                <span className={`text-xs font-semibold ${stat.positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {stat.change}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mb-1">{stat.label}</p>
              <p className="text-2xl font-bold text-foreground tracking-tight">{stat.value}</p>
            </div>
          );
        })}
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Bar chart */}
        <div className="bg-card rounded-lg p-6 border border-border"
             style={{ boxShadow: 'var(--shadow-surface)' }}>
          <h3 className="text-sm font-semibold text-foreground mb-5">Hoạt động xử lý</h3>
          <div className="h-48 flex items-end gap-1.5">
            {activityData.map((height, i) => (
              <div
                key={i}
                className="flex-1 bg-primary/15 hover:bg-primary/30 rounded-t transition-pro relative group"
                style={{ height: `${(height / maxActivity) * 100}%` }}
              >
                <div
                  className="absolute bottom-0 left-0 right-0 bg-primary rounded-t transition-pro"
                  style={{ height: `${(height / maxActivity) * 60}%` }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Trend */}
        <div className="bg-card rounded-lg p-6 border border-border"
             style={{ boxShadow: 'var(--shadow-surface)' }}>
          <h3 className="text-sm font-semibold text-foreground mb-5">Xu hướng tỷ lệ thành công</h3>
          <div className="space-y-5">
            {trendData.map((item) => (
              <div key={item.month}>
                <div className="flex justify-between text-xs mb-2">
                  <span className="text-muted-foreground font-medium">{item.month}</span>
                  <span className="text-primary font-bold">{item.rate}%</span>
                </div>
                {/* Inset trough — recessed surface */}
                <div className="w-full h-2 rounded-full surface-inset overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-500"
                    style={{ width: `${item.rate}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
