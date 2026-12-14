import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  FileUp,
  FolderUp,
  Lock,
  ScanText,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { hasPermission } from '../../../shared/auth/roles.ts';
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS_FA,
  DOCUMENT_CONFIDENTIALITY_LABELS_FA,
  DOCUMENT_CONFIDENTIALITY_LEVELS,
  OCR_STATUSES,
  OCR_STATUS_LABELS_FA,
  PORTAL_REQUEST_STATUS_LABELS_FA,
  createDocumentUploadSchema,
  createPortalDocumentRequestSchema,
  formatFileSizeFa,
  type DocumentCategory,
  type DocumentConfidentiality,
  type DocumentOcrStatus,
} from '../../../shared/documents/documentTypes.ts';
import { formatJalaliDateTime, toPersianDigits } from '../../../shared/localization/jalali.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import {
  addDocumentVersion,
  createFirmDocumentWithUpload,
  createPortalDocumentRequest,
  downloadPrivateDocumentVersion,
  readFileForPrivateUpload,
  runDocumentOcrExtraction,
  toggleDocumentPortalVisibility,
  type FirmDocumentDoc,
} from './documentService.ts';
import { useFirmDocuments } from './useFirmDocuments.ts';

function ocrStatusTone(status: DocumentOcrStatus): StatusTone {
  if (status === 'COMPLETED') return 'success';
  if (status === 'PROCESSING') return 'info';
  if (status === 'FAILED') return 'danger';
  return 'neutral';
}

function confidentialityTone(level: DocumentConfidentiality): StatusTone {
  if (level === 'CLIENT_PORTAL') return 'success';
  if (level === 'LAWYER_ONLY') return 'warning';
  return 'neutral';
}

function confidenceLabelFa(level: 'HIGH' | 'MEDIUM' | 'LOW'): string {
  if (level === 'HIGH') return 'دقت بالا';
  if (level === 'LOW') return 'نیازمند بازبینی دقیق';
  return 'دقت متوسط';
}

