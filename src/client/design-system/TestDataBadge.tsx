import React from 'react';
import { FlaskConical } from 'lucide-react';
import { isTestDataId } from '../../shared/admin/dataLifecycle.ts';

export function TestDataBadge({
  id,
  isTestData,
}: {
  id?: string | null;
  isTestData?: boolean;
}) {
  if (!isTestData && !isTestDataId(id)) {
    return null;
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-[#F4F3EE] dark:bg-[#1A2333] px-2 py-0.5 text-[10px] font-medium text-[#8E6622] dark:text-[#CFA55B] whitespace-nowrap shrink-0">
      <FlaskConical className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>آزمایشی</span>
    </span>
  );
}
