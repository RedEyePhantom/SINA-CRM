import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Lock,
  Moon,
  Scale,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import heroChambersImg from '../../assets/images/hero_legal_chambers_1796369621242.jpg';
import { useAuth } from '../auth/AuthContext.tsx';
import { AuthModal } from '../components/AuthModal.tsx';
import { BrandMark } from '../design-system/BrandMark.tsx';
import { Button } from '../design-system/Button.tsx';
import { Dialog } from '../design-system/Dialog.tsx';
import { PublicTopBar, type AppView } from '../layouts/PublicTopBar.tsx';
import { useOptionalI18n, useOptionalTheme } from '../theme/ThemeProvider.tsx';

interface PublicEntryPageProps {
  onNavigate: (view: AppView, sectionId?: string) => void;
}

export function PublicEntryPage({ onNavigate }: PublicEntryPageProps) {
  const { theme, toggleTheme } = useOptionalTheme();
  const { isEn, t, toggleLocale, formatDate, formatWeekday } = useOptionalI18n();
  const { user, profile } = useAuth();

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authRoleHint, setAuthRoleHint] = useState<'lawyer' | 'client'>('lawyer');
  const [targetAfterAuth, setTargetAfterAuth] = useState<AppView>('workspace');
  const [consultDialogOpen, setConsultDialogOpen] = useState(false);
  const [imageError, setImageError] = useState(false);

  const now = new Date();
  const todayLabel = `${formatWeekday(now)}${t('common.listSeparator')}${formatDate(now)}`;

  const capabilities = [
    {
      index: 'I',
      order: t('public.cap1Order'),
      title: t('public.cap1Title'),
      detail: t('public.cap1Detail'),
    },
    {
      index: 'II',
      order: t('public.cap2Order'),
      title: t('public.cap2Title'),
      detail: t('public.cap2Detail'),
    },
    {
      index: 'III',
      order: t('public.cap3Order'),
      title: t('public.cap3Title'),
      detail: t('public.cap3Detail'),
    },
    {
      index: 'IV',
      order: t('public.cap4Order'),
      title: t('public.cap4Title'),
      detail: t('public.cap4Detail'),
    },
  ] as const;

  const securityPillars = [
    { title: t('public.sec1Title'), detail: t('public.sec1Detail') },
    { title: t('public.sec2Title'), detail: t('public.sec2Detail') },
    { title: t('public.sec3Title'), detail: t('public.sec3Detail') },
  ] as const;

  const handleOpenEntry = (roleHint: 'lawyer' | 'client') => {
    const destination: AppView = roleHint === 'client' ? 'portal' : 'workspace';
    if (user && user.emailVerified) {
      onNavigate(destination, roleHint === 'client' ? 'portal-overview' : 'overview');
      return;
    }
    setAuthRoleHint(roleHint);
    setTargetAfterAuth(destination);
    setAuthModalOpen(true);
  };

  return (
    <div id="top" className="min-h-screen flex flex-col bg-[#F7F4EC] dark:bg-[#090E17]">
      <PublicTopBar
        onNavigate={onNavigate}
        onOpenAuthNotice={() => handleOpenEntry('lawyer')}
      />

      <main className="flex-1">
        {/* Hero Section: Old Money Editorial Chambers */}
        <section className="border-b border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#0D1420]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-22">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center lg:items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center gap-6">
                <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#526071] dark:text-[#9AA8BA]">
                  <span className="font-editorial uppercase tracking-[0.14em] text-[#8C6623] dark:text-[#D1AA63] font-semibold">
                    {t('public.heroEyebrow')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{todayLabel}</span>
                  {user && user.emailVerified && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#0F172A] dark:text-[#D1AA63] font-medium">
                        {profile?.displayName ?? user.email}
                      </span>
                    </>
                  )}
                </div>

                <h1
                  className={`text-3xl sm:text-4xl lg:text-[2.75rem] font-bold leading-[1.3] tracking-tight text-[#0F172A] dark:text-[#F4EFE6] [text-wrap:balance] ${
                    isEn ? 'font-editorial' : ''
                  }`}
                >
                  {t('public.heroTitle')}
                </h1>

                <p className="text-[15px] sm:text-base text-[#414E61] dark:text-[#CBD5E1] leading-[1.85] max-w-xl">
                  {t('public.heroDesc')}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    size="lg"
                    onClick={() => handleOpenEntry('lawyer')}
                    icon={
                      isEn ? (
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      )
                    }
                  >
                    {user && user.emailVerified
                      ? t('public.enterFirmCta')
                      : t('public.startCta')}
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => setConsultDialogOpen(true)}
                  >
                    {t('public.clientPortalCta')}
                  </Button>
                </div>

                <div className="pt-6 mt-2 border-t border-[#DFD9CB] dark:border-[#222E42] grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {t('public.pillarTenantTitle')}
                    </p>
                    <p className="text-[#526071] dark:text-[#9AA8BA] mt-1">
                      {t('public.pillarTenantDesc')}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {t('public.pillarCalendarTitle')}
                    </p>
                    <p className="text-[#526071] dark:text-[#9AA8BA] mt-1">
                      {t('public.pillarCalendarDesc')}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {t('public.pillarRbacTitle')}
                    </p>
                    <p className="text-[#526071] dark:text-[#9AA8BA] mt-1">
                      {t('public.pillarRbacDesc')}
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 flex flex-col">
                <figure className="flex-1 flex flex-col rounded-[6px] overflow-hidden border border-[#DFD9CB] dark:border-[#222E42] bg-[#101723]">
                  <div className="relative flex-1 min-h-64 sm:min-h-[360px] lg:min-h-[420px]">
                    {!imageError ? (
                      <img
                        src={heroChambersImg}
                        alt={t('public.heroImgAlt')}
                        referrerPolicy="no-referrer"
                        onError={() => setImageError(true)}
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-[#101723] text-[#F4EFE6]">
                        <Scale className="h-10 w-10 text-[#D1AA63] mb-3" aria-hidden="true" />
                        <p className="text-sm font-medium">{t('brand.name')}</p>
                      </div>
                    )}
                  </div>
                  <figcaption className="px-4 py-2.5 border-t border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#101723] flex items-center justify-between text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                    <span className="font-editorial uppercase tracking-[0.14em] text-[#8C6623] dark:text-[#D1AA63]">
                      {t('brand.wordmarkSub')}
                    </span>
                    <span className="tabular-nums">{t('public.heroCaptionRight')}</span>
                  </figcaption>
                </figure>
              </div>
            </div>
          </div>
        </section>

        {/* Core Operational Architecture: Quiet Hairline Grid */}
        <section id="capabilities" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-22">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] mb-2">
              {t('public.archEyebrow')}
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F4EFE6] [text-wrap:balance]">
              {t('public.archTitle')}
            </h2>
          </div>

          <div
            className={`grid grid-cols-1 md:grid-cols-2 border border-[#DFD9CB] dark:border-[#222E42] rounded-lg overflow-hidden bg-[#FDFCF9] dark:bg-[#101723] divide-y md:divide-y-0 md:divide-x ${
              isEn ? '' : 'md:divide-x-reverse'
            } divide-[#DFD9CB] dark:divide-[#222E42]`}
          >
            {capabilities.map((item, idx) => (
              <article
                key={item.index}
                className={`p-7 lg:p-9 flex flex-col gap-3 ${
                  idx >= 2 ? 'md:border-t md:border-[#DFD9CB] dark:md:border-[#222E42]' : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-editorial text-sm font-semibold tracking-[0.14em] text-[#8C6623] dark:text-[#D1AA63]">
                    {item.index}
                  </span>
                  <span className="font-mono tabular-nums text-[#526071] dark:text-[#9AA8BA]">
                    {item.order}
                  </span>
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
                  {item.detail}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Dual Experience: Architectural Split */}
        <section
          id="experiences"
          className="border-y border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#0D1420] py-16 lg:py-22"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <p className="text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] mb-2">
                {t('public.dualEyebrow')}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F4EFE6] [text-wrap:balance]">
                {t('public.dualTitle')}
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#101723] p-7 lg:p-9 flex flex-col justify-between gap-7">
                <div className="flex flex-col gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63]">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                    <span>{t('public.staffBadge')}</span>
                  </div>
                  <h3 className="text-xl font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {t('public.staffTitle')}
                  </h3>
                  <p className="text-sm text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
                    {t('public.staffDesc')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-[#DFD9CB] dark:border-[#222E42]">
                  <Button onClick={() => handleOpenEntry('lawyer')}>
                    {t('public.staffEnterBtn')}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => onNavigate('workspace', 'design-kit')}
                  >
                    {t('public.staffDesignBtn')}
                  </Button>
                </div>
              </div>

              <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#101723] p-7 lg:p-9 flex flex-col justify-between gap-7">
                <div className="flex flex-col gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-[#14533C] dark:text-[#6EE7B7]">
                    <UserCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{t('public.portalBadge')}</span>
                  </div>
                  <h3 className="text-xl font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {t('public.portalTitle')}
                  </h3>
                  <p className="text-sm text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
                    {t('public.portalDesc')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-[#DFD9CB] dark:border-[#222E42]">
                  <Button variant="secondary" onClick={() => handleOpenEntry('client')}>
                    {t('public.portalEnterBtn')}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Security Commitments: Minimal Hairline Columns */}
        <section id="security" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-22">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] mb-2">
                {t('public.secEyebrow')}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F4EFE6] [text-wrap:balance]">
                {t('public.secTitle')}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#414E61] dark:text-[#9AA8BA]">
              <ShieldCheck className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
              <span>{t('public.secSummary')}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {securityPillars.map((pillar) => (
              <div
                key={pillar.title}
                className="pt-5 border-t border-[#DFD9CB] dark:border-[#222E42]"
              >
                <Lock className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63] mb-3" aria-hidden="true" />
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {pillar.title}
                </h3>
                <p className="mt-2 text-sm text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
                  {pillar.detail}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#0D1420]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <BrandMark />
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
              {t('public.footerTagline')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onNavigate('workspace', 'design-kit')}
            >
              {t('public.footerDesignLabBtn')}
            </Button>
            <Button variant="outline" size="sm" onClick={toggleLocale}>
              {t('shell.switchLangFullLabel')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleTheme}
              icon={
                theme === 'dark' ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )
              }
            >
              {theme === 'dark' ? t('shell.themeLightMode') : t('shell.themeDarkMode')}
            </Button>
          </div>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        roleHint={authRoleHint}
        onSuccess={() =>
          onNavigate(
            targetAfterAuth,
            targetAfterAuth === 'portal' ? 'portal-overview' : 'overview',
          )
        }
      />

      <Dialog
        open={consultDialogOpen}
        onClose={() => setConsultDialogOpen(false)}
        title={t('public.consultTitle')}
        description={t('public.consultDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConsultDialogOpen(false)}>
              {t('common.close')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setConsultDialogOpen(false);
                handleOpenEntry('client');
              }}
            >
              {t('public.consultClientSignIn')}
            </Button>
            <Button
              onClick={() => {
                setConsultDialogOpen(false);
                handleOpenEntry('lawyer');
              }}
            >
              {t('public.consultCounselSignIn')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
          {t('public.consultBody')}
        </p>
      </Dialog>
    </div>
  );
}
