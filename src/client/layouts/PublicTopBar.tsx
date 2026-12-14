import { useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { BrandMark } from '../design-system/BrandMark.tsx';
import { Button } from '../design-system/Button.tsx';
import { useOptionalTheme } from '../theme/ThemeProvider.tsx';

export type AppView = 'public' | 'workspace' | 'portal';

interface PublicTopBarProps {
  onNavigate: (view: AppView, sectionId?: string) => void;
  onOpenAuthNotice: () => void;
}

export function PublicTopBar({ onNavigate, onOpenAuthNotice }: PublicTopBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { theme, toggleTheme, locale, toggleLocale } = useOptionalTheme();
  const isEn = locale === 'en';

  const handleAnchor = (id: string) => {
    setMobileOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC]/94 dark:bg-[#090E17]/94 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-2 sm:gap-4">
        {/* Zone 1: Brand wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('public');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8C6623] dark:focus-visible:outline-[#D1AA63] rounded-md min-w-0 shrink"
        >
          <BrandMark compactOnMobile />
        </a>

        {/* Zone 2: Minimal single-line navigation links */}
        <nav
          aria-label={isEn ? 'Primary navigation' : 'ناوبری اصلی'}
          className="hidden lg:flex items-center gap-8 text-[13px] font-medium text-[#475569] dark:text-[#CBD5E1]"
        >
          <a
            href="#capabilities"
            onClick={(e) => {
              e.preventDefault();
              handleAnchor('capabilities');
            }}
            className="hover:text-[#0F172A] dark:hover:text-[#F4EFE6] transition-colors whitespace-nowrap shrink-0"
          >
            {isEn ? 'Architecture' : 'ساختار سامانه'}
          </a>
          <a
            href="#experiences"
            onClick={(e) => {
              e.preventDefault();
              handleAnchor('experiences');
            }}
            className="hover:text-[#0F172A] dark:hover:text-[#F4EFE6] transition-colors whitespace-nowrap shrink-0"
          >
            {isEn ? 'Workspace & Portal' : 'محیط وکیل و موکل'}
          </a>
          <a
            href="#security"
            onClick={(e) => {
              e.preventDefault();
              handleAnchor('security');
            }}
            className="hover:text-[#0F172A] dark:hover:text-[#F4EFE6] transition-colors whitespace-nowrap shrink-0"
          >
            {isEn ? 'Security' : 'امنیت و محرمانگی'}
          </a>
          <button
            type="button"
            onClick={() => onNavigate('workspace', 'design-kit')}
            className="hover:text-[#0F172A] dark:hover:text-[#F4EFE6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isEn ? 'Design System' : 'نظام طراحی'}
          </button>
        </nav>

        {/* Zone 3: Language + Theme toggles (sm+) + primary CTA + mobile menu trigger */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={isEn ? 'Switch language to Persian (RTL)' : 'تغییر زبان به انگلیسی (LTR)'}
            className="hidden sm:inline-flex min-h-[36px] px-2.5 items-center justify-center rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] text-xs font-medium text-[#475569] hover:text-[#0F172A] hover:bg-[#EFEAE0] dark:text-[#CBD5E1] dark:hover:text-[#F4EFE6] dark:hover:bg-[#162032] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isEn ? 'فارسی' : 'EN'}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === 'dark'
                ? isEn
                  ? 'Switch to light mode'
                  : 'تغییر به حالت روشن'
                : isEn
                  ? 'Switch to dark mode'
                  : 'تغییر به حالت تیره'
            }
            className="hidden sm:inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] text-[#475569] hover:text-[#0F172A] hover:bg-[#EFEAE0] dark:text-[#CBD5E1] dark:hover:text-[#F4EFE6] dark:hover:bg-[#162032] transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-[#D1AA63]" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 text-[#8C6623]" aria-hidden="true" />
            )}
          </button>

          <Button size="sm" className="px-2.5 sm:px-3.5" onClick={onOpenAuthNotice}>
            {isEn ? 'Sign In' : 'ورود به سامانه'}
          </Button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? (isEn ? 'Close menu' : 'بستن منو') : isEn ? 'Open menu' : 'باز کردن منو'}
            aria-expanded={mobileOpen}
            className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md text-[#475569] hover:bg-[#EFEAE0] dark:text-[#CBD5E1] dark:hover:bg-[#162032] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#8C6623] dark:focus-visible:outline-[#D1AA63]"
          >
            {mobileOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label={isEn ? 'Mobile navigation' : 'منوی موبایل'}
          className="lg:hidden absolute inset-x-0 top-full border-b border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] shadow-lg px-4 py-4 flex flex-col gap-1.5 text-sm font-medium text-[#334155] dark:text-[#E2E8F0]"
        >
          <button
            type="button"
            onClick={() => handleAnchor('capabilities')}
            className="text-start min-h-[40px] py-2 px-3 rounded-md hover:bg-[#F7F4EC] dark:hover:bg-[#162032] cursor-pointer"
          >
            {isEn ? 'Architecture' : 'ساختار سامانه'}
          </button>
          <button
            type="button"
            onClick={() => handleAnchor('experiences')}
            className="text-start min-h-[40px] py-2 px-3 rounded-md hover:bg-[#F7F4EC] dark:hover:bg-[#162032] cursor-pointer"
          >
            {isEn ? 'Workspace & Portal' : 'محیط وکیل و موکل'}
          </button>
          <button
            type="button"
            onClick={() => handleAnchor('security')}
            className="text-start min-h-[40px] py-2 px-3 rounded-md hover:bg-[#F7F4EC] dark:hover:bg-[#162032] cursor-pointer"
          >
            {isEn ? 'Security' : 'امنیت و محرمانگی'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onNavigate('workspace', 'design-kit');
            }}
            className="text-start min-h-[40px] py-2 px-3 rounded-md hover:bg-[#F7F4EC] dark:hover:bg-[#162032] cursor-pointer"
          >
            {isEn ? 'Design System' : 'نظام طراحی'}
          </button>

          <div className="sm:hidden mt-2 pt-2.5 border-t border-[#DFD9CB] dark:border-[#222E42] flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLocale}
              aria-label={isEn ? 'Switch language to Persian (RTL)' : 'تغییر زبان به انگلیسی (LTR)'}
              className="flex-1 min-h-[40px] px-3 inline-flex items-center justify-center rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] cursor-pointer"
            >
              {isEn ? 'فارسی (RTL)' : 'English (LTR)'}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark'
                  ? isEn
                    ? 'Switch to light mode'
                    : 'تغییر به حالت روشن'
                  : isEn
                    ? 'Switch to dark mode'
                    : 'تغییر به حالت تیره'
              }
              className="flex-1 min-h-[40px] px-3 inline-flex items-center justify-center gap-1.5 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-[#D1AA63]" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-[#8C6623]" aria-hidden="true" />
              )}
              <span>{theme === 'dark' ? (isEn ? 'Light' : 'روشن') : isEn ? 'Dark' : 'تیره'}</span>
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
