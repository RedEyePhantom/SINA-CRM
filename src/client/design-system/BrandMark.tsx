import { useTheme } from '../theme/ThemeProvider.tsx';

interface BrandMarkProps {
  compact?: boolean;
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
        rx="8"
        className="fill-[#111827] dark:fill-[#172030] stroke-[#A87B2D] dark:stroke-[#CFA55B]"
        strokeWidth="1.4"
      />
      {/* Architectural pillar & balanced legal scales motif */}
      <path
        d="M20 9V29M14 29H26M11 15H29"
        stroke="#CFA55B"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M11 15L8.5 21.5C9.4 22.8 12.6 22.8 13.5 21.5L11 15ZM29 15L26.5 21.5C27.4 22.8 30.6 22.8 31.5 21.5L29 15Z"
        stroke="#F5F2EB"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandMark({ compact = false, className = '' }: BrandMarkProps) {
  const { locale } = useTheme();
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <BrandLogoSvg className="h-7 w-7 sm:h-8 sm:w-8 shrink-0" />
      {!compact && (
        <span className="text-[14px] sm:text-[15px] font-bold tracking-tight text-[#111827] dark:text-[#F8FAFC]">
          {locale === 'en' ? 'Sina Legal Automation' : 'اتوماسیون حقوقی سینا'}
        </span>
      )}
    </span>
  );
}
