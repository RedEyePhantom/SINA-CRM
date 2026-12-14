import React, { useState } from 'react';
import { Lock, LogIn, MailCheck } from 'lucide-react';
import { nonEmptyPersianTextSchema, safeEmailSchema } from '../../shared/validation/primitives.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { Button } from '../design-system/Button.tsx';
import { Dialog } from '../design-system/Dialog.tsx';
import { Input } from '../design-system/Input.tsx';
import { StatusBadge } from '../design-system/StatusBadge.tsx';
import { useToast } from '../design-system/ToastProvider.tsx';
import { useOptionalTheme } from '../theme/ThemeProvider.tsx';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  roleHint?: 'lawyer' | 'client';
}

type AuthTab = 'google' | 'email_login' | 'email_register' | 'reset';

function mapFirebaseAuthError(error: unknown, isEn: boolean): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  if (isEn) {
    switch (code) {
      case 'auth/popup-closed-by-user':
        return 'Google sign-in popup was closed. Please try again.';
      case 'auth/operation-not-allowed':
        return 'Email/password sign-in is disabled in Firebase Console. Use Google Sign-In or enable it first.';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Invalid email address or password.';
      case 'auth/email-already-in-use':
        return 'This email address is already registered.';
      case 'auth/weak-password':
        return 'Password must be at least 6 characters.';
      case 'auth/too-many-requests':
        return 'Too many failed attempts. Please wait a moment.';
      default:
        return 'Authentication failed. Please try again.';
    }
  }
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'پنجره ورود گوگل بسته شد. در صورت نیاز دوباره تلاش کنید.';
    case 'auth/operation-not-allowed':
      return 'ورود با ایمیل و رمز عبور هنوز در Firebase Console فعال نشده است. لطفاً از ورود با گوگل استفاده کنید یا روش ایمیل/رمز عبور را در کنسول Firebase فعال نمایید.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'ایمیل یا رمز عبور صحیح نیست.';
    case 'auth/email-already-in-use':
      return 'این نشانی ایمیل قبلاً ثبت شده است.';
    case 'auth/weak-password':
      return 'رمز عبور باید حداقل ۶ کاراکتر باشد.';
    case 'auth/too-many-requests':
      return 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً کمی صبر کنید.';
    default:
      return 'احراز هویت انجام نشد. لطفاً دوباره تلاش کنید.';
  }
}

