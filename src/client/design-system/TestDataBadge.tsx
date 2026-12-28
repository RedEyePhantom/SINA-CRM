import React from 'react';
import { FlaskConical } from 'lucide-react';
import { isTestDataId } from '../../shared/admin/dataLifecycle.ts';
import { useOptionalI18n } from '../theme/ThemeProvider.tsx';

export function TestDataBadge({
  id,
  isTestData,
}: {
  id?: string | null;
  isTestData?: boolean;
}) {
  const { t } = useOptionalI18n();
  if (!isTestData && !isTestDataId(id)) {
    return null;
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-[3px] border border-[#E2D4B6] dark:border-[#493A1D] bg-[#FAF4E6] dark:bg-[#1E180D] px-1.5 py-0.5 text-[10px] font-medium leading-tight text-[#735118] dark:text-[#D1AA63] whitespace-nowrap shrink-0">
      <FlaskConical className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{t('common.testBadge')}</span>
    </span>
  );
}