export function DocumentsSection() {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { matters } = useFirmMatters(null, 'staff');
  const { notify } = useToast();

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete((deleted) => {
    if (deleted.docId === selectedDocId) {
      setSelectedDocId(null);
      setOcrErrorBanner(null);
    }
  });
  const { loadingDocs, loadingDetails, documents, versions, ocrRecords } = useFirmDocuments(
    selectedDocId,
    'staff',
  );

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | DocumentCategory>('ALL');
  const [ocrFilter, setOcrFilter] = useState<'ALL' | DocumentOcrStatus>('ALL');
  const [requestFilter, setRequestFilter] = useState<'ALL' | 'REQUESTS_ONLY'>('ALL');

  // Upload Document Dialog
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadMatterId, setUploadMatterId] = useState('');
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>('PLEADING');
  const [uploadConfidentiality, setUploadConfidentiality] =
    useState<DocumentConfidentiality>('INTERNAL_ONLY');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [autoRunOcr, setAutoRunOcr] = useState(true);

  // Request Document from Portal Dialog
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [savingRequest, setSavingRequest] = useState(false);
  const [reqMatterId, setReqMatterId] = useState('');
  const [reqTitle, setReqTitle] = useState('');
  const [reqCategory, setReqCategory] = useState<DocumentCategory>('IDENTITY_KYC');
  const [reqDescription, setReqDescription] = useState('');

  // Inspector action states
  const [downloadingVersionId, setDownloadingVersionId] = useState<string | null>(null);
  const [uploadingNewVersion, setUploadingNewVersion] = useState(false);
  const [togglingVisibility, setTogglingVisibility] = useState(false);
  const [runningOcr, setRunningOcr] = useState(false);
  const [ocrErrorBanner, setOcrErrorBanner] = useState<string | null>(null);
  const versionFileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedDoc = useMemo(
    () => documents.find((d) => d.docId === selectedDocId) ?? null,
    [documents, selectedDocId],
  );

  const portalLinkedMatters = useMemo(
    () => matters.filter((m) => Boolean(m.linkedClientPortalUid)),
    [matters],
  );

  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return documents.filter((docItem) => {
      if (categoryFilter !== 'ALL' && docItem.category !== categoryFilter) return false;
      if (ocrFilter !== 'ALL' && docItem.ocrStatus !== ocrFilter) return false;
      if (requestFilter === 'REQUESTS_ONLY' && !docItem.isPortalUploadRequest) return false;
      if (!q) return true;
      return (
        docItem.title.toLowerCase().includes(q) ||
        (docItem.latestFileName ?? '').toLowerCase().includes(q) ||
        (docItem.matterInternalRef ?? '').toLowerCase().includes(q) ||
        (docItem.matterTitle ?? '').toLowerCase().includes(q) ||
        (docItem.extractedTextPreview ?? '').toLowerCase().includes(q)
      );
    });
  }, [documents, searchTerm, categoryFilter, ocrFilter, requestFilter]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const actorName = profile?.displayName ?? activeMembership.memberDisplayName;
  const canWriteDocs = hasPermission(activeMembership.roles, 'documents.write');
  const canManageVisibility = hasPermission(activeMembership.roles, 'documents.visibility.manage');
  const canRunOcr = hasPermission(activeMembership.roles, 'documents.ocr.run');

  const selectedUploadMatter = matters.find((m) => m.matterId === uploadMatterId) ?? null;
  const canShareSelectedUploadToPortal = Boolean(
    canManageVisibility && selectedUploadMatter?.linkedClientPortalUid,
  );

  const handleOpenUploadModal = () => {
    setUploadTitle('');
    setUploadMatterId(matters[0]?.matterId ?? '');
    setUploadCategory('PLEADING');
    setUploadConfidentiality('INTERNAL_ONLY');
    setUploadDescription('');
    setUploadFile(null);
    setAutoRunOcr(canRunOcr);
    setUploadModalOpen(true);
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      notify({ tone: 'error', title: 'لطفاً فایل سند را انتخاب کنید' });
      return;
    }

    const parsed = createDocumentUploadSchema.safeParse({
      matterId: uploadMatterId || undefined,
      title: uploadTitle,
      category: uploadCategory,
      confidentiality: uploadConfidentiality,
      fileName: uploadFile.name,
      mimeType: uploadFile.type || (uploadFile.name.toLowerCase().endsWith('.txt') ? 'text/plain' : ''),
      sizeBytes: uploadFile.size,
      description: uploadDescription || undefined,
    });

    if (!parsed.success) {
      notify({
        tone: 'error',
        title: 'اطلاعات یا فرمت فایل معتبر نیست',
        description: parsed.error.issues[0]?.message,
      });
      return;
    }

    setUploadingDoc(true);
    try {
      const encodedFile = await readFileForPrivateUpload(uploadFile);
      const { docId, versionId } = await createFirmDocumentWithUpload(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMembership.roles,
        {
          matter: selectedUploadMatter,
          title: parsed.data.title,
          description: parsed.data.description,
          category: parsed.data.category,
          confidentiality: parsed.data.confidentiality,
          encodedFile,
        },
      );

      setUploadModalOpen(false);
      setSelectedDocId(docId);
      setOcrErrorBanner(null);

      notify({
        tone: 'success',
        title: 'سند با موفقیت در مخزن خصوصی موسسه ذخیره شد',
      });

      if (autoRunOcr && canRunOcr) {
        const tempDocItem: FirmDocumentDoc = {
          docId,
          firmId: activeFirm.firmId,
          firmOwnerUid: activeFirm.ownerUid,
          title: parsed.data.title,
          category: parsed.data.category,
          confidentiality: canShareSelectedUploadToPortal && parsed.data.confidentiality === 'CLIENT_PORTAL'
            ? 'CLIENT_PORTAL'
            : 'INTERNAL_ONLY',
          clientVisible: Boolean(
            canShareSelectedUploadToPortal && parsed.data.confidentiality === 'CLIENT_PORTAL',
          ),
          currentVersionNumber: 1,
          currentVersionId: versionId,
          latestFileName: encodedFile.fileName,
          latestMimeType: encodedFile.mimeType,
          latestSizeBytes: encodedFile.sizeBytes,
          latestSha256: encodedFile.sha256,
          ocrStatus: 'NOT_STARTED',
          isPortalUploadRequest: false,
          portalRequestStatus: 'NONE',
          staffAccessUids: [user.uid],
          createdByUid: user.uid,
          createdByName: actorName,
        };
        setRunningOcr(true);
        try {
          await runDocumentOcrExtraction(
            user,
            activeFirm,
            firmMemberships,
            activeMembership.roles,
            tempDocItem,
          );
          notify({
            tone: 'success',
            title: 'استخراج متن هوشمند (OCR) با موفقیت تکمیل شد',
          });
        } catch (ocrErr) {
          const msg =
            ocrErr instanceof Error ? ocrErr.message : 'خطا در برقراری ارتباط با سرویس OCR';
          setOcrErrorBanner(msg);
          notify({
            tone: 'warning',
            title: 'سند ذخیره شد اما استخراج متن (OCR) با خطا مواجه گردید',
            description: msg,
          });
        } finally {
          setRunningOcr(false);
        }
      }
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در بارگذاری سند',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleOpenRequestModal = () => {
    setReqMatterId(portalLinkedMatters[0]?.matterId ?? '');
    setReqTitle('');
    setReqCategory('IDENTITY_KYC');
    setReqDescription('');
    setRequestModalOpen(true);
  };

  const handleCreatePortalRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const matter = portalLinkedMatters.find((m) => m.matterId === reqMatterId);
    if (!matter) {
      notify({
        tone: 'error',
        title: 'پرونده دارای حساب پورتال موکل انتخاب نشده است',
      });
      return;
    }

    const parsed = createPortalDocumentRequestSchema.safeParse({
      matterId: matter.matterId,
      title: reqTitle,
      category: reqCategory,
      description: reqDescription || undefined,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: 'اطلاعات درخواست مدرک معتبر نیست',
        description: parsed.error.issues[0]?.message,
      });
      return;
    }

    setSavingRequest(true);
    try {
      const docId = await createPortalDocumentRequest(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMembership.roles,
        {
          matter,
          title: parsed.data.title,
          category: parsed.data.category,
          description: parsed.data.description,
        },
      );
      setRequestModalOpen(false);
      setSelectedDocId(docId);
      notify({
        tone: 'success',
        title: 'درخواست ارسال مدرک در پورتال موکل ثبت شد',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ثبت درخواست مدرک',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingRequest(false);
    }
  };

  const handleDownloadVersion = async (docId: string, versionId: string) => {
    setDownloadingVersionId(versionId);
    try {
      await downloadPrivateDocumentVersion(activeFirm.firmId, docId, versionId);
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در دریافت فایل از مخزن خصوصی',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDownloadingVersionId(null);
    }
  };

  const handleAddNewVersionFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedDoc) return;

    setUploadingNewVersion(true);
    try {
      const encoded = await readFileForPrivateUpload(file);
      await addDocumentVersion(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        selectedDoc,
        encoded,
      );
      setOcrErrorBanner(null);
      notify({
        tone: 'success',
        title: `نسخه ${toPersianDigits(selectedDoc.currentVersionNumber + 1)} با موفقیت ثبت شد`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در افزودن نسخه جدید',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setUploadingNewVersion(false);
    }
  };

  const handleTogglePortalVisibility = async (docItem: FirmDocumentDoc) => {
    setTogglingVisibility(true);
    try {
      await toggleDocumentPortalVisibility(
        activeFirm,
        firmMemberships,
        user.uid,
        activeMembership.roles,
        docItem,
        !docItem.clientVisible,
      );
      notify({
        tone: 'success',
        title: !docItem.clientVisible
          ? 'سند در پورتال موکل قابل مشاهده شد'
          : 'دسترسی پورتال موکل برای این سند لغو شد',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در تغییر سطح دسترسی موکل',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setTogglingVisibility(false);
    }
  };

  const handleRunOcr = async (docItem: FirmDocumentDoc) => {
    setRunningOcr(true);
    setOcrErrorBanner(null);
    try {
      await runDocumentOcrExtraction(
        user,
        activeFirm,
        firmMemberships,
        activeMembership.roles,
        docItem,
      );
      notify({
        tone: 'success',
        title: 'متن و خلاصه سند با موفقیت استخراج شد',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'خطا در سرویس OCR';
      setOcrErrorBanner(message);
      notify({
        tone: 'error',
        title: 'خطا در استخراج متن هوشمند (OCR)',
        description: message,
      });
    } finally {
      setRunningOcr(false);
    }
  };

  const columns: ColumnDef<FirmDocumentDoc>[] = [
    {
      key: 'title',
      header: 'عنوان سند و فایل',
      sortValue: (row) => row.title,
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{row.title}</span>
            <TestDataBadge id={row.docId} />
            {row.isPortalUploadRequest && (
              <StatusBadge
                tone={row.portalRequestStatus === 'UPLOADED' ? 'success' : 'warning'}
                label={PORTAL_REQUEST_STATUS_LABELS_FA[row.portalRequestStatus]}
              />
            )}
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            {row.matterInternalRef ? `${row.matterInternalRef} — ${row.matterTitle}` : 'سند داخلی موسسه'}
            {row.latestFileName ? ` · ${row.latestFileName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'دسته‌بندی و محرمانگی',
      render: (row) => (
        <div className="flex flex-col gap-1 items-start">
          <span className="text-xs text-[#334155] dark:text-[#CBD5E1]">
            {DOCUMENT_CATEGORY_LABELS_FA[row.category]}
          </span>
          <StatusBadge
            tone={confidentialityTone(row.confidentiality)}
            label={DOCUMENT_CONFIDENTIALITY_LABELS_FA[row.confidentiality]}
          />
        </div>
      ),
    },
    {
      key: 'version',
      header: 'نسخه و حجم',
      numeric: true,
      sortValue: (row) => row.currentVersionNumber,
      render: (row) =>
        row.currentVersionNumber > 0 ? (
          <div className="flex flex-col text-xs font-mono">
            <span>نسخه {toPersianDigits(row.currentVersionNumber)}</span>
            {typeof row.latestSizeBytes === 'number' && (
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {formatFileSizeFa(row.latestSizeBytes)}
              </span>
            )}
          </div>
        ) : (
          <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">منتظر فایل موکل</span>
        ),
    },
    {
      key: 'ocr',
      header: 'وضعیت OCR',
      render: (row) => (
        <StatusBadge tone={ocrStatusTone(row.ocrStatus)} label={OCR_STATUS_LABELS_FA[row.ocrStatus]} />
      ),
    },
    {
      key: 'actions',
      header: 'عملیات',
      align: 'end',
      render: (row) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {row.currentVersionId && (
            <Button
              size="sm"
              variant="ghost"
              loading={downloadingVersionId === row.currentVersionId}
              icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void handleDownloadVersion(row.docId, row.currentVersionId!)}
            >
              دانلود
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setOcrErrorBanner(null);
              setSelectedDocId(row.docId);
            }}
          >
            مدیریت و OCR
          </Button>
          {canWriteDocs && (
            <Button
              size="sm"
              variant="ghost"
              className="text-[#991B1B] dark:text-[#FCA5A5]"
              icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() =>
                requestDelete({
                  resourceType: 'DOCUMENT',
                  collectionPath: 'documents',
                  docId: row.docId,
                  title: row.title,
                  subtitle: row.matterInternalRef
                    ? `${row.matterInternalRef} — ${row.matterTitle ?? ''}`
                    : 'سند داخلی موسسه',
                  record: row as unknown as Record<string, unknown>,
                })
              }
            >
              حذف
            </Button>
          )}
        </div>
      ),
    },
  ];

  // Inspector View
  if (selectedDoc) {
    const latestOcr = ocrRecords[0] ?? null;

    return (
      <div className="flex flex-col gap-6">
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  setSelectedDocId(null);
                  setOcrErrorBanner(null);
                }}
              >
                بازگشت به مخزن اسناد
              </Button>
              <StatusBadge
                tone={confidentialityTone(selectedDoc.confidentiality)}
                label={DOCUMENT_CONFIDENTIALITY_LABELS_FA[selectedDoc.confidentiality]}
              />
              <StatusBadge
                tone={ocrStatusTone(selectedDoc.ocrStatus)}
                label={OCR_STATUS_LABELS_FA[selectedDoc.ocrStatus]}
              />
              {selectedDoc.isPortalUploadRequest && (
                <StatusBadge
                  tone={selectedDoc.portalRequestStatus === 'UPLOADED' ? 'success' : 'warning'}
                  label={PORTAL_REQUEST_STATUS_LABELS_FA[selectedDoc.portalRequestStatus]}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedDoc.currentVersionId && (
                <Button
                  size="sm"
                  variant="outline"
                  loading={downloadingVersionId === selectedDoc.currentVersionId}
                  icon={<Download className="h-4 w-4" aria-hidden="true" />}
                  onClick={() =>
                    void handleDownloadVersion(selectedDoc.docId, selectedDoc.currentVersionId!)
                  }
                >
                  دانلود نسخه فعلی
                </Button>
              )}

              {canWriteDocs && (
                <>
                  <input
                    ref={versionFileInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                    className="hidden"
                    onChange={(e) => void handleAddNewVersionFile(e)}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={uploadingNewVersion}
                    icon={<FileUp className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => versionFileInputRef.current?.click()}
                  >
                    افزودن نسخه جدید
                  </Button>
                </>
              )}

              {canManageVisibility && selectedDoc.linkedClientPortalUid && (
                <Button
                  size="sm"
                  variant={selectedDoc.clientVisible ? 'danger' : 'primary'}
                  loading={togglingVisibility}
                  icon={
                    selectedDoc.clientVisible ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )
                  }
                  onClick={() => void handleTogglePortalVisibility(selectedDoc)}
                >
                  {selectedDoc.clientVisible ? 'لغو دسترسی پورتال موکل' : 'اشتراک‌گذاری در پورتال موکل'}
                </Button>
              )}

              {canWriteDocs && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-[#991B1B] dark:text-[#FCA5A5]"
                  icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                  onClick={() =>
                    requestDelete({
                      resourceType: 'DOCUMENT',
                      collectionPath: 'documents',
                      docId: selectedDoc.docId,
                      title: selectedDoc.title,
                      subtitle: selectedDoc.matterInternalRef
                        ? `${selectedDoc.matterInternalRef} — ${selectedDoc.matterTitle ?? ''}`
                        : 'سند داخلی موسسه',
                      record: selectedDoc as unknown as Record<string, unknown>,
                    })
                  }
                >
                  حذف سند
                </Button>
              )}
            </div>
          </div>

          <div className="pt-4 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {selectedDoc.title}
              </h2>
              <TestDataBadge id={selectedDoc.docId} />
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {DOCUMENT_CATEGORY_LABELS_FA[selectedDoc.category]} ·{' '}
              {selectedDoc.matterInternalRef
                ? `پرونده ${selectedDoc.matterInternalRef} (${selectedDoc.matterTitle})`
                : 'سند عمومی موسسه'}{' '}
              · ثبت‌شده توسط {selectedDoc.createdByName}
            </p>
            {selectedDoc.description && (
              <p className="text-sm text-[#334155] dark:text-[#CBD5E1] mt-1">
                {selectedDoc.description}
              </p>
            )}
            {canManageVisibility && !selectedDoc.linkedClientPortalUid && (
              <p className="text-xs text-[#7D5A1D] dark:text-[#E5C17A] mt-1 inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                برای فعال‌سازی مشاهده در پورتال موکل، این سند باید به پرونده‌ای متصل باشد که حساب موکل دارد.
              </p>
            )}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Versions List */}
          <section className="lg:col-span-5 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
            <div className="flex items-center justify-between gap-2 pb-4 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  تاریخچه نسخه‌ها ({toPersianDigits(versions.length)})
                </h3>
              </div>
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">تغییرناپذیر و ممیزی‌شده</span>
            </div>

            {loadingDetails && versions.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">در حال دریافت فهرست نسخه‌ها...</p>
            ) : versions.length === 0 ? (
              <EmptyState
                title="هنوز فایلی بارگذاری نشده است"
                description={
                  selectedDoc.isPortalUploadRequest
                    ? 'این سند به‌عنوان درخواست ارسال مدرک از موکل ثبت شده و هنوز فایلی ارسال نشده است.'
                    : 'اولین نسخه فایل را بارگذاری کنید.'
                }
              />
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {versions.map((ver) => (
                  <div key={ver.versionId} className="py-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                        نسخه {toPersianDigits(ver.versionNumber)} — {ver.fileName}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        loading={downloadingVersionId === ver.versionId}
                        icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => void handleDownloadVersion(ver.docId, ver.versionId)}
                      >
                        دریافت
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                      <span>حجم: {formatFileSizeFa(ver.sizeBytes)}</span>
                      <span className="font-mono text-[11px]">SHA-256: {ver.sha256.slice(0, 12)}…</span>
                    </div>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      بارگذاری توسط {ver.uploadedByName}
                      {ver.uploadedAt ? ` · ${formatJalaliDateTime(ver.uploadedAt.toDate())}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Staff-Only OCR Extraction Panel */}
          <section className="lg:col-span-7 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <div className="flex items-center gap-2">
                <ScanText className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <div>
                  <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    استخراج متن هوشمند (OCR) — مخصوص تیم موسسه
                  </h3>
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    پردازش سمت سرور با مدل هوش مصنوعی و بدون نمایش خروجی OCR در پورتال موکل
                  </p>
                </div>
              </div>

              {canRunOcr && (
                <Button
                  size="sm"
                  loading={runningOcr}
                  disabled={!selectedDoc.currentVersionId}
                  icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleRunOcr(selectedDoc)}
                >
                  {latestOcr ? 'استخراج مجدد متن نسخه فعلی' : 'استخراج متن با هوش مصنوعی (OCR)'}
                </Button>
              )}
            </div>

            {ocrErrorBanner && (
              <div className="mb-4 rounded-md border border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2] dark:bg-[#281214] p-3 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                <strong className="font-semibold">خطای سرویس استخراج متن: </strong>
                {ocrErrorBanner}
              </div>
            )}

            {!latestOcr ? (
              <EmptyState
                icon={<ScanText className="h-5 w-5" aria-hidden="true" />}
                title="هنوز متن هوشمند برای این سند استخراج نشده است"
                description={
                  selectedDoc.currentVersionId
                    ? canRunOcr
                      ? 'با زدن دکمه «استخراج متن با هوش مصنوعی (OCR)»، متن کامل فارسی/لاتین، تاریخ‌ها و اشخاص مندرج در سند استخراج و قابل جستجو می‌شود.'
                      : 'نقش کاربری شما مجوز اجرای استخراج متن هوشمند را ندارد.'
                    : 'ابتدا فایلی برای این سند بارگذاری شود تا امکان پردازش OCR فراهم گردد.'
                }
              />
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42] p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <CheckCircle2 className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
                    <span className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      خروجی نسخه {toPersianDigits(latestOcr.versionNumber)}
                    </span>
                    <StatusBadge
                      tone={latestOcr.confidenceLevel === 'LOW' ? 'warning' : 'success'}
                      label={confidenceLabelFa(latestOcr.confidenceLevel)}
                    />
                  </div>
                  <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    {latestOcr.modelName}
                  </span>
                </div>

                {latestOcr.summaryFa && (
                  <div className="flex flex-col gap-1">
                    <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      خلاصه حقوقی استخراج‌شده
                    </h4>
                    <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                      {latestOcr.summaryFa}
                    </p>
                  </div>
                )}

                {(latestOcr.detectedDates.length > 0 || latestOcr.detectedParties.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3">
                      <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-1.5">
                        تاریخ‌های شناسایی‌شده
                      </p>
                      {latestOcr.detectedDates.length === 0 ? (
                        <span className="text-[#64748B] dark:text-[#94A3B8]">موردی یافت نشد</span>
                      ) : (
                        <ul className="list-disc list-inside space-y-0.5 text-[#475569] dark:text-[#CBD5E1]">
                          {latestOcr.detectedDates.map((dt, idx) => (
                            <li key={`${dt}_${idx}`}>{dt}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3">
                      <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-1.5">
                        اشخاص و مراجع شناسایی‌شده
                      </p>
                      {latestOcr.detectedParties.length === 0 ? (
                        <span className="text-[#64748B] dark:text-[#94A3B8]">موردی یافت نشد</span>
                      ) : (
                        <ul className="list-disc list-inside space-y-0.5 text-[#475569] dark:text-[#CBD5E1]">
                          {latestOcr.detectedParties.map((party, idx) => (
                            <li key={`${party}_${idx}`}>{party}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    متن استخراج‌شده سند
                  </h4>
                  <div className="max-h-80 overflow-y-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-4 text-xs leading-relaxed text-[#0F172A] dark:text-[#F4EFE6] whitespace-pre-wrap">
                    {latestOcr.extractedText}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
        {DeleteConfirmModal}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-5 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              مخزن اسناد و پردازش هوشمند متن ({toPersianDigits(documents.length)})
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              نگهداری خصوصی بدون لینک عمومی، تاریخچه نسخه‌ها، کنترل سطح دسترسی پورتال موکل و استخراج متن فارسی (OCR).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageVisibility && (
              <Button
                size="sm"
                variant="outline"
                icon={<Send className="h-4 w-4" aria-hidden="true" />}
                onClick={handleOpenRequestModal}
              >
                درخواست مدرک از موکل
              </Button>
            )}
            {canWriteDocs && (
              <Button
                size="sm"
                icon={<Upload className="h-4 w-4" aria-hidden="true" />}
                onClick={handleOpenUploadModal}
              >
                بارگذاری سند جدید
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-5">
          <div className="md:col-span-5 relative">
            <Search
              className="h-4 w-4 text-[#64748B] dark:text-[#94A3B8] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="جستجو در اسناد و متن استخراج‌شده"
              placeholder="جستجو در عنوان، نام فایل، پرونده یا متن OCR..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full min-h-[40px] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] ps-9 pe-3 py-2 text-xs text-[#0F172A] dark:text-[#F4EFE6] placeholder:text-[#64748B]/70 focus:outline-none focus:border-[#8C6623] focus:ring-2 focus:ring-[#8C6623]/20"
            />
          </div>

          <div className="md:col-span-3">
            <Select
              label=""
              aria-label="فیلتر دسته‌بندی سند"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | DocumentCategory)}
              options={[
                { value: 'ALL', label: 'همه دسته‌بندی‌ها' },
                ...DOCUMENT_CATEGORIES.map((c) => ({
                  value: c,
                  label: DOCUMENT_CATEGORY_LABELS_FA[c],
                })),
              ]}
              className="min-h-[40px] text-xs"
            />
          </div>

          <div className="md:col-span-2">
            <Select
              label=""
              aria-label="فیلتر وضعیت OCR"
              value={ocrFilter}
              onChange={(e) => setOcrFilter(e.target.value as 'ALL' | DocumentOcrStatus)}
              options={[
                { value: 'ALL', label: 'همه وضعیت‌های OCR' },
                ...OCR_STATUSES.map((s) => ({
                  value: s,
                  label: OCR_STATUS_LABELS_FA[s],
                })),
              ]}
              className="min-h-[40px] text-xs"
            />
          </div>

          <div className="md:col-span-2">
            <Select
              label=""
              aria-label="فیلتر درخواست‌های پورتال"
              value={requestFilter}
              onChange={(e) => setRequestFilter(e.target.value as 'ALL' | 'REQUESTS_ONLY')}
              options={[
                { value: 'ALL', label: 'همه اسناد' },
                { value: 'REQUESTS_ONLY', label: 'درخواست‌های موکل' },
              ]}
              className="min-h-[40px] text-xs"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={filteredDocs}
          rowKey={(row) => row.docId}
          loading={loadingDocs}
          emptyTitle="هنوز سندی در مخزن ثبت نشده است"
          emptyDescription="اسناد پرونده‌ها، لایحه‌ها و مدارک هویتی را در مخزن خصوصی بارگذاری کنید تا با حفظ محرمانگی نگهداری و پردازش شوند."
        />
      </section>

      {/* Dialog 1: Upload Private Document */}
      <Dialog
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        size="lg"
        title="بارگذاری سند جدید در مخزن خصوصی"
        description="فایل‌ها بدون لینک عمومی و با اعتبارسنجی فرمت (PDF، PNG، JPG، WEBP، TXT تا ۵ مگابایت) ذخیره می‌شوند."
        footer={
          <>
            <Button variant="ghost" onClick={() => setUploadModalOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="upload-document-form" loading={uploadingDoc}>
              ثبت و ذخیره سند
            </Button>
          </>
        }
      >
        <form id="upload-document-form" onSubmit={handleUploadDocument} className="flex flex-col gap-4">
          <Input
            label="عنوان سند"
            required
            placeholder="مثلاً: دادخواست مطالبه وجه به انضمام قرارداد"
            value={uploadTitle}
            onChange={(e) => setUploadTitle(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="پرونده مرتبط (اختیاری)"
              value={uploadMatterId}
              onChange={(e) => {
                const nextMatterId = e.target.value;
                setUploadMatterId(nextMatterId);
                const nextMatter = matters.find((m) => m.matterId === nextMatterId);
                if (!nextMatter?.linkedClientPortalUid && uploadConfidentiality === 'CLIENT_PORTAL') {
                  setUploadConfidentiality('INTERNAL_ONLY');
                }
              }}
              options={[
                { value: '', label: 'سند عمومی موسسه (بدون پرونده)' },
                ...matters.map((m) => ({
                  value: m.matterId,
                  label: `${m.internalRef} — ${m.title}`,
                })),
              ]}
            />
            <Select
              label="دسته‌بندی حقوقی"
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value as DocumentCategory)}
              options={DOCUMENT_CATEGORIES.map((c) => ({
                value: c,
                label: DOCUMENT_CATEGORY_LABELS_FA[c],
              }))}
            />
          </div>

          <Select
            label="سطح دسترسی و محرمانگی"
            value={uploadConfidentiality}
            onChange={(e) => setUploadConfidentiality(e.target.value as DocumentConfidentiality)}
            options={DOCUMENT_CONFIDENTIALITY_LEVELS.filter(
              (lvl) => lvl !== 'CLIENT_PORTAL' || canShareSelectedUploadToPortal,
            ).map((lvl) => ({
              value: lvl,
              label: DOCUMENT_CONFIDENTIALITY_LABELS_FA[lvl],
            }))}
            hint={
              canManageVisibility
                ? selectedUploadMatter?.linkedClientPortalUid
                  ? 'این پرونده به پورتال موکل متصل است و در صورت انتخاب گزینه پورتال، موکل می‌تواند فایل را دریافت کند.'
                  : 'برای فعال‌سازی نمایش در پورتال موکل، پرونده‌ای را انتخاب کنید که حساب موکل به آن متصل باشد.'
                : 'اشتراک‌گذاری سند در پورتال موکل تنها در اختیار مدیر موسسه یا وکیل پایه یک است.'
            }
          />

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="private-doc-file-input"
              className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]"
            >
              انتخاب فایل سند <span className="text-[#991B1B] dark:text-[#FCA5A5]">*</span>
            </label>
            <input
              id="private-doc-file-input"
              type="file"
              required
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
              onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              className="w-full rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] px-3 py-2 text-xs text-[#0F172A] dark:text-[#F4EFE6]"
            />
            {uploadFile && (
              <p className="text-xs text-[#14533C] dark:text-[#6EE7B7]">
                فایل انتخاب‌شده: {uploadFile.name} ({formatFileSizeFa(uploadFile.size)})
              </p>
            )}
          </div>

          {canRunOcr && (
            <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={autoRunOcr}
                onChange={(e) => setAutoRunOcr(e.target.checked)}
                className="rounded-sm border-[#DFD9CB] accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <span>اجرای خودکار استخراج متن هوشمند (OCR) بلافاصله پس از ذخیره</span>
            </label>
          )}

          <Textarea
            label="توضیحات تکمیلی"
            placeholder="شماره نامه، توضیح نسخه یا نکات بررسی..."
            value={uploadDescription}
            onChange={(e) => setUploadDescription(e.target.value)}
          />
        </form>
      </Dialog>

      {/* Dialog 2: Request Document From Client Portal */}
      <Dialog
        open={requestModalOpen}
        onClose={() => setRequestModalOpen(false)}
        title="ثبت درخواست ارسال مدرک از موکل"
        description="این درخواست در پورتال موکل نمایش داده می‌شود تا فایل مورد نیاز را مستقیماً در پرونده بارگذاری کند."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRequestModalOpen(false)}>
              انصراف
            </Button>
            <Button
              type="submit"
              form="request-portal-doc-form"
              loading={savingRequest}
              disabled={portalLinkedMatters.length === 0}
            >
              ارسال درخواست به پورتال
            </Button>
          </>
        }
      >
        <form
          id="request-portal-doc-form"
          onSubmit={handleCreatePortalRequest}
          className="flex flex-col gap-4"
        >
          {portalLinkedMatters.length === 0 ? (
            <EmptyState
              icon={<FolderUp className="h-5 w-5" aria-hidden="true" />}
              title="هیچ پرونده‌ای به حساب کاربری پورتال موکل متصل نیست"
              description="ابتدا در بخش پرونده‌ها، حساب کاربری موکل را به پرونده مورد نظر متصل کنید تا امکان درخواست مدرک از پورتال فعال شود."
            />
          ) : (
            <>
              <Select
                label="پرونده متصل به پورتال موکل"
                required
                value={reqMatterId}
                onChange={(e) => setReqMatterId(e.target.value)}
                options={portalLinkedMatters.map((m) => ({
                  value: m.matterId,
                  label: `${m.internalRef} — ${m.title}`,
                }))}
              />

              <Input
                label="عنوان مدرک درخواستی"
                required
                placeholder="مثلاً: تصویر اصل مبایعه‌نامه یا وکالت‌نامه رسمی"
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
              />

              <Select
                label="دسته‌بندی مدرک"
                value={reqCategory}
                onChange={(e) => setReqCategory(e.target.value as DocumentCategory)}
                options={DOCUMENT_CATEGORIES.map((c) => ({
                  value: c,
                  label: DOCUMENT_CATEGORY_LABELS_FA[c],
                }))}
              />

              <Textarea
                label="راهنمای ارسال برای موکل"
                placeholder="توضیح دهید تصویر تمام صفحات خوانا و در قالب PDF یا JPG ارسال شود..."
                value={reqDescription}
                onChange={(e) => setReqDescription(e.target.value)}
              />
            </>
          )}
        </form>
      </Dialog>

      {DeleteConfirmModal}
    </div>
  );
}
