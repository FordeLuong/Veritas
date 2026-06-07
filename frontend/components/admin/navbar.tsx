'use client';
import { AdminUser } from '@/lib/admin/context';
import { LogOut, User } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface AdminNavbarProps {
  user: AdminUser;
  onLogout: () => void;
}

export default function AdminNavbar({ user, onLogout }: AdminNavbarProps) {
  return (
    <nav className="h-14 border-b border-border bg-card sticky top-0 z-40 flex items-center justify-between px-6"
         style={{ boxShadow: 'var(--shadow-surface)' }}>
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-md bg-primary flex items-center justify-center text-white font-bold text-sm select-none">
          V
        </div>
        <div>
          <h1 className="text-sm font-semibold text-foreground leading-none">Veritas Admin</h1>
          <p className="text-[10px] text-muted-foreground mt-0.5">Management Panel</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-md bg-background border border-border"
             style={{ boxShadow: 'var(--shadow-inset)' }}>
          <User className="w-3.5 h-3.5 text-muted-foreground" />
          <div>
            <p className="text-xs font-medium text-foreground leading-none">{user.name}</p>
            <p className="text-[10px] text-muted-foreground capitalize mt-0.5">{user.role}</p>
          </div>
        </div>
        <Button
          onClick={onLogout}
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-destructive hover:bg-destructive/5 transition-pro h-8 px-3"
        >
          <LogOut className="w-4 h-4" />
        </Button>
      </div>
    </nav>
  );
}
