import React, { useState } from 'react';
import { Lock, LogIn, MailCheck } from 'lucide-react';
import { translate } from '../../shared/localization/i18n.ts';
import type { LocaleMode } from '../../shared/localization/locale.ts';
import { nonEmptyPersianTextSchema, safeEmailSchema } from '../../shared/validation/primitives.ts';
import { getFirstZodErrorMessage } from '../../shared/validation/zodLocale.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { Button } from '../design-system/Button.tsx';
import { Dialog } from '../design-system/Dialog.tsx';
import { Input } from '../design-system/Input.tsx';
import { StatusBadge } from '../design-system/StatusBadge.tsx';
import { useToast } from '../design-system/ToastProvider.tsx';
import { useOptionalI18n } from '../theme/ThemeProvider.tsx';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  roleHint?: 'lawyer' | 'client';
}

type AuthTab = 'google' | 'email_login' | 'email_register' | 'reset';

function mapFirebaseAuthError(error: unknown, locale: LocaleMode): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return translate(locale, 'auth.errPopupClosed');
    case 'auth/operation-not-allowed':
      return translate(locale, 'auth.errOperationDisabled');
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return translate(locale, 'auth.errInvalidCredential');
    case 'auth/email-already-in-use':
      return translate(locale, 'auth.errEmailInUse');
    case 'auth/weak-password':
      return translate(locale, 'auth.errWeakPassword');
    case 'auth/too-many-requests':
      return translate(locale, 'auth.errTooManyRequests');
    default:
      return translate(locale, 'auth.errGeneric');
  }
}

export function AuthModal({
  open,
  onClose,
  onSuccess,
  roleHint = 'lawyer',
}: AuthModalProps) {
  const { locale, isEn, t } = useOptionalI18n();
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
        title: t('auth.googleSuccessTitle'),
        description: t('auth.googleSuccessDesc'),
      });
      onClose();
      onSuccess?.();
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err, locale));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedEmail = safeEmailSchema.safeParse(email);
    if (!parsedEmail.success) {
      setErrorMsg(getFirstZodErrorMessage(parsedEmail.error, locale, t('auth.errInvalidEmail')));
      return;
    }

    if (tab === 'reset') {
      setLoading(true);
      try {
        await sendPasswordReset(parsedEmail.data);
        notify({
          tone: 'success',
          title: t('auth.resetSentTitle'),
          description: t('auth.resetSentDesc'),
        });
        setTab('email_login');
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err, locale));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg(t('auth.errWeakPassword'));
      return;
    }

    setLoading(true);
    try {
      if (tab === 'email_register') {
        const parsedName = nonEmptyPersianTextSchema(2, 120).safeParse(displayName);
        if (!parsedName.success) {
          setErrorMsg(getFirstZodErrorMessage(parsedName.error, locale, t('auth.errInvalidName')));
          setLoading(false);
          return;
        }
        await registerWithEmail(parsedName.data, parsedEmail.data, password);
        setVerificationSent(true);
        notify({
          tone: 'info',
          title: t('auth.registerSentTitle'),
          description: t('auth.registerSentDesc'),
        });
      } else {
        await signInWithEmail(parsedEmail.data, password);
        notify({
          tone: 'success',
          title: t('auth.emailSuccessTitle'),
        });
        onClose();
        onSuccess?.();
      }
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err, locale));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={roleHint === 'client' ? t('auth.clientTitle') : t('auth.lawyerTitle')}
      description={t('auth.subtitle')}
    >
      <div className="flex flex-col gap-5">
        <div
          role="tablist"
          aria-label={t('auth.methodAria')}
          className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-[5px] border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]"
        >
          {(
            [
              ['google', t('auth.tabGoogle')],
              ['email_login', t('auth.tabEmailLogin')],
              ['email_register', t('auth.tabRegister')],
              ['reset', t('auth.tabReset')],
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
              className={`min-h-[38px] py-2 px-2 text-xs font-medium rounded-[4px] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#8C6623] dark:focus-visible:outline-[#D1AA63] ${
                tab === id
                  ? 'bg-[#FDFCF9] dark:bg-[#162032] text-[#0F172A] dark:text-[#F4EFE6] border border-[#D5CCB6] dark:border-[#2C3A52]'
                  : 'text-[#526071] dark:text-[#9AA8BA] border border-transparent hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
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
            <span>{t('auth.verificationBanner')}</span>
          </div>
        )}

        {tab === 'google' ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-[5px] border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('auth.googleTitle')}
                </span>
                <StatusBadge tone="success" label={t('auth.googleBadge')} />
              </div>
              <p className="text-xs text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
                {t('auth.googleDesc')}
              </p>
            </div>
            <Button
              size="lg"
              loading={loading}
              onClick={() => void handleGoogleSignIn()}
              icon={<LogIn className="h-4 w-4" aria-hidden="true" />}
              className="w-full"
            >
              {t('auth.googleBtn')}
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleEmailSubmit(e)} noValidate className="flex flex-col gap-4">
            {tab === 'email_register' && (
              <Input
                label={t('auth.fullNameLabel')}
                placeholder={t('auth.fullNamePlaceholder')}
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            )}
            <Input
              label={t('auth.emailLabel')}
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
                label={t('auth.passwordLabel')}
                type="password"
                dir="ltr"
                className={isEn ? 'text-start' : 'text-end'}
                placeholder={t('auth.passwordPlaceholder')}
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
                ? t('auth.submitLogin')
                : tab === 'email_register'
                  ? t('auth.submitRegister')
                  : t('auth.submitReset')}
            </Button>
          </form>
        )}
      </div>
    </Dialog>
  );
}
