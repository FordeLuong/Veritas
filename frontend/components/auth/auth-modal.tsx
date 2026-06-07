'use client';

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useAuth, AuthView } from '@/lib/auth/context';
import { apiClient, AppMode } from '@/lib/api/client';
import { toast } from 'sonner';
import { Mail, Lock, User, Shield, ArrowLeft, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export function AuthModal() {
  const { isModalOpen, modalView, closeModal, setModalView, refreshUser, appMode } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Reset internal states when modal closes or view changes
  useEffect(() => {
    if (!isModalOpen) {
      // Clear fields when closing
      setPassword('');
      setOtp('');
    }
  }, [isModalOpen, modalView]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      if (appMode === 'ailogy') {
        await apiClient.login({ username, password });
      } else {
        await apiClient.login({ email, password, captchaToken: 'TEST_BYPASS_TOKEN' });
      }
      toast.success('Welcome back!');
      await refreshUser();
      closeModal();
    } catch (error: any) {
      toast.error(error.message || 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      if (appMode === 'ailogy') {
        await apiClient.register({ username, password });
        toast.success('Registration successful! Please login.');
      } else {
        await apiClient.register({ email, password, firstName, lastName, username, captchaToken: 'TEST_BYPASS_TOKEN' });
        toast.success('Registration successful! Please login.');
      }
      setModalView('login');
    } catch (error: any) {
      toast.error(error.message || 'Registration failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      await apiClient.verifyOTP(email, otp);
      toast.success('Account verified! Please login.');
      setModalView('login');
    } catch (error: any) {
      toast.error(error.message || 'Verification failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      await apiClient.forgotPassword(email);
      toast.success('Reset code sent to your email!');
      setModalView('reset-password');
    } catch (error: any) {
      toast.error(error.message || 'Failed to send reset code');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      await apiClient.resetPassword({ email, otp, password: newPassword });
      toast.success('Password updated successfully!');
      setModalView('login');
    } catch (error: any) {
      toast.error(error.message || 'Reset failed');
    } finally {
      setIsLoading(false);
    }
  };

  const renderLoginForm = () => {
    const isAilogy = appMode === 'ailogy';

    return (
      <form onSubmit={handleLogin} className="space-y-4 pt-4">
        <div className="space-y-2">
          <Label htmlFor="login-email">{isAilogy ? 'Username' : 'Email'}</Label>
          <div className="relative">
            {isAilogy ? (
               <User className="absolute left-3 top-3 size-4 text-muted-foreground" />
            ) : (
               <Mail className="absolute left-3 top-3 size-4 text-muted-foreground" />
            )}
            <Input 
              id="login-id" 
              placeholder={isAilogy ? "your-username" : "name@example.com"} 
              type={isAilogy ? "text" : "email"} 
              className="pl-10" 
              value={isAilogy ? username : email}
              onChange={(e) => isAilogy ? setUsername(e.target.value) : setEmail(e.target.value)}
              required 
            />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="login-password">Password</Label>
            {!isAilogy && (
              <button 
                type="button" 
                onClick={() => setModalView('forgot-password')}
                className="text-xs text-primary hover:underline"
              >
                Forgot password?
              </button>
            )}
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input 
              id="login-password" 
              type="password" 
              className="pl-10"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required 
            />
          </div>
        </div>
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading && <Loader2 className="mr-2 size-4 animate-spin" />}
          Sign In
        </Button>
      </form>
    );
  };

  const renderRegisterForm = () => {
    const isAilogy = appMode === 'ailogy';

    return (
      <form onSubmit={handleRegister} className="space-y-4 pt-4">
        {!isAilogy && (
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="first-name">First Name</Label>
              <Input 
                id="first-name" 
                placeholder="John" 
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required 
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="last-name">Last Name</Label>
              <Input 
                id="last-name" 
                placeholder="Doe" 
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                required 
              />
            </div>
          </div>
        )}
        
        <div className="space-y-2">
          <Label htmlFor="username">Username</Label>
          <div className="relative">
            <User className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input 
              id="username" 
              placeholder="johndoe" 
              className="pl-10" 
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required 
            />
          </div>
        </div>

        {!isAilogy && (
          <div className="space-y-2">
            <Label htmlFor="reg-email">Email</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-3 size-4 text-muted-foreground" />
              <Input 
                id="reg-email" 
                placeholder="name@example.com" 
                type="email" 
                className="pl-10" 
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required 
              />
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="reg-password">Password</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input 
              id="reg-password" 
              type="password" 
              className="pl-10" 
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required 
            />
          </div>
        </div>
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading && <Loader2 className="mr-2 size-4 animate-spin" />}
          Create Account
        </Button>
      </form>
    );
  };

  const renderOTPForm = () => (
    <form onSubmit={handleVerifyOTP} className="space-y-4 py-4">
      <div className="text-center space-y-2">
        <Shield className="mx-auto size-12 text-primary opacity-80" />
        <p className="text-sm text-muted-foreground">
          We've sent a 6-digit code to <strong>{email}</strong>
        </p>
      </div>
      <div className="space-y-2 text-center">
        <Label htmlFor="otp">Verification Code</Label>
        <Input 
          id="otp" 
          placeholder="000000" 
          className="text-center text-2xl tracking-[0.5em]" 
          maxLength={6}
          value={otp}
          onChange={(e) => setOtp(e.target.value)}
          required 
        />
      </div>
      <Button type="submit" className="w-full" disabled={isLoading}>
        {isLoading && <Loader2 className="mr-2 size-4 animate-spin" />}
        Verify Account
      </Button>
      <Button 
        variant="ghost" 
        className="w-full" 
        onClick={() => setModalView('register')}
        disabled={isLoading}
      >
        Back to Registration
      </Button>
    </form>
  );

  const renderForgotPassword = () => (
    <form onSubmit={handleForgotPassword} className="space-y-4 py-4">
      <div className="space-y-2">
        <Label htmlFor="forgot-email">Email Address</Label>
        <div className="relative">
          <Mail className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input 
            id="forgot-email" 
            placeholder="name@example.com" 
            type="email" 
            className="pl-10" 
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required 
          />
        </div>
        <p className="text-xs text-muted-foreground">
          We'll send you a temporary code to reset your password.
        </p>
      </div>
      <Button type="submit" className="w-full" disabled={isLoading}>
        {isLoading && <Loader2 className="mr-2 size-4 animate-spin" />}
        Send Reset Code
      </Button>
      <button 
        type="button" 
        onClick={() => setModalView('login')}
        className="flex items-center justify-center w-full text-sm text-muted-foreground hover:text-primary transition-colors"
      >
        <ArrowLeft className="mr-2 size-3" /> Back to Login
      </button>
    </form>
  );

  const renderResetPassword = () => (
    <form onSubmit={handleResetPassword} className="space-y-4 py-4">
       <div className="space-y-2 text-center">
        <Label htmlFor="reset-otp">Reset Code</Label>
        <Input 
          id="reset-otp" 
          placeholder="000000" 
          className="text-center text-2xl tracking-[0.5em]" 
          maxLength={6}
          value={otp}
          onChange={(e) => setOtp(e.target.value)}
          required 
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="new-password">New Password</Label>
        <div className="relative">
          <Lock className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input 
            id="new-password" 
            type="password" 
            className="pl-10" 
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required 
          />
        </div>
      </div>
      <Button type="submit" className="w-full" disabled={isLoading}>
        {isLoading && <Loader2 className="mr-2 size-4 animate-spin" />}
        Reset Password
      </Button>
    </form>
  );

  return (
    <Dialog open={isModalOpen} onOpenChange={(open) => !open && closeModal()}>
      <DialogContent className={cn(
        "sm:max-w-[400px] border-border/40 bg-background/80 backdrop-blur-2xl shadow-2xl",
        "dark:bg-slate-950/80"
      )}>
        <DialogHeader className="pb-2">
          <DialogTitle className="text-2xl font-bold tracking-tight text-center">
            {appMode === 'ailogy' ? 'AILOGY' : 'Veritas'}
          </DialogTitle>
          <DialogDescription className="text-center">
            {modalView === 'login' || modalView === 'register' ? 'Access your document intelligence platform' : 
             modalView === 'otp' ? 'Check your inbox for the code' :
             modalView === 'forgot-password' ? 'Recover access to your account' : 'Choose a strong new password'}
          </DialogDescription>
        </DialogHeader>

        {(modalView === 'login' || modalView === 'register') ? (
          <Tabs value={modalView} onValueChange={(v) => setModalView(v as AuthView)} className="w-full">
            <TabsList className="grid w-full grid-cols-2 bg-muted/50 p-1">
              <TabsTrigger value="login">Login</TabsTrigger>
              <TabsTrigger value="register">Register</TabsTrigger>
            </TabsList>
            <TabsContent value="login">
              {renderLoginForm()}
            </TabsContent>
            <TabsContent value="register">
              {renderRegisterForm()}
            </TabsContent>
          </Tabs>
        ) : modalView === 'otp' ? (
          renderOTPForm()
        ) : modalView === 'forgot-password' ? (
          renderForgotPassword()
        ) : (
          renderResetPassword()
        )}

        <div className="mt-4 text-center text-xs text-muted-foreground">
          By continuing, you agree to our Terms of Service and Privacy Policy.
        </div>
      </DialogContent>
    </Dialog>
  );
}
