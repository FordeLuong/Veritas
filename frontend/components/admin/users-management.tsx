'use client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, Trash2, Edit2 } from 'lucide-react';
import { useState } from 'react';

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'active' | 'inactive';
  joinDate: string;
  processedDocs: number;
}

const mockUsers: User[] = [
  { id: '1', name: 'Nguyễn Văn A', email: 'nguyen.van.a@stnmt.gov.vn', role: 'cán bộ',    status: 'active',   joinDate: '2024-01-15', processedDocs: 245 },
  { id: '2', name: 'Trần Thị B',   email: 'tran.thi.b@stnmt.gov.vn',   role: 'cán bộ',    status: 'active',   joinDate: '2024-02-20', processedDocs: 128 },
  { id: '3', name: 'Lê Văn C',     email: 'le.van.c@stnmt.gov.vn',     role: 'quản trị',  status: 'active',   joinDate: '2024-01-01', processedDocs: 592 },
  { id: '4', name: 'Phạm Thị D',   email: 'pham.thi.d@stnmt.gov.vn',   role: 'cán bộ',    status: 'inactive', joinDate: '2024-03-10', processedDocs: 45  },
];

export default function UsersManagement() {
  const [searchQuery, setSearchQuery] = useState('');
  const filtered = mockUsers.filter(
    (user) =>
      user.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      user.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-foreground">Quản lý người dùng</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Quản lý tài khoản và phân quyền</p>
      </div>

      {/* Search — inset input */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Tìm kiếm người dùng..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9 h-9 text-sm bg-background border-border"
          style={{ boxShadow: 'var(--shadow-inset)' }}
        />
      </div>

      {/* Table — raised card */}
      <div className="bg-card border border-border rounded-lg overflow-hidden"
           style={{ boxShadow: 'var(--shadow-surface)' }}>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-background"
                  style={{ boxShadow: 'var(--shadow-inset)' }}>
                <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Họ tên</th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Email</th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Vai trò</th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Trạng thái</th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tài liệu</th>
                <th className="px-5 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((user) => (
                <tr key={user.id} className="hover:bg-muted/40 transition-pro">
                  <td className="px-5 py-3.5">
                    <p className="text-sm font-medium text-foreground">{user.name}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="text-sm text-muted-foreground">{user.email}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                      user.role === 'quản trị'
                        ? 'bg-primary/10 text-primary'
                        : 'bg-muted text-muted-foreground'
                    }`}>
                      {user.role}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-1.5">
                      <div className={`w-1.5 h-1.5 rounded-full ${user.status === 'active' ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
                      <span className="text-xs text-muted-foreground capitalize">{user.status === 'active' ? 'Hoạt động' : 'Không hoạt động'}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="text-sm font-semibold text-primary">{user.processedDocs}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-primary transition-pro">
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive transition-pro">
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
