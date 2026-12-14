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
import { formatJalaliDate, formatJalaliWeekday } from '../../shared/localization/jalali.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { AuthModal } from '../components/AuthModal.tsx';
import { BrandMark } from '../design-system/BrandMark.tsx';
import { Button } from '../design-system/Button.tsx';
import { Dialog } from '../design-system/Dialog.tsx';
import { PublicTopBar, type AppView } from '../layouts/PublicTopBar.tsx';
import { useOptionalTheme } from '../theme/ThemeProvider.tsx';

interface PublicEntryPageProps {
  onNavigate: (view: AppView, sectionId?: string) => void;
}

const CAPABILITIES_FA = [
  {
    index: 'I',
    orderFa: '۰۱',
    title: 'مدیریت پرونده‌ها و مراجع قضایی',
    detail:
      'تفکیک دقیق موکل، پرونده موقت و رسمی، مراحل دادرسی و شماره‌های دادگستری با تاریخچه مستند تغییر وضعیت.',
  },
  {
    index: 'II',
    orderFa: '۰۲',
    title: 'پذیرش موکل و پایش تعارض منافع',
    detail:
      'ثبت تقاضای مشاوره، استعلام خودکار تعارض منافع پیش از قبول وکالت، بررسی انسانی و تبدیل به موکل رسمی.',
  },
  {
    index: 'III',
    orderFa: '۰۳',
    title: 'مخزن خصوصی اسناد و تقویم جلالی',
    detail:
      'نگهداری اسناد محرمانه بدون نشانی عمومی، محاسبه مهلت‌های قانونی و زمان‌بندی جلسات با کنترل تداخل.',
  },
  {
    index: 'IV',
    orderFa: '۰۴',
    title: 'امور مالی دقیق و دستیار هوشمند',
    detail:
      'صورتحساب، اقساط و دفترکل ریال/تومان در کنار پیش‌نویس‌سازی هوشمند مشروط به بررسی و تایید وکیل.',
  },
] as const;

const CAPABILITIES_EN = [
  {
    index: 'I',
    orderFa: '01',
    title: 'Matters & Judicial Proceedings',
    detail:
      'Structured separation of clients, provisional and active matters, court stages, and auditable status transitions.',
  },
  {
    index: 'II',
    orderFa: '02',
    title: 'Client Intake & Conflict Checks',
    detail:
      'Consultation intake, automated conflict screening prior to representation, human review gating, and onboarding.',
  },
  {
    index: 'III',
    orderFa: '03',
    title: 'Private Document Vault & Calendar',
    detail:
      'Confidential document versioning with zero public URLs, statutory deadline calculations, and hearing conflict checks.',
  },
  {
    index: 'IV',
    orderFa: '04',
    title: 'Double-Entry Finance & AI Drafting',
    detail:
      'Integer IRR/IRT invoicing, installment schedules, and ledger controls alongside lawyer-approved AI legal drafting.',
  },
] as const;

const SECURITY_PILLARS_FA = [
  {
    title: 'جداسازی کامل داده‌های هر موسسه',
    detail:
      'هر موسسه حقوقی فضای مستقل دارد و هیچ کاربری بدون عضویت فعال و مجوز سمت در سرور به داده‌های دیگر دسترسی ندارد.',
  },
  {
    title: 'تفکیک یادداشت داخلی و پیام موکل',
    detail:
      'یادداشت‌های راهبردی وکلا در سطح پایگاه داده از پیام‌های پورتال موکل جدا نگه داشته می‌شوند تا خطای افشای سهوی رخ ندهد.',
  },
  {
    title: 'حاکمیت انسان بر تصمیم حقوقی',
    detail:
      'دستیار هوشمند جایگزین وکیل نیست؛ خروجی‌ها و محاسبه‌ها تنها پس از بازبینی و تایید صریح وکیل اعتبار نهایی می‌یابند.',
  },
] as const;

const SECURITY_PILLARS_EN = [
  {
    title: 'Strict Multi-Tenant Firm Isolation',
    detail:
      'Each law firm operates in an isolated tenant boundary enforced by server-side RBAC and Firestore security rules.',
  },
  {
    title: 'Internal Notes vs Client Messaging',
    detail:
      'Attorney strategy notes are isolated at the database layer from client-portal threads to prevent accidental disclosure.',
  },
  {
    title: 'Human-in-the-Loop Legal Control',
    detail:
      'AI assistance never replaces counsel; generated drafts, deadlines, and conflict determinations require explicit lawyer approval.',
  },
] as const;

