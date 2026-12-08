import React, { useState } from 'react';
import { Lock, LogIn, MailCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext.tsx';
import { Button } from '../design-system/Button.tsx';
import { Dialog } from '../design-system/Dialog.tsx';
import { Input } from '../design-system/Input.tsx';
import { StatusBadge } from '../design-system/StatusBadge.tsx';
import { useToast } from '../design-system/ToastProvider.tsx';
import { nonEmptyPersianTextSchema, safeEmailSchema } from '../../shared/validation/primitives.ts';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  roleHint?: 'lawyer' | 'client';
}

type AuthTab = 'google' | 'email_login' | 'email_register' | 'reset';

function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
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
        title: 'ورود با موفقیت انجام شد',
        description: 'نشست شما با تاییدیه سرور برقرار شد.',
      });
      onClose();
      onSuccess?.();
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedEmail = safeEmailSchema.safeParse(email);
    if (!parsedEmail.success) {
      setErrorMsg(parsedEmail.error.issues[0]?.message ?? 'ایمیل معتبر نیست.');
      return;
    }

    if (tab === 'reset') {
      setLoading(true);
      try {
        await sendPasswordReset(parsedEmail.data);
        notify({
          tone: 'success',
          title: 'ایمیل بازیابی ارسال شد',
          description: 'در صورت وجود حساب، پیوند بازیابی به ایمیل شما ارسال می‌شود.',
        });
        setTab('email_login');
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg('رمز عبور باید حداقل ۶ کاراکتر باشد.');
      return;
    }

    setLoading(true);
    try {
      if (tab === 'email_register') {
        const parsedName = nonEmptyPersianTextSchema(2, 120).safeParse(displayName);
        if (!parsedName.success) {
          setErrorMsg(parsedName.error.issues[0]?.message ?? 'نام کامل معتبر نیست.');
          setLoading(false);
          return;
        }
        await registerWithEmail(parsedName.data, parsedEmail.data, password);
        setVerificationSent(true);
        notify({
          tone: 'info',
          title: 'ایمیل تایید ارسال شد',
          description: 'لطفاً ایمیل خود را تایید کنید و سپس وارد شوید.',
        });
      } else {
        await signInWithEmail(parsedEmail.data, password);
        notify({ tone: 'success', title: 'ورود به حساب انجام شد' });
        onClose();
        onSuccess?.();
      }
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={roleHint === 'client' ? 'ورود و ثبت‌نام موکل' : 'ورود به میز کار وکلا و همکاران'}
      description="احراز هویت امن مبتنی بر Firebase و بررسی مجوز در سرور"
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-lg bg-[#F4F3EE] dark:bg-[#172030]">
          {(
            [
              ['google', 'حساب گوگل'],
              ['email_login', 'ورود ایمیلی'],
              ['email_register', 'ثبت‌نام'],
              ['reset', 'بازیابی رمز'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setErrorMsg(null);
              }}
              className={`py-2 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                tab === id
                  ? 'bg-white dark:bg-[#111827] text-[#111827] dark:text-[#F8FAFC] shadow-2xs'
                  : 'text-[#6B7280] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-[#FECACA] dark:border-[#632623] bg-[#FEF2F2] dark:bg-[#2B1212] p-3 text-xs text-[#B91C1C] dark:text-[#FCA5A5] leading-relaxed"
          >
            {errorMsg}
          </div>
        )}

        {verificationSent && (
          <div className="rounded-lg border border-[#A7F3D0] dark:border-[#175148] bg-[#ECFDF5] dark:bg-[#0D2B24] p-3 text-xs text-[#047857] dark:text-[#6EE7B7] flex items-start gap-2">
            <MailCheck className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              ایمیل تایید ارسال شد. پس از تایید نشانی ایمیل خود، با همین مشخصات وارد سامانه شوید.
            </span>
          </div>
        )}

        {tab === 'google' ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-lg border border-[#E6E4DD] dark:border-[#1F293D] bg-[#FAF9F6] dark:bg-[#0D1420] p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#111827] dark:text-[#F8FAFC]">
                  ورود یکپارچه با حساب Google
                </span>
                <StatusBadge tone="success" label="پیشنهادی" />
              </div>
              <p className="text-xs text-[#4B5563] dark:text-[#CBD5E1] leading-relaxed">
                بلافاصله پس از تایید گوگل، حساب شما همگام‌سازی و دسترسی‌های مجاز فعال می‌شود.
              </p>
            </div>
            <Button
              size="lg"
              loading={loading}
              onClick={() => void handleGoogleSignIn()}
              icon={<LogIn className="h-4 w-4" aria-hidden="true" />}
              className="w-full"
            >
              ادامه با Google
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleEmailSubmit(e)} className="flex flex-col gap-4">
            {tab === 'email_register' && (
              <Input
                label="نام و نام خانوادگی"
                placeholder="مثلاً: علیرضا کریمی"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            )}
            <Input
              label="نشانی ایمیل"
              type="email"
              dir="ltr"
              className="text-end"
              placeholder="name@firm.ir"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {tab !== 'reset' && (
              <Input
                label="رمز عبور"
                type="password"
                dir="ltr"
                className="text-end"
                placeholder="حداقل ۶ کاراکتر"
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
                ? 'ورود با ایمیل'
                : tab === 'email_register'
                  ? 'ثبت‌نام و ارسال ایمیل تایید'
                  : 'ارسال پیوند بازیابی رمز عبور'}
            </Button>
          </form>
        )}
      </div>
    </Dialog>
  );
}
