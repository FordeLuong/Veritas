import { AuthProvider } from '@/lib/auth/context'
import { AuthModal } from '@/components/auth/auth-modal';
import { I18nProvider } from '@/lib/i18n/context';
import { AdminProvider } from '@/lib/admin/context';

export default function Providers({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthProvider>
      <I18nProvider>
        <AdminProvider>
          {children}
          <AuthModal />
        </AdminProvider>
      </I18nProvider>
    </AuthProvider>
  );
}
