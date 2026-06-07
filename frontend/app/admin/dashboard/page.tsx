'use client';

import { useState } from 'react';
import { useAdmin } from '@/lib/admin/context';
import { useRouter } from 'next/navigation';
import AdminNavbar from '@/components/admin/navbar';
import AdminSidebar from '@/components/admin/sidebar';
import DashboardOverview from '@/components/admin/dashboard-overview';
import UsersManagement from '@/components/admin/users-management';
import SystemLogs from '@/components/admin/system-logs';
import { Menu } from 'lucide-react';

type AdminTab = 'overview' | 'users' | 'logs' | 'settings';

export default function AdminDashboardPage() {
  const { user, logout } = useAdmin();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const handleLogout = () => {
    logout();
    router.push('/admin/login');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
      <AdminNavbar user={user!} onLogout={handleLogout} />
      
      <div className="flex">
        {/* Sidebar */}
        <AdminSidebar 
          activeTab={activeTab} 
          onTabChange={setActiveTab}
          sidebarOpen={sidebarOpen}
        />

        {/* Main Content */}
        <main className={`flex-1 transition-all duration-300 ${sidebarOpen ? 'lg:pl-64' : 'lg:pl-20'}`}>
          <div className="p-4 md:p-8">
            {activeTab === 'overview' && <DashboardOverview />}
            {activeTab === 'users' && <UsersManagement />}
            {activeTab === 'logs' && <SystemLogs />}
            {activeTab === 'settings' && (
              <div className="text-center py-12">
                <p className="text-slate-400">Settings coming soon</p>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
