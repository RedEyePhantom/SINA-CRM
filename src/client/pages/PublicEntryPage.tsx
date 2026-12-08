import { useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Lock,
  Moon,
  Scale,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext.tsx';
import { AuthModal } from '../components/AuthModal.tsx';
import { BrandMark } from '../design-system/BrandMark.tsx';
import { Button } from '../design-system/Button.tsx';
import { Dialog } from '../design-system/Dialog.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { formatJalaliDate, formatJalaliWeekday } from '../../shared/localization/jalali.ts';
import { PublicTopBar, type AppView } from '../layouts/PublicTopBar.tsx';

interface PublicEntryPageProps {
  onNavigate: (view: AppView, sectionId?: string) => void;
}

const CAPABILITIES = [
  {
    index: '۰۱',
    title: 'مدیریت پرونده‌ها و مراجع قضایی',
    detail:
      'تفکیک دقیق موکل، پرونده موقت و رسمی، مراحل دادرسی و شماره‌های دادگستری با تاریخچه مستند تغییر وضعیت.',
  },
  {
    index: '۰۲',
    title: 'پذیرش موکل و پایش تعارض منافع',
    detail:
      'ثبت تقاضای مشاوره، استعلام خودکار تعارض منافع پیش از قبول وکالت، بررسی انسانی و تبدیل به موکل رسمی.',
  },
  {
    index: '۰۳',
    title: 'مخزن خصوصی اسناد و تقویم جلالی',
    detail:
      'نگهداری اسناد محرمانه بدون نشانی عمومی، محاسبه مهلت‌های قانونی و زمان‌بندی جلسات با کنترل تداخل.',
  },
  {
    index: '۰۴',
    title: 'امور مالی دقیق و دستیار هوشمند',
    detail:
      'صورتحساب، اقساط و دفترکل ریال/تومان در کنار پیش‌نویس‌سازی هوشمند مشروط به بررسی و تایید وکیل.',
  },
] as const;

const SECURITY_PILLARS = [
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

export function PublicEntryPage({ onNavigate }: PublicEntryPageProps) {
  const { theme, toggleTheme } = useTheme();
  const { user, profile } = useAuth();

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authRoleHint, setAuthRoleHint] = useState<'lawyer' | 'client'>('lawyer');
  const [targetAfterAuth, setTargetAfterAuth] = useState<AppView>('workspace');
  const [consultDialogOpen, setConsultDialogOpen] = useState(false);
  const [imageError, setImageError] = useState(false);

  const todayLabel = `${formatJalaliWeekday(new Date())}، ${formatJalaliDate(new Date())}`;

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
    <div id="top" className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#0A0F18]">
      <PublicTopBar
        onNavigate={onNavigate}
        onOpenAuthNotice={() => handleOpenEntry('lawyer')}
      />

      <main className="flex-1">
        {/* Hero Section: Serene Architectural Legal Minimalism */}
        <section className="border-b border-[#E6E4DD] dark:border-[#1F293D] bg-white dark:bg-[#0D1420]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 lg:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center">
              <div className="lg:col-span-6 flex flex-col gap-6">
                <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#6B7280] dark:text-[#94A3B8]">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#A87B2D] dark:bg-[#CFA55B]" aria-hidden="true" />
                  <span>{todayLabel}</span>
                  {user && user.emailVerified && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#111827] dark:text-[#CFA55B] font-medium">
                        {profile?.displayName ?? user.email}
                      </span>
                    </>
                  )}
                </div>

                <h1 className="text-3xl sm:text-4xl lg:text-[2.65rem] font-bold leading-[1.35] tracking-tight text-[#111827] dark:text-[#F8FAFC] [text-wrap:balance]">
                  اتوماسیون حقوقی دقیق برای مدیریت پرونده‌ها، اسناد و پورتال موکل
                </h1>

                <p className="text-[15px] sm:text-base text-[#4B5563] dark:text-[#CBD5E1] leading-[1.9] max-w-xl">
                  سینا تمام جریان کار دفتر وکالت — از پذیرش و پایش تعارض منافع تا دادرسی، مهلت‌های جلالی، امور مالی و مکاتبات امن با موکل — را در یک میز کار آرام و منظم یکپارچه می‌کند.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button
                    size="lg"
                    onClick={() => handleOpenEntry('lawyer')}
                    icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
                  >
                    {user && user.emailVerified ? 'ورود به میز کار موسسه' : 'ورود و شروع به کار'}
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={() => setConsultDialogOpen(true)}
                  >
                    پورتال موکل
                  </Button>
                </div>

                <div className="pt-6 mt-2 border-t border-[#E6E4DD] dark:border-[#1F293D] grid grid-cols-3 gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#111827] dark:text-[#F8FAFC]">چندموسسه‌ای</p>
                    <p className="text-[#6B7280] dark:text-[#94A3B8] mt-1">ایزوله‌سازی کامل داده‌ها</p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#111827] dark:text-[#F8FAFC]">تقویم شمسی</p>
                    <p className="text-[#6B7280] dark:text-[#94A3B8] mt-1">مهلت‌ها و تداخل جلسات</p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#111827] dark:text-[#F8FAFC]">تفکیک نقش</p>
                    <p className="text-[#6B7280] dark:text-[#94A3B8] mt-1">جداسازی وکیل و موکل</p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="relative h-72 sm:h-96 lg:h-[460px] rounded-xl overflow-hidden border border-[#E6E4DD] dark:border-[#1F293D] bg-[#111827]">
                  {!imageError ? (
                    <img
                      src="/src/assets/images/hero_legal_chambers_1796369621242.jpg"
                      alt="نمای داخلی دفتر حقوقی اتوماسیون حقوقی سینا"
                      referrerPolicy="no-referrer"
                      onError={() => setImageError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-[#111827] to-[#1F2937] text-[#F8FAFC]">
                      <Scale className="h-10 w-10 text-[#CFA55B] mb-3" aria-hidden="true" />
                      <p className="text-sm font-medium">اتوماسیون حقوقی سینا</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Operational Architecture: Quiet Hairline Grid */}
        <section id="capabilities" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-medium text-[#8E6622] dark:text-[#CFA55B] mb-2">
              معماری عملیاتی سامانه
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] dark:text-[#F8FAFC] [text-wrap:balance]">
              چهار ستون اصلی چرخه وکالت در یک ساختار شفاف
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 border border-[#E6E4DD] dark:border-[#1F293D] rounded-xl overflow-hidden bg-white dark:bg-[#111827] divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-[#E6E4DD] dark:divide-[#1F293D]">
            {CAPABILITIES.map((item, idx) => (
              <article
                key={item.index}
                className={`p-7 lg:p-9 flex flex-col gap-3 ${
                  idx >= 2 ? 'md:border-t md:border-[#E6E4DD] dark:md:border-[#1F293D]' : ''
                }`}
              >
                <span className="text-xs font-mono tabular-nums font-semibold text-[#A87B2D] dark:text-[#CFA55B]">
                  {item.index}
                </span>
                <h3 className="text-lg font-semibold text-[#111827] dark:text-[#F8FAFC]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#4B5563] dark:text-[#CBD5E1] leading-relaxed">
                  {item.detail}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Dual Experience: Architectural Split */}
        <section
          id="experiences"
          className="border-y border-[#E6E4DD] dark:border-[#1F293D] bg-white dark:bg-[#0D1420] py-16 lg:py-24"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <p className="text-xs font-medium text-[#8E6622] dark:text-[#CFA55B] mb-2">
                دو محیط تخصصی متصل
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] dark:text-[#F8FAFC] [text-wrap:balance]">
                تفکیک دقیق میان میز کار وکیل و پورتال موکل
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-xl border border-[#E6E4DD] dark:border-[#1F293D] bg-[#FAF9F6] dark:bg-[#111827] p-7 lg:p-9 flex flex-col justify-between gap-7">
                <div className="flex flex-col gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-[#8E6622] dark:text-[#CFA55B]">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                    <span>فضای کاری تیم حقوقی</span>
                  </div>
                  <h3 className="text-xl font-semibold text-[#111827] dark:text-[#F8FAFC]">
                    میز کار وکیل و مدیریت موسسه
                  </h3>
                  <p className="text-sm text-[#4B5563] dark:text-[#CBD5E1] leading-relaxed">
                    ایجاد موسسه حقوقی، مدیریت پرونده‌ها، اسناد محرمانه، تقویم جلالی، امور مالی، همکاران و بازبینی امنیتی در یک محیط یکپارچه.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-[#E6E4DD] dark:border-[#1F293D]">
                  <Button onClick={() => handleOpenEntry('lawyer')}>
                    ورود به میز کار وکیل
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => onNavigate('workspace', 'design-kit')}
                  >
                    مشاهده نظام طراحی
                  </Button>
                </div>
              </div>

              <div className="rounded-xl border border-[#E6E4DD] dark:border-[#1F293D] bg-[#FAF9F6] dark:bg-[#111827] p-7 lg:p-9 flex flex-col justify-between gap-7">
                <div className="flex flex-col gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-[#047857] dark:text-[#6EE7B7]">
                    <UserCheck className="h-4 w-4" aria-hidden="true" />
                    <span>پورتال اختصاصی موکلین</span>
                  </div>
                  <h3 className="text-xl font-semibold text-[#111827] dark:text-[#F8FAFC]">
                    پورتال امن موکل
                  </h3>
                  <p className="text-sm text-[#4B5563] dark:text-[#CBD5E1] leading-relaxed">
                    پیگیری وضعیت پرونده‌های مجاز، دریافت و ارسال مدارک درخواستی، مشاهده جلسات پیش‌رو و پرداخت صورتحساب‌ها در بستری مجزا از یادداشت‌های داخلی.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-[#E6E4DD] dark:border-[#1F293D]">
                  <Button variant="secondary" onClick={() => handleOpenEntry('client')}>
                    ورود یا ثبت‌نام موکل
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Security Commitments: Minimal Hairline Columns */}
        <section id="security" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-[#8E6622] dark:text-[#CFA55B] mb-2">
                حاکمیت داده و محرمانگی حقوقی
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] dark:text-[#F8FAFC] [text-wrap:balance]">
                اصول بنیادین حفاظت از اسرار موکلین
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#4B5563] dark:text-[#94A3B8]">
              <ShieldCheck className="h-4 w-4 text-[#047857] dark:text-[#6EE7B7]" aria-hidden="true" />
              <span>کنترل مجوز سمت‌محور در سرور و ثبت رخدادهای حساس</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {SECURITY_PILLARS.map((pillar) => (
              <div
                key={pillar.title}
                className="pt-5 border-t border-[#E6E4DD] dark:border-[#1F293D]"
              >
                <Lock className="h-4 w-4 text-[#A87B2D] dark:text-[#CFA55B] mb-3" aria-hidden="true" />
                <h3 className="text-base font-semibold text-[#111827] dark:text-[#F8FAFC]">
                  {pillar.title}
                </h3>
                <p className="mt-2 text-sm text-[#4B5563] dark:text-[#CBD5E1] leading-relaxed">
                  {pillar.detail}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E6E4DD] dark:border-[#1F293D] bg-white dark:bg-[#0D1420]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <BrandMark />
            <p className="text-xs text-[#6B7280] dark:text-[#94A3B8]">
              اتوماسیون حقوقی سینا — مدیریت یکپارچه پرونده‌ها، اسناد محرمانه، امور مالی و پورتال موکل
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onNavigate('workspace', 'design-kit')}
            >
              آزمایشگاه نظام طراحی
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
              {theme === 'dark' ? 'حالت روشن' : 'حالت تیره'}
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
        title="پذیرش موکل و ورود به پورتال"
        description="ثبت تقاضای مشاوره، پایش تعارض منافع و دسترسی موکل"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConsultDialogOpen(false)}>
              بستن
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setConsultDialogOpen(false);
                handleOpenEntry('client');
              }}
            >
              ورود موکل
            </Button>
            <Button
              onClick={() => {
                setConsultDialogOpen(false);
                handleOpenEntry('lawyer');
              }}
            >
              ورود وکیل / پذیرش
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#4B5563] dark:text-[#CBD5E1] leading-relaxed">
          برای حفظ محرمانگی و جلوگیری از ثبت درخواست‌های نامعتبر، ورود موکلین و ثبت درخواست‌های مشاوره در فضای احرازهویت‌شده موسسه انجام می‌شود.
        </p>
      </Dialog>
    </div>
  );
}
