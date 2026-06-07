'use client';
import { BarChart3, LogsIcon, Settings, Users } from 'lucide-react';
import { cn } from '@/lib/utils';

type AdminTab = 'overview' | 'users' | 'logs' | 'settings';

interface AdminSidebarProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  sidebarOpen: boolean;
}

const tabs = [
  { id: 'overview', label: 'Dashboard', icon: BarChart3 },
  { id: 'users',    label: 'Users',     icon: Users },
  { id: 'logs',     label: 'Nhật ký',   icon: LogsIcon },
  { id: 'settings', label: 'Settings',  icon: Settings },
] as const;

export default function AdminSidebar({ activeTab, onTabChange, sidebarOpen }: AdminSidebarProps) {
  return (
    <aside
      className={cn(
        'fixed left-0 top-[56px] h-[calc(100vh-56px)] bg-sidebar border-r border-border transition-all duration-200 z-30 flex flex-col',
        sidebarOpen ? 'w-56' : 'w-16'
      )}
      style={{ boxShadow: 'var(--sidebar-shadow)' }}
    >
      <nav className="flex-1 p-3 space-y-0.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onTabChange(tab.id as AdminTab)}
              title={!sidebarOpen ? tab.label : undefined}
              className={cn(
                'w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-pro relative',
                isActive
                  ? 'nav-active'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              )}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              {sidebarOpen && (
                <span className="text-sm animate-fade-in">{tab.label}</span>
              )}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
