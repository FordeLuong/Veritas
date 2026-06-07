'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/lib/auth/context';
import { apiClient } from '@/lib/api/client';
import { AlertCircle, Loader2, LockKeyhole, Mail, User } from 'lucide-react';
import { toast } from 'sonner';

type AuthView = 'login' | 'register';

export default function LoginPage() {
  const router = useRouter();
  const { isLoggedIn, isLoading, refreshUser, appMode, setAppMode } = useAuth();
  const [authView, setAuthView] = useState<AuthView>('login');
  const [submitting, setSubmitting] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && isLoggedIn) {
      router.replace('/chat');
    }
  }, [isLoggedIn, isLoading, router]);

  const isAilogy = appMode === 'ailogy';
  const isRegister = authView === 'register';

  const clearMessage = () => setAuthMessage(null);

  const formatError = (error: any, fallback: string) => {
    const message = error?.message || fallback;
    if (message.includes('401') || message.toLowerCase().includes('invalid')) {
      return 'Tên đăng nhập hoặc mật khẩu không đúng.';
    }
    if (message.includes('Network') || message.includes('fetch')) {
      return 'Không kết nối được backend của hệ thống đang chọn.';
    }
    return message;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    clearMessage();

    try {
      if (isRegister) {
        if (isAilogy) {
          await apiClient.register({ username, password });
        } else {
          await apiClient.register({
            email,
            password,
            firstName,
            lastName,
            username,
            captchaToken: 'TEST_BYPASS_TOKEN',
          });
        }

        const successMessage = isAilogy
          ? 'Tạo tài khoản thành công. Bạn có thể đăng nhập ngay.'
          : 'Tạo tài khoản thành công. Nếu hệ thống yêu cầu, hãy xác thực OTP qua email rồi đăng nhập.';
        setAuthMessage(successMessage);
        toast.success(successMessage);
        setAuthView('login');
        setPassword('');
      } else {
        if (isAilogy) {
          await apiClient.login({ username, password });
        } else {
          await apiClient.login({ email, password, captchaToken: 'TEST_BYPASS_TOKEN' });
        }

        await refreshUser();
        toast.success('Signed in successfully');
        router.replace('/chat');
      }
    } catch (error: any) {
      const friendlyMessage = formatError(
        error,
        isRegister ? 'Registration failed' : 'Login failed'
      );
      setAuthMessage(friendlyMessage);
      toast.error(friendlyMessage);
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading || isLoggedIn) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="size-8 animate-spin text-primary" />
          <p className="animate-pulse text-sm text-muted-foreground">Checking sign-in...</p>
        </div>
      </div>
    );
  }

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[linear-gradient(180deg,#f8fafc_0%,#eef2ff_100%)] px-4 py-10">
      <Card className="w-full max-w-[440px] rounded-2xl border border-slate-200 bg-white shadow-[0_18px_50px_rgba(15,23,42,0.10)]">
        <CardHeader className="items-center px-6 pb-4 pt-7 text-center">
          <div className="mb-3 flex size-16 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 shadow-sm">
            <LockKeyhole className="size-6 text-blue-600" />
          </div>
          <CardTitle className="text-3xl font-bold tracking-tight text-slate-950">
            {isAilogy ? 'AILOGY' : 'Veritas'}
          </CardTitle>
          <CardDescription className="max-w-sm text-sm leading-6 text-slate-500">
            {isRegister
              ? `Tạo tài khoản mới cho hệ thống ${isAilogy ? 'AILOGY' : 'Veritas'}.`
              : `Đăng nhập bằng tài khoản của hệ thống ${isAilogy ? 'AILOGY' : 'Veritas'}.`}
          </CardDescription>
        </CardHeader>

        <CardContent className="px-6 pb-6 pt-0">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Workspace
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setAppMode('veritas')}
                  className={`h-10 rounded-lg text-sm font-semibold transition-all ${
                    !isAilogy
                      ? 'bg-white text-slate-950 shadow-sm ring-1 ring-slate-200'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Veritas
                </button>
                <button
                  type="button"
                  onClick={() => setAppMode('ailogy')}
                  className={`h-10 rounded-lg text-sm font-semibold transition-all ${
                    isAilogy
                      ? 'bg-white text-slate-950 shadow-sm ring-1 ring-slate-200'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  AILOGY
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                Account
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthView('login');
                    clearMessage();
                  }}
                  className={`h-10 rounded-lg text-sm font-semibold transition-all ${
                    !isRegister
                      ? 'bg-white text-slate-950 shadow-sm ring-1 ring-slate-200'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthView('register');
                    clearMessage();
                  }}
                  className={`h-10 rounded-lg text-sm font-semibold transition-all ${
                    isRegister
                      ? 'bg-white text-slate-950 shadow-sm ring-1 ring-slate-200'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Sign up
                </button>
              </div>
            </div>

            {(isAilogy || isRegister) && (
              <div className="space-y-2">
                <Label htmlFor="username" className="text-sm font-semibold text-slate-700">
                  Username
                </Label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="username"
                    type="text"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="your-username"
                    className="h-12 rounded-xl border-slate-200 bg-white pl-10 text-sm shadow-sm focus-visible:ring-2 focus-visible:ring-blue-200"
                    autoComplete="username"
                    required
                  />
                </div>
              </div>
            )}

            {!isAilogy && (
              <div className="space-y-2">
                <Label htmlFor="login-id" className="text-sm font-semibold text-slate-700">
                  Email
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="login-id"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@example.com"
                    className="h-12 rounded-xl border-slate-200 bg-white pl-10 text-sm shadow-sm focus-visible:ring-2 focus-visible:ring-blue-200"
                    autoComplete="email"
                    required
                  />
                </div>
              </div>
            )}

            {isRegister && !isAilogy && (
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="first-name" className="text-sm font-semibold text-slate-700">
                    First Name
                  </Label>
                  <Input
                    id="first-name"
                    value={firstName}
                    onChange={(event) => setFirstName(event.target.value)}
                    className="h-12 rounded-xl border-slate-200 bg-white text-sm shadow-sm focus-visible:ring-2 focus-visible:ring-blue-200"
                    placeholder="John"
                    autoComplete="given-name"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="last-name" className="text-sm font-semibold text-slate-700">
                    Last Name
                  </Label>
                  <Input
                    id="last-name"
                    value={lastName}
                    onChange={(event) => setLastName(event.target.value)}
                    className="h-12 rounded-xl border-slate-200 bg-white text-sm shadow-sm focus-visible:ring-2 focus-visible:ring-blue-200"
                    placeholder="Doe"
                    autoComplete="family-name"
                    required
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="login-password" className="text-sm font-semibold text-slate-700">
                Password
              </Label>
              <Input
                id="login-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="h-12 rounded-xl border-slate-200 bg-white text-sm shadow-sm focus-visible:ring-2 focus-visible:ring-blue-200"
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                placeholder={isRegister ? 'Create a password' : 'Enter your password'}
                required
              />
            </div>

            <Button
              type="submit"
              className="h-12 w-full rounded-xl bg-blue-600 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
              disabled={submitting}
            >
              {submitting && <Loader2 className="mr-2 size-4 animate-spin" />}
              {isRegister ? 'Create account' : 'Sign in'}
            </Button>

            {authMessage && (
              <div
                className={`flex items-start gap-2 rounded-xl px-3 py-3 text-sm ${
                  authMessage.includes('thành công')
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border border-destructive/20 bg-destructive/5 text-destructive'
                }`}
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{authMessage}</span>
              </div>
            )}
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
