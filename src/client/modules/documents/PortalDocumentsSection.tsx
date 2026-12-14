import React, { useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, FileText, Upload } from 'lucide-react';
import {
  DOCUMENT_CATEGORY_LABELS_FA,
  PORTAL_REQUEST_STATUS_LABELS_FA,
  formatFileSizeFa,
} from '../../../shared/documents/documentTypes.ts';
import { formatJalaliDateTime, toPersianDigits } from '../../../shared/localization/jalali.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { EmptyState } from '../../design-system/States.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import {
  downloadPrivateDocumentVersion,
  readFileForPrivateUpload,
  uploadRequestedPortalDocument,
  type FirmDocumentDoc,
} from './documentService.ts';
import { useFirmDocuments } from './useFirmDocuments.ts';

export function PortalDocumentsSection() {
  const { user, profile, activeFirm, activeMembership } = useAuth();
  const { notify } = useToast();

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const { loadingDocs, loadingDetails, documents, versions } = useFirmDocuments(
    selectedDocId,
    'portal',
  );

  const [downloadingVersionId, setDownloadingVersionId] = useState<string | null>(null);
  const [uploadingRequestDocId, setUploadingRequestDocId] = useState<string | null>(null);
  const pendingUploadDocRef = useRef<FirmDocumentDoc | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const pendingRequests = useMemo(
    () =>
      documents.filter(
        (d) => d.isPortalUploadRequest && d.portalRequestStatus === 'REQUESTED',
      ),
    [documents],
  );

  const availableDocuments = useMemo(
    () =>
      documents.filter(
        (d) => !(d.isPortalUploadRequest && d.portalRequestStatus === 'REQUESTED'),
      ),
    [documents],
  );

  const activeDoc = useMemo(
    () => documents.find((d) => d.docId === selectedDocId) ?? null,
    [documents, selectedDocId],
  );

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const actorName = profile?.displayName ?? activeMembership.memberDisplayName;

  const handleDownload = async (docId: string, versionId: string) => {
    setDownloadingVersionId(versionId);
    try {
      await downloadPrivateDocumentVersion(activeFirm.firmId, docId, versionId);
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در دریافت فایل',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDownloadingVersionId(null);
    }
  };

  const triggerUploadForRequest = (docItem: FirmDocumentDoc) => {
    pendingUploadDocRef.current = docItem;
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetDoc = pendingUploadDocRef.current;
    pendingUploadDocRef.current = null;
    if (!file || !targetDoc) return;

    setUploadingRequestDocId(targetDoc.docId);
    try {
      const encoded = await readFileForPrivateUpload(file);
      await uploadRequestedPortalDocument(
        activeFirm,
        user.uid,
        actorName,
        targetDoc,
        encoded,
      );
      notify({
        tone: 'success',
        title: 'مدرک درخواستی با موفقیت بارگذاری و برای وکیل ارسال شد',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ارسال مدرک',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUploadingRequestDocId(null);
    }
  };

  const columns: ColumnDef<FirmDocumentDoc>[] = [
    {
      key: 'title',
      header: 'عنوان سند و پرونده',
      sortValue: (row) => row.title,
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{row.title}</span>
            <TestDataBadge id={row.docId} />
          </div>
          <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            {row.matterInternalRef ? `${row.matterInternalRef} — ${row.matterTitle}` : 'پرونده موسسه'}
            {row.latestFileName ? ` · ${row.latestFileName}` : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'نوع سند',
      render: (row) => (
        <span className="text-xs text-[#334155] dark:text-[#CBD5E1]">
          {DOCUMENT_CATEGORY_LABELS_FA[row.category]}
        </span>
      ),
    },
    {
      key: 'version',
      header: 'نسخه و حجم',
      numeric: true,
      render: (row) => (
        <div className="flex flex-col text-xs font-mono">
          <span>نسخه {toPersianDigits(row.currentVersionNumber)}</span>
          {typeof row.latestSizeBytes === 'number' && (
            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
              {formatFileSizeFa(row.latestSizeBytes)}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'وضعیت',
      render: (row) =>
        row.isPortalUploadRequest ? (
          <StatusBadge
            tone="success"
            label={PORTAL_REQUEST_STATUS_LABELS_FA[row.portalRequestStatus]}
          />
        ) : (
          <StatusBadge tone="info" label="قابل دریافت توسط موکل" />
        ),
    },
    {
      key: 'actions',
      header: 'دریافت',
      align: 'end',
      render: (row) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {row.currentVersionId && (
            <Button
              size="sm"
              variant="outline"
              loading={downloadingVersionId === row.currentVersionId}
              icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void handleDownload(row.docId, row.currentVersionId!)}
            >
              دانلود
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelectedDocId(row.docId)}>
            تاریخچه نسخه‌ها
          </Button>
        </div>
      ),
    },
  ];

  if (activeDoc) {
    return (
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <Button
            size="sm"
            variant="ghost"
            icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            onClick={() => setSelectedDocId(null)}
          >
            بازگشت به اسناد من
          </Button>
          <StatusBadge tone="info" label={DOCUMENT_CATEGORY_LABELS_FA[activeDoc.category]} />
        </div>

        <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-1">
          {activeDoc.title}
        </h2>
        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-5">
          {activeDoc.matterInternalRef
            ? `پرونده ${activeDoc.matterInternalRef} — ${activeDoc.matterTitle}`
            : 'اسناد اشتراک‌گذاری‌شده'}
        </p>

        {loadingDetails && versions.length === 0 ? (
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">در حال بارگذاری نسخه‌ها...</p>
        ) : versions.length === 0 ? (
          <EmptyState
            title="فایلی برای نمایش وجود ندارد"
            description="هنوز فایلی برای این عنوان در پورتال ثبت نشده است."
          />
        ) : (
          <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
            {versions.map((ver) => (
              <div key={ver.versionId} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                    نسخه {toPersianDigits(ver.versionNumber)} — {ver.fileName}
                  </span>
                  <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    حجم: {formatFileSizeFa(ver.sizeBytes)}
                    {ver.uploadedAt ? ` · ${formatJalaliDateTime(ver.uploadedAt.toDate())}` : ''}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  loading={downloadingVersionId === ver.versionId}
                  icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => void handleDownload(ver.docId, ver.versionId)}
                >
                  دانلود فایل
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
        className="hidden"
        onChange={(e) => void handleFileSelected(e)}
      />

      {pendingRequests.length > 0 && (
        <section className="rounded-lg border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E6D5B0] dark:border-[#6E5322]">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#7D5A1D] dark:text-[#E5C17A]">
                درخواست‌های ارسال مدرک از سوی موسسه ({toPersianDigits(pendingRequests.length)})
              </h2>
              <p className="text-xs text-[#7D5A1D]/90 dark:text-[#E5C17A]/80 mt-1">
                مدارک زیر توسط وکیل پرونده درخواست شده‌اند. فایل خوانا (PDF، تصویر یا TXT تا ۵ مگابایت) را ارسال کنید.
              </p>
            </div>
          </div>

          <div className="flex flex-col divide-y divide-[#E6D5B0]/70 dark:divide-[#6E5322]/60">
            {pendingRequests.map((reqItem) => (
              <div
                key={reqItem.docId}
                className="py-4 first:pt-4 last:pb-1 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex flex-col gap-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {reqItem.title}
                    </span>
                    <TestDataBadge id={reqItem.docId} />
                    <StatusBadge tone="warning" label="در انتظار ارسال" />
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    {reqItem.matterInternalRef} — {reqItem.matterTitle} ·{' '}
                    {DOCUMENT_CATEGORY_LABELS_FA[reqItem.category]}
                  </p>
                  {reqItem.description && (
                    <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-0.5">
                      {reqItem.description}
                    </p>
                  )}
                </div>

                <Button
                  size="sm"
                  loading={uploadingRequestDocId === reqItem.docId}
                  icon={<Upload className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => triggerUploadForRequest(reqItem)}
                >
                  انتخاب و ارسال فایل
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              اسناد اشتراک‌گذاری‌شده و مدارک ارسالی من ({toPersianDigits(availableDocuments.length)})
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              تنها اسنادی که با تایید وکیل پرونده برای مشاهده شما مجاز شده‌اند در این بخش قابل دریافت هستند.
            </p>
          </div>
          <FileText className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0" aria-hidden="true" />
        </div>

        <DataTable
          columns={columns}
          rows={availableDocuments}
          rowKey={(row) => row.docId}
          loading={loadingDocs}
          emptyTitle="سندی برای مشاهده در پورتال وجود ندارد"
          emptyDescription="هر مدرکی که وکیل پرونده برای پورتال شما مجاز کند یا از شما درخواست ارسال آن را ثبت نماید اینجا نمایش داده می‌شود."
        />
      </section>
    </div>
  );
}