export function AuthModal({
  open,
  onClose,
  onSuccess,
  roleHint = 'lawyer',
}: AuthModalProps) {
  const { locale } = useOptionalTheme();
  const isEn = locale === 'en';
  const { signInWithGoogle, signInWithEmail, registerWithEmail, sendPasswordReset } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState<AuthTab>('google');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
      notify({
        tone: 'success',
        title: isEn ? 'Signed in successfully' : 'ورود با موفقیت انجام شد',
        description: isEn
          ? 'Your session has been verified with the server.'
          : 'نشست شما با تاییدیه سرور برقرار شد.',
      });
      onClose();
      onSuccess?.();
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err, isEn));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedEmail = safeEmailSchema.safeParse(email);
    if (!parsedEmail.success) {
      setErrorMsg(
        isEn
          ? 'Please enter a valid email address.'
          : parsedEmail.error.issues[0]?.message ?? 'ایمیل معتبر نیست.',
      );
      return;
    }

    if (tab === 'reset') {
      setLoading(true);
      try {
        await sendPasswordReset(parsedEmail.data);
        notify({
          tone: 'success',
          title: isEn ? 'Reset link sent' : 'ایمیل بازیابی ارسال شد',
          description: isEn
            ? 'If an account exists, a password reset link will arrive shortly.'
            : 'در صورت وجود حساب، پیوند بازیابی به ایمیل شما ارسال می‌شود.',
        });
        setTab('email_login');
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err, isEn));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg(
        isEn ? 'Password must be at least 6 characters.' : 'رمز عبور باید حداقل ۶ کاراکتر باشد.',
      );
      return;
    }

    setLoading(true);
    try {
      if (tab === 'email_register') {
        const parsedName = nonEmptyPersianTextSchema(2, 120).safeParse(displayName);
        if (!parsedName.success) {
          setErrorMsg(
            isEn
              ? 'Full name must be between 2 and 120 characters.'
              : parsedName.error.issues[0]?.message ?? 'نام کامل معتبر نیست.',
          );
          setLoading(false);
          return;
        }
        await registerWithEmail(parsedName.data, parsedEmail.data, password);
        setVerificationSent(true);
        notify({
          tone: 'info',
          title: isEn ? 'Verification email sent' : 'ایمیل تایید ارسال شد',
          description: isEn
            ? 'Please verify your email address before signing in.'
            : 'لطفاً ایمیل خود را تایید کنید و سپس وارد شوید.',
        });
      } else {
        await signInWithEmail(parsedEmail.data, password);
        notify({
          tone: 'success',
          title: isEn ? 'Signed in to your account' : 'ورود به حساب انجام شد',
        });
        onClose();
        onSuccess?.();
      }
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err, isEn));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        roleHint === 'client'
          ? isEn
            ? 'Client Portal Sign In'
            : 'ورود و ثبت‌نام موکل'
          : isEn
            ? 'Chambers & Staff Sign In'
            : 'ورود به میز کار وکلا و همکاران'
      }
      description={
        isEn
          ? 'Firebase-backed authentication with server-side tenant authorization'
          : 'احراز هویت امن مبتنی بر Firebase و بررسی مجوز در سرور'
      }
    >
      <div className="flex flex-col gap-5">
        <div
          role="tablist"
          aria-label={isEn ? 'Authentication method' : 'روش احراز هویت'}
          className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]"
        >
          {(
            [
              ['google', isEn ? 'Google' : 'حساب گوگل'],
              ['email_login', isEn ? 'Email' : 'ورود ایمیلی'],
              ['email_register', isEn ? 'Register' : 'ثبت‌نام'],
              ['reset', isEn ? 'Reset' : 'بازیابی رمز'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setErrorMsg(null);
              }}
              className={`min-h-[40px] py-2 px-2 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
                tab === id
                  ? 'bg-[#FDFCF9] dark:bg-[#162032] text-[#0F172A] dark:text-[#F4EFE6] border border-[#DFD9CB] dark:border-[#2C3A52]'
                  : 'text-[#526071] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-md border border-[#ECC5C2] dark:border-[#592323] bg-[#FCF2F2] dark:bg-[#271111] p-3 text-xs text-[#991B1B] dark:text-[#FCA5A5] leading-relaxed"
          >
            {errorMsg}
          </div>
        )}

        {verificationSent && (
          <div className="rounded-md border border-[#B8DEC9] dark:border-[#1E4B3B] bg-[#EFF8F3] dark:bg-[#0D231C] p-3 text-xs text-[#14533C] dark:text-[#6EE7B7] flex items-start gap-2">
            <MailCheck className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              {isEn
                ? 'Verification email sent. Verify your inbox and sign in again.'
                : 'ایمیل تایید ارسال شد. پس از تایید نشانی ایمیل خود، با همین مشخصات وارد سامانه شوید.'}
            </span>
          </div>
        )}

        {tab === 'google' ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                  {isEn ? 'Continue with Google Account' : 'ورود یکپارچه با حساب Google'}
                </span>
                <StatusBadge tone="success" label={isEn ? 'Recommended' : 'پیشنهادی'} />
              </div>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                {isEn
                  ? 'Instant token verification and firm membership synchronization.'
                  : 'بلافاصله پس از تایید گوگل، حساب شما همگام‌سازی و دسترسی‌های مجاز فعال می‌شود.'}
              </p>
            </div>
            <Button
              size="lg"
              loading={loading}
              onClick={() => void handleGoogleSignIn()}
              icon={<LogIn className="h-4 w-4" aria-hidden="true" />}
              className="w-full"
            >
              {isEn ? 'Continue with Google' : 'ادامه با Google'}
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleEmailSubmit(e)} noValidate className="flex flex-col gap-4">
            {tab === 'email_register' && (
              <Input
                label={isEn ? 'Full Name' : 'نام و نام خانوادگی'}
                placeholder={isEn ? 'e.g. Alireza Karimi' : 'مثلاً: علیرضا کریمی'}
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            )}
            <Input
              label={isEn ? 'Email Address' : 'نشانی ایمیل'}
              type="email"
              dir="ltr"
              className={isEn ? 'text-start' : 'text-end'}
              placeholder="name@firm.ir"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {tab !== 'reset' && (
              <Input
                label={isEn ? 'Password' : 'رمز عبور'}
                type="password"
                dir="ltr"
                className={isEn ? 'text-start' : 'text-end'}
                placeholder={isEn ? 'Minimum 6 characters' : 'حداقل ۶ کاراکتر'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
            <Button
              type="submit"
              loading={loading}
              icon={<Lock className="h-4 w-4" aria-hidden="true" />}
              className="w-full"
            >
              {tab === 'email_login'
                ? isEn
                  ? 'Sign In with Email'
                  : 'ورود با ایمیل'
                : tab === 'email_register'
                  ? isEn
                    ? 'Register & Verify Email'
                    : 'ثبت‌نام و ارسال ایمیل تایید'
                  : isEn
                    ? 'Send Password Reset Link'
                    : 'ارسال پیوند بازیابی رمز عبور'}
            </Button>
          </form>
        )}
      </div>
    </Dialog>
  );
}
