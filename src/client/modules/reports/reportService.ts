import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { buildCsvDocument } from '../../../shared/reports/reportTypes.ts';
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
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
): Promise<void> {
  const logId = generateAuditLogId();
  const safeScope = reportScope.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'report';
  try {
    await setDoc(doc(db, 'firms', firm.firmId, 'auditLogs', logId), {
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
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `firms/${firm.firmId}/auditLogs/${logId}`);
  }
}
