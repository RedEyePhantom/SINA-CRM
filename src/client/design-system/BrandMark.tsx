import { useOptionalTheme } from '../theme/ThemeProvider.tsx';

interface BrandMarkProps {
  compact?: boolean;
  compactOnMobile?: boolean;
  className?: string;
}

export function BrandLogoSvg({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="2"
        y="2"
        width="36"
        height="36"
        rx="4"
        className="fill-[#0F172A] dark:fill-[#101723] stroke-[#8C6623] dark:stroke-[#D1AA63]"
        strokeWidth="1.25"
      />
      <rect
        x="5"
        y="5"
        width="30"
        height="30"
        rx="2"
        className="stroke-[#8C6623]/35 dark:stroke-[#D1AA63]/35"
        strokeWidth="0.75"
      />
      {/* Architectural pillar & balanced legal scales motif */}
      <path
        d="M20 9.5V29M14.5 29H25.5M11.5 15H28.5"
        stroke="#D1AA63"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M11.5 15L9.2 21.3C10.1 22.5 12.9 22.5 13.8 21.3L11.5 15ZM28.5 15L26.2 21.3C27.1 22.5 29.9 22.5 30.8 21.3L28.5 15Z"
        stroke="#F4EFE6"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandMark({
  compact = false,
  compactOnMobile = false,
  className = '',
}: BrandMarkProps) {
  const { locale } = useOptionalTheme();
  return (
    <span
      className={`inline-flex items-center gap-2 sm:gap-2.5 whitespace-nowrap ${
        compactOnMobile ? 'min-w-0 max-w-full' : 'shrink-0'
      } ${className}`}
    >
      <BrandLogoSvg className="h-8 w-8 shrink-0" />
      {!compact && (
        <span className={`flex flex-col leading-none ${compactOnMobile ? 'min-w-0' : ''}`}>
          <span
            className={`text-[13px] sm:text-[15px] font-bold tracking-tight text-[#0F172A] dark:text-[#F4EFE6] ${
              compactOnMobile ? 'truncate' : ''
            }`}
          >
            {locale === 'en' ? 'Sina Legal Automation' : 'اتوماسیون حقوقی سینا'}
          </span>
          <span
            className={`mt-0.5 text-[9px] font-editorial tracking-[0.18em] uppercase text-[#8C6623] dark:text-[#D1AA63] ${
              compactOnMobile ? 'hidden sm:block' : ''
            }`}
          >
            Sina Legal Chambers
          </span>
        </span>
      )}
    </span>
  );
}
