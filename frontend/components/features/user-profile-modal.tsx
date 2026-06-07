'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth/context';
import { User, Mail, Shield, ShieldCheck, MapPin, Calendar, Edit2 } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

export function UserProfileModal({ isOpen, onClose }: { isOpen: boolean, onClose: () => void }) {
  const { user } = useAuth();

  if (!user) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md bg-card border-border p-0 overflow-hidden rounded-3xl shadow-overlay">
        <div className="relative h-32 bg-gradient-to-r from-primary/20 to-blue-600/20">
            <div className="absolute -bottom-12 left-8">
                <Avatar className="h-24 w-24 border-4 border-card shadow-raised">
                    <AvatarImage src={user.avatar || "/avatars/admin.png"} />
                    <AvatarFallback className="bg-primary text-white text-2xl font-bold">
                        {(user.username || user.email || 'U').charAt(0).toUpperCase()}
                    </AvatarFallback>
                </Avatar>
            </div>
        </div>

        <div className="pt-16 pb-8 px-8 space-y-6">
            <div className="flex justify-between items-start">
                <div>
                    <h2 className="text-2xl font-black text-foreground tracking-tight">{user.username || 'User'}</h2>
                    <p className="text-sm text-muted-foreground font-medium">{user.email}</p>
                </div>
                <Button variant="outline" size="sm" className="rounded-xl gap-2 hover:bg-primary/5 hover:text-primary transition-pro border-border/60">
                    <Edit2 className="w-3.5 h-3.5" /> Sửa hồ sơ
                </Button>
            </div>

            <div className="grid grid-cols-1 gap-4">
                <div className="flex items-center gap-4 p-4 rounded-2xl bg-muted/30 border border-border/40 transition-pro hover:border-primary/20">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                        <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                        <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">Vai trò</p>
                        <p className="text-sm font-bold text-foreground">{user.role || 'Thành viên'}</p>
                    </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl bg-muted/30 border border-border/40 transition-pro hover:border-primary/20">
                    <div className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-500">
                        <MapPin className="w-5 h-5" />
                    </div>
                    <div>
                        <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">Khu vực</p>
                        <p className="text-sm font-bold text-foreground">Việt Nam</p>
                    </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl bg-muted/30 border border-border/40 transition-pro hover:border-primary/20">
                    <div className="w-10 h-10 rounded-xl bg-orange-500/10 flex items-center justify-center text-orange-500">
                        <Calendar className="w-5 h-5" />
                    </div>
                    <div>
                        <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">Tham gia từ</p>
                        <p className="text-sm font-bold text-foreground">01/2024</p>
                    </div>
                </div>
            </div>

            <div className="pt-4 border-t border-border/50 flex gap-3">
                <Button variant="ghost" className="flex-1 rounded-xl font-bold text-muted-foreground hover:bg-muted" onClick={onClose}>
                    Đóng
                </Button>
                <Button className="flex-1 rounded-xl bg-primary text-white font-bold shadow-lg shadow-primary/20 hover:bg-primary/90">
                    Lưu thay đổi
                </Button>
            </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