export function PublicEntryPage({ onNavigate }: PublicEntryPageProps) {
  const { theme, toggleTheme, locale, toggleLocale } = useOptionalTheme();
  const isEn = locale === 'en';
  const { user, profile } = useAuth();

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authRoleHint, setAuthRoleHint] = useState<'lawyer' | 'client'>('lawyer');
  const [targetAfterAuth, setTargetAfterAuth] = useState<AppView>('workspace');
  const [consultDialogOpen, setConsultDialogOpen] = useState(false);
  const [imageError, setImageError] = useState(false);

  const todayLabel = isEn
    ? new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Tehran',
        weekday: 'long',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }).format(new Date())
    : `${formatJalaliWeekday(new Date())}، ${formatJalaliDate(new Date())}`;

  const capabilities = isEn ? CAPABILITIES_EN : CAPABILITIES_FA;
  const securityPillars = isEn ? SECURITY_PILLARS_EN : SECURITY_PILLARS_FA;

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
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-6 flex flex-col gap-6">
                <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <span className="font-editorial uppercase tracking-[0.14em] text-[#8C6623] dark:text-[#D1AA63] font-semibold">
                    {isEn ? 'Chambers Ledger' : 'سامانه مدیریت دفتر وکالت'}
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
                  className={`text-3xl sm:text-4xl lg:text-[2.75rem] font-bold leading-[1.32] tracking-tight text-[#0F172A] dark:text-[#F4EFE6] [text-wrap:balance] ${
                    isEn ? 'font-editorial' : ''
                  }`}
                >
                  {isEn
                    ? 'Precision legal automation for matter management, vaults, and client portals'
                    : 'اتوماسیون حقوقی دقیق برای مدیریت پرونده‌ها، اسناد و پورتال موکل'}
                </h1>

                <p className="text-[15px] sm:text-base text-[#475569] dark:text-[#CBD5E1] leading-[1.9] max-w-xl">
                  {isEn
                    ? 'Sina unifies every law-firm workflow — from client intake and conflict screening to court proceedings, Jalali deadlines, accounting, and secure client messaging.'
                    : 'سینا تمام جریان کار دفتر وکالت — از پذیرش و پایش تعارض منافع تا دادرسی، مهلت‌های جلالی، امور مالی و مکاتبات امن با موکل — را در یک میز کار آرام و منظم یکپارچه می‌کند.'}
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
                      ? isEn
                        ? 'Open Firm Workspace'
                        : 'ورود به میز کار موسسه'
                      : isEn
                        ? 'Sign In & Get Started'
                        : 'ورود و شروع به کار'}
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => setConsultDialogOpen(true)}
                  >
                    {isEn ? 'Client Portal' : 'پورتال موکل'}
                  </Button>
                </div>

                <div className="pt-6 mt-2 border-t border-[#DFD9CB] dark:border-[#222E42] grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {isEn ? 'Multi-Tenant' : 'چندموسسه‌ای'}
                    </p>
                    <p className="text-[#64748B] dark:text-[#94A3B8] mt-1">
                      {isEn ? 'Isolated firm data' : 'ایزوله‌سازی کامل داده‌ها'}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {isEn ? 'Jalali Calendar' : 'تقویم شمسی'}
                    </p>
                    <p className="text-[#64748B] dark:text-[#94A3B8] mt-1">
                      {isEn ? 'Deadlines & conflicts' : 'مهلت‌ها و تداخل جلسات'}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {isEn ? 'Role Separation' : 'تفکیک نقش'}
                    </p>
                    <p className="text-[#64748B] dark:text-[#94A3B8] mt-1">
                      {isEn ? 'Staff vs client isolation' : 'جداسازی وکیل و موکل'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6">
                <figure className="rounded-lg overflow-hidden border border-[#DFD9CB] dark:border-[#222E42] bg-[#101723]">
                  <div className="relative h-64 sm:h-92 lg:h-[430px]">
                    {!imageError ? (
                      <img
                        src={heroChambersImg}
                        alt={
                          isEn
                            ? 'Interior architectural view of Sina Legal Automation chambers'
                            : 'نمای داخلی دفتر حقوقی اتوماسیون حقوقی سینا'
                        }
                        onError={() => setImageError(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-[#101723] text-[#F4EFE6]">
                        <Scale className="h-10 w-10 text-[#D1AA63] mb-3" aria-hidden="true" />
                        <p className="text-sm font-medium">
                          {isEn ? 'Sina Legal Automation' : 'اتوماسیون حقوقی سینا'}
                        </p>
                      </div>
                    )}
                  </div>
                  <figcaption className="px-4 py-2.5 border-t border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#101723] flex items-center justify-between text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    <span className="font-editorial uppercase tracking-[0.14em] text-[#8C6623] dark:text-[#D1AA63]">
                      Sina Legal Practice Suite
                    </span>
                    <span className="tabular-nums">
                      {isEn ? 'Server Auth · RBAC · Audit Trail' : 'احراز هویت سرور · مجوز سمت‌محور'}
                    </span>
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
              {isEn ? 'Operational Architecture' : 'معماری عملیاتی سامانه'}
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F4EFE6] [text-wrap:balance]">
              {isEn
                ? 'Four foundational pillars of legal practice operations'
                : 'چهار ستون اصلی چرخه وکالت در یک ساختار شفاف'}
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
                  <span className="font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                    {item.orderFa}
                  </span>
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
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
                {isEn ? 'Connected Dual Environments' : 'دو محیط تخصصی متصل'}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F4EFE6] [text-wrap:balance]">
                {isEn
                  ? 'Clear separation between Firm Workspace and Client Portal'
                  : 'تفکیک دقیق میان میز کار وکیل و پورتال موکل'}
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#101723] p-7 lg:p-9 flex flex-col justify-between gap-7">
                <div className="flex flex-col gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63]">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                    <span>{isEn ? 'Legal Staff Workspace' : 'فضای کاری تیم حقوقی'}</span>
                  </div>
                  <h3 className="text-xl font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {isEn ? 'Attorney & Firm Management Workspace' : 'میز کار وکیل و مدیریت موسسه'}
                  </h3>
                  <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                    {isEn
                      ? 'Configure firm tenants, manage matters, private vaults, Jalali calendars, finance, team permissions, and audit trails in one place.'
                      : 'ایجاد موسسه حقوقی، مدیریت پرونده‌ها، اسناد محرمانه، تقویم جلالی، امور مالی، همکاران و بازبینی امنیتی در یک محیط یکپارچه.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-[#DFD9CB] dark:border-[#222E42]">
                  <Button onClick={() => handleOpenEntry('lawyer')}>
                    {isEn ? 'Enter Firm Workspace' : 'ورود به میز کار وکیل'}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => onNavigate('workspace', 'design-kit')}
                  >
                    {isEn ? 'View Design System' : 'مشاهده نظام طراحی'}
                  </Button>
                </div>
              </div>

              <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#101723] p-7 lg:p-9 flex flex-col justify-between gap-7">
                <div className="flex flex-col gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-[#14533C] dark:text-[#6EE7B7]">
                    <UserCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{isEn ? 'Dedicated Client Space' : 'پورتال اختصاصی موکلین'}</span>
                  </div>
                  <h3 className="text-xl font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {isEn ? 'Secure Client Portal' : 'پورتال امن موکل'}
                  </h3>
                  <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                    {isEn
                      ? 'Track authorized case progress, exchange requested files, view scheduled hearings, and review invoices via Sandbox testing without exposing internal notes.'
                      : 'پیگیری وضعیت پرونده‌های مجاز، دریافت و ارسال مدارک درخواستی، مشاهده جلسات پیش‌رو و پرداخت آزمایشی صورتحساب‌ها در بستری مجزا از یادداشت‌های داخلی.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-[#DFD9CB] dark:border-[#222E42]">
                  <Button variant="secondary" onClick={() => handleOpenEntry('client')}>
                    {isEn ? 'Client Sign In / Register' : 'ورود یا ثبت‌نام موکل'}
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
                {isEn ? 'Data Governance & Privilege' : 'حاکمیت داده و محرمانگی حقوقی'}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F4EFE6] [text-wrap:balance]">
                {isEn ? 'Core principles protecting client confidentiality' : 'اصول بنیادین حفاظت از اسرار موکلین'}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#475569] dark:text-[#94A3B8]">
              <ShieldCheck className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
              <span>
                {isEn
                  ? 'Role-enforced access controls and immutable audit logging'
                  : 'کنترل مجوز سمت‌محور در سرور و ثبت رخدادهای حساس'}
              </span>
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
                <p className="mt-2 text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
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
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {isEn
                ? 'Sina Legal Automation — Integrated matters, confidential document vaults, finance, and client portal'
                : 'اتوماسیون حقوقی سینا — مدیریت یکپارچه پرونده‌ها، اسناد محرمانه، امور مالی و پورتال موکل'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onNavigate('workspace', 'design-kit')}
            >
              {isEn ? 'Design System Lab' : 'آزمایشگاه نظام طراحی'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={toggleLocale}
            >
              {isEn ? 'فارسی (RTL)' : 'English (LTR)'}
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
              {theme === 'dark'
                ? isEn
                  ? 'Light Mode'
                  : 'حالت روشن'
                : isEn
                  ? 'Dark Mode'
                  : 'حالت تیره'}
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
        title={isEn ? 'Client Intake & Portal Access' : 'پذیرش موکل و ورود به پورتال'}
        description={
          isEn
            ? 'Consultation requests, conflict checks, and authenticated client portal access'
            : 'ثبت تقاضای مشاوره، پایش تعارض منافع و دسترسی موکل'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConsultDialogOpen(false)}>
              {isEn ? 'Close' : 'بستن'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setConsultDialogOpen(false);
                handleOpenEntry('client');
              }}
            >
              {isEn ? 'Client Sign In' : 'ورود موکل'}
            </Button>
            <Button
              onClick={() => {
                setConsultDialogOpen(false);
                handleOpenEntry('lawyer');
              }}
            >
              {isEn ? 'Counsel / Intake' : 'ورود وکیل / پذیرش'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
          {isEn
            ? 'To protect client confidentiality and prevent unverified submissions, client login and consultation intake take place inside your authenticated firm tenant.'
            : 'برای حفظ محرمانگی و جلوگیری از ثبت درخواست‌های نامعتبر، ورود موکلین و ثبت درخواست‌های مشاوره در فضای احرازهویت‌شده موسسه انجام می‌شود.'}
        </p>
      </Dialog>
    </div>
  );
}
