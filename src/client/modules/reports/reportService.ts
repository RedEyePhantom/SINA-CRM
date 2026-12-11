import { buildCsvDocument } from '../../../shared/reports/reportTypes.ts';
import {
  assertFirmScopeContext,
  assertValidResourceId,
  defaultFirmRepository,
  type FirmRepository,
  type FirmScopeContext,
} from '../../lib/firestoreRepository.ts';
import type { FirmDoc } from '../identity/identityService.ts';

function generateAuditLogId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `aud_${rand}`;
}

export function downloadCsvFile(
  filenameBase: string,
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null | undefined>>,
): void {
  const csvContent = buildCsvDocument(headers, rows);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeBase = filenameBase.replace(/[^a-zA-Z0-9_-]/g, '_');
  anchor.href = url;
  anchor.download = `${safeBase}.csv`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function recordReportExportAudit(
  firm: FirmDoc,
  actorUid: string,
  reportScope: string,
  exportedRowsCount: number,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const logId = generateAuditLogId();
  const safeScope = reportScope.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'report';
  await repo.createFirmDoc(firmCtx, ['auditLogs', logId], {
    logId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'REPORT_CSV_EXPORTED',
    resourceType: 'FIRM_REPORT',
    resourceId: safeScope,
    outcome: 'SUCCESS',
    summary: `خروجی CSV گزارش «${safeScope}» (${exportedRowsCount} ردیف) توسط کاربر دریافت شد.`.slice(
      0,
      240,
    ),
  });
}
