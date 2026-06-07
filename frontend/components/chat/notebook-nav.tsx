'use client';

import { useI18n } from '@/hooks/use-i18n';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth/context';
import { Moon, Sun, Globe, LogOut, User } from 'lucide-react';
import { localeNames, type Locale, locales } from '@/lib/i18n/config';
import { Button } from '@/components/ui/button';
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger 
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

export default function NotebookNav() {
  const { locale, setLocale, t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { isLoggedIn, user, logout, openModal } = useAuth();

  return (
    <div className="flex items-center justify-between px-4 md:px-6 py-3 border-b border-border bg-background/80 backdrop-blur-md sticky top-0 z-50">
      <div className="flex items-center gap-4">
        <h1 className="text-xl md:text-2xl font-bold bg-gradient-to-r from-primary to-blue-600 bg-clip-text text-transparent">
          Veritas
        </h1>
      </div>
      
      <div className="flex items-center gap-2 md:gap-4">
        {/* Language Selector */}
        <div className="hidden md:flex items-center gap-1 group">
          <Globe className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
          <select
            value={locale}
            onChange={(e) => setLocale(e.target.value as Locale)}
            className="bg-transparent border-none rounded px-1 py-1 text-sm hover:text-primary transition-all focus:outline-none cursor-pointer"
          >
            {locales.map((loc) => (
              <option key={loc} value={loc} className="bg-background">
                {localeNames[loc]}
              </option>
            ))}
          </select>
        </div>

        {/* Theme Toggle */}
        <button
          onClick={toggleTheme}
          className="p-2 rounded-full border border-border hover:bg-secondary transition-all flex items-center justify-center"
          title={t('common.theme') || 'Theme'}
        >
          {theme === 'light' ? (
            <Moon className="w-4 h-4" />
          ) : (
            <Sun className="w-4 h-4" />
          )}
        </button>

        <div className="h-6 w-px bg-border mx-1" />

        {/* Authentication Buttons */}
        {!isLoggedIn ? (
          <div className="flex items-center gap-2">
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={() => openModal('login')}
              className="text-sm font-medium hover:bg-secondary"
            >
              Log in
            </Button>
            <Button 
              size="sm" 
              onClick={() => openModal('register')}
              className="text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
            >
              Sign up
            </Button>
          </div>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-2 p-1 rounded-full hover:bg-secondary transition-all outline-none">
                <Avatar className="h-8 w-8 border border-border">
                  <AvatarImage src={user?.avatar} />
                  <AvatarFallback className="bg-primary/10 text-primary uppercase">
                    {user?.username?.substring(0, 2) || <User className="h-4 w-4" />}
                  </AvatarFallback>
                </Avatar>
                <div className="hidden lg:block text-left mr-2">
                  <p className="text-sm font-semibold truncate max-w-[100px]">{user?.username}</p>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-bold">Premium</p>
                </div>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 mt-1 p-2 bg-popover/95 backdrop-blur-lg border-border">
              <div className="px-2 py-1.5 mb-2 border-b border-border/50 pb-3">
                <p className="text-sm font-bold">{user?.firstName} {user?.lastName}</p>
                <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
              </div>
              <DropdownMenuItem className="cursor-pointer focus:bg-secondary rounded-lg">
                <User className="mr-2 h-4 w-4" />
                <span>Profile Settings</span>
              </DropdownMenuItem>
              <DropdownMenuItem 
                onClick={logout}
                className="cursor-pointer text-destructive focus:bg-destructive/10 focus:text-destructive rounded-lg mt-1"
              >
                <LogOut className="mr-2 h-4 w-4" />
                <span>Log out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}
