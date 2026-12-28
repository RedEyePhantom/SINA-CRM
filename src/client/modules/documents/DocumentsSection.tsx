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
  DOCUMENT_CONFIDENTIALITY_LEVELS,
  OCR_STATUSES,
  createDocumentUploadSchema,
  createPortalDocumentRequestSchema,
  formatFileSizeFa,
  getDocumentCategoryLabel,
  getDocumentConfidentialityLabel,
  getOcrStatusLabel,
  getPortalRequestStatusLabel,
  type DocumentCategory,
  type DocumentConfidentiality,
  type DocumentOcrStatus,
} from '../../../shared/documents/documentTypes.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import { getFirstZodErrorMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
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

export function DocumentsSection() {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { locale, t, formatDateTime, formatDigits } = useI18n();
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

  const confidenceLabel = (level: 'HIGH' | 'MEDIUM' | 'LOW'): string => {
    if (level === 'HIGH') return t('docs.confidenceHigh');
    if (level === 'LOW') return t('docs.confidenceLow');
    return t('docs.confidenceMedium');
  };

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
      notify({ tone: 'error', title: t('docs.selectFileErr') });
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
        title: t('docs.invalidFileFormErr'),
        description: getFirstZodErrorMessage(parsed.error, locale),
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
        title: t('docs.uploadedToast'),
      });

      if (autoRunOcr && canRunOcr) {
        const tempDocItem: FirmDocumentDoc = {
          docId,
          firmId: activeFirm.firmId,
          firmOwnerUid: activeFirm.ownerUid,
          title: parsed.data.title,
          category: parsed.data.category,
          confidentiality:
            canShareSelectedUploadToPortal && parsed.data.confidentiality === 'CLIENT_PORTAL'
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
            title: t('docs.ocrSuccessToast'),
          });
        } catch (ocrErr) {
          const msg = localizeErrorMessage(ocrErr, locale, 'docs.ocrServiceErrDefault');
          setOcrErrorBanner(msg);
          notify({
            tone: 'warning',
            title: t('docs.ocrPartialWarnToast'),
            description: msg,
          });
        } finally {
          setRunningOcr(false);
        }
      }
    } catch (err) {
      notify({
        tone: 'error',
        title: t('docs.uploadErrTitle'),
        description: localizeErrorMessage(err, locale, 'docs.uploadErrTitle'),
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
        title: t('docs.reqNoMatterErr'),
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
        title: t('docs.reqValidationErr'),
        description: getFirstZodErrorMessage(parsed.error, locale),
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
        title: t('docs.reqCreatedToast'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('docs.reqErrTitle'),
        description: localizeErrorMessage(err, locale, 'docs.reqErrTitle'),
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
        title: t('docs.downloadErrTitle'),
        description: localizeErrorMessage(err, locale, 'docs.downloadErrTitle'),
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
        title: t('docs.versionAddedToast', { num: selectedDoc.currentVersionNumber + 1 }),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('docs.versionAddErrTitle'),
        description: localizeErrorMessage(err, locale, 'docs.versionAddErrTitle'),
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
        title: !docItem.clientVisible ? t('docs.portalSharedToast') : t('docs.portalRevokedToast'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('docs.visibilityErrTitle'),
        description: localizeErrorMessage(err, locale, 'docs.visibilityErrTitle'),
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
        title: t('docs.ocrManualSuccessToast'),
      });
    } catch (err) {
      const message = localizeErrorMessage(err, locale, 'docs.ocrServiceErrDefault');
      setOcrErrorBanner(message);
      notify({
        tone: 'error',
        title: t('docs.ocrErrTitle'),
        description: message,
      });
    } finally {
      setRunningOcr(false);
    }
  };

  const columns: ColumnDef<FirmDocumentDoc>[] = [
    {
      key: 'title',
      header: t('docs.colTitle'),
      sortValue: (row) => row.title,
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{row.title}</span>
            <TestDataBadge id={row.docId} />
            {row.isPortalUploadRequest && (
              <StatusBadge
                tone={row.portalRequestStatus === 'UPLOADED' ? 'success' : 'warning'}
                label={getPortalRequestStatusLabel(row.portalRequestStatus, locale)}
              />
            )}
          </div>
          <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
            {row.matterInternalRef ? `${row.matterInternalRef} — ${row.matterTitle}` : t('docs.internalFirmDoc')}
            {row.latestFileName ? ` · ${row.latestFileName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'category',
      header: t('docs.colCategory'),
      render: (row) => (
        <div className="flex flex-col gap-1 items-start">
          <span className="text-xs text-[#334155] dark:text-[#CBD5E1]">
            {getDocumentCategoryLabel(row.category, locale)}
          </span>
          <StatusBadge
            tone={confidentialityTone(row.confidentiality)}
            label={getDocumentConfidentialityLabel(row.confidentiality, locale)}
          />
        </div>
      ),
    },
    {
      key: 'version',
      header: t('docs.colVersion'),
      numeric: true,
      sortValue: (row) => row.currentVersionNumber,
      render: (row) =>
        row.currentVersionNumber > 0 ? (
          <div className="flex flex-col text-xs font-mono">
            <span>{t('docs.versionNumberLabel', { num: row.currentVersionNumber })}</span>
            {typeof row.latestSizeBytes === 'number' && (
              <span className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                {formatDigits(formatFileSizeFa(row.latestSizeBytes, locale))}
              </span>
            )}
          </div>
        ) : (
          <span className="text-xs text-[#526071] dark:text-[#9AA8BA]">{t('docs.awaitingClientFile')}</span>
        ),
    },
    {
      key: 'ocr',
      header: t('docs.colOcr'),
      render: (row) => (
        <StatusBadge tone={ocrStatusTone(row.ocrStatus)} label={getOcrStatusLabel(row.ocrStatus, locale)} />
      ),
    },
    {
      key: 'actions',
      header: t('docs.colActions'),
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
              {t('docs.downloadBtn')}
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
            {t('docs.manageOcrBtn')}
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
                    : t('docs.internalFirmDoc'),
                  record: row as unknown as Record<string, unknown>,
                })
              }
            >
              {t('common.delete')}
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
                icon={<ArrowRight className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />}
                onClick={() => {
                  setSelectedDocId(null);
                  setOcrErrorBanner(null);
                }}
              >
                {t('docs.backBtn')}
              </Button>
              <StatusBadge
                tone={confidentialityTone(selectedDoc.confidentiality)}
                label={getDocumentConfidentialityLabel(selectedDoc.confidentiality, locale)}
              />
              <StatusBadge
                tone={ocrStatusTone(selectedDoc.ocrStatus)}
                label={getOcrStatusLabel(selectedDoc.ocrStatus, locale)}
              />
              {selectedDoc.isPortalUploadRequest && (
                <StatusBadge
                  tone={selectedDoc.portalRequestStatus === 'UPLOADED' ? 'success' : 'warning'}
                  label={getPortalRequestStatusLabel(selectedDoc.portalRequestStatus, locale)}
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
                  {t('docs.downloadCurrentBtn')}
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
                    {t('docs.addVersionBtn')}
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
                  {selectedDoc.clientVisible ? t('docs.revokePortalBtn') : t('docs.sharePortalBtn')}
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
                        : t('docs.internalFirmDoc'),
                      record: selectedDoc as unknown as Record<string, unknown>,
                    })
                  }
                >
                  {t('docs.deleteBtn')}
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
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
              {t('docs.metaLine', {
                category: getDocumentCategoryLabel(selectedDoc.category, locale),
                matterText: selectedDoc.matterInternalRef
                  ? t('docs.matterRefLabel', {
                      ref: selectedDoc.matterInternalRef,
                      title: selectedDoc.matterTitle ?? '',
                    })
                  : t('docs.generalFirmDoc'),
                author: selectedDoc.createdByName,
              })}
            </p>
            {selectedDoc.description && (
              <p className="text-sm text-[#334155] dark:text-[#CBD5E1] mt-1">
                {selectedDoc.description}
              </p>
            )}
            {canManageVisibility && !selectedDoc.linkedClientPortalUid && (
              <p className="text-xs text-[#7D5A1D] dark:text-[#E5C17A] mt-1 inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                {t('docs.portalLinkRequirement')}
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
                  {t('docs.versionsTitleCount', { count: versions.length })}
                </h3>
              </div>
              <span className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                {t('docs.versionsImmutableBadge')}
              </span>
            </div>

            {loadingDetails && versions.length === 0 ? (
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">{t('docs.versionsLoading')}</p>
            ) : versions.length === 0 ? (
              <EmptyState
                title={t('docs.versionsEmptyTitle')}
                description={
                  selectedDoc.isPortalUploadRequest
                    ? t('docs.versionsEmptyRequestDesc')
                    : t('docs.versionsEmptyDefaultDesc')
                }
              />
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {versions.map((ver) => (
                  <div key={ver.versionId} className="py-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                        {t('docs.versionItemTitle', {
                          num: ver.versionNumber,
                          fileName: ver.fileName,
                        })}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        loading={downloadingVersionId === ver.versionId}
                        icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => void handleDownloadVersion(ver.docId, ver.versionId)}
                      >
                        {t('docs.getFileBtn')}
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#526071] dark:text-[#9AA8BA]">
                      <span>
                        {t('docs.fileSizeLabel', { size: formatDigits(formatFileSizeFa(ver.sizeBytes, locale)) })}
                      </span>
                      <span className="font-mono text-[11px]">SHA-256: {ver.sha256.slice(0, 12)}…</span>
                    </div>
                    <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                      {t('docs.uploadedByMeta', { author: ver.uploadedByName })}
                      {ver.uploadedAt ? ` · ${formatDateTime(ver.uploadedAt.toDate())}` : ''}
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
                    {t('docs.ocrPanelTitle')}
                  </h3>
                  <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                    {t('docs.ocrPanelSubtitle')}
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
                  {latestOcr ? t('docs.ocrRerunBtn') : t('docs.ocrRunBtn')}
                </Button>
              )}
            </div>

            {ocrErrorBanner && (
              <div className="mb-4 rounded-md border border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2] dark:bg-[#281214] p-3 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                <strong className="font-semibold">{t('docs.ocrBannerPrefix')} </strong>
                {ocrErrorBanner}
              </div>
            )}

            {!latestOcr ? (
              <EmptyState
                icon={<ScanText className="h-5 w-5" aria-hidden="true" />}
                title={t('docs.ocrEmptyTitle')}
                description={
                  selectedDoc.currentVersionId
                    ? canRunOcr
                      ? t('docs.ocrEmptyDescCanRun')
                      : t('docs.ocrEmptyDescNoPerm')
                    : t('docs.ocrEmptyDescNoFile')
                }
              />
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42] p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <CheckCircle2 className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
                    <span className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {t('docs.ocrOutputVersion', { num: latestOcr.versionNumber })}
                    </span>
                    <StatusBadge
                      tone={latestOcr.confidenceLevel === 'LOW' ? 'warning' : 'success'}
                      label={confidenceLabel(latestOcr.confidenceLevel)}
                    />
                  </div>
                  <span className="font-mono text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                    {latestOcr.modelName}
                  </span>
                </div>

                {latestOcr.summaryFa && (
                  <div className="flex flex-col gap-1">
                    <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {t('docs.ocrSummaryTitle')}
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
                        {t('docs.ocrDatesTitle')}
                      </p>
                      {latestOcr.detectedDates.length === 0 ? (
                        <span className="text-[#526071] dark:text-[#9AA8BA]">{t('docs.ocrNoneFound')}</span>
                      ) : (
                        <ul className="list-disc list-inside space-y-0.5 text-[#414E61] dark:text-[#CBD5E1]">
                          {latestOcr.detectedDates.map((dt, idx) => (
                            <li key={`${dt}_${idx}`}>{dt}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3">
                      <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-1.5">
                        {t('docs.ocrPartiesTitle')}
                      </p>
                      {latestOcr.detectedParties.length === 0 ? (
                        <span className="text-[#526071] dark:text-[#9AA8BA]">{t('docs.ocrNoneFound')}</span>
                      ) : (
                        <ul className="list-disc list-inside space-y-0.5 text-[#414E61] dark:text-[#CBD5E1]">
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
                    {t('docs.ocrTextTitle')}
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
              {t('docs.titleCount', { count: documents.length })}
            </h2>
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
              {t('docs.subtitle')}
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
                {t('docs.requestPortalBtn')}
              </Button>
            )}
            {canWriteDocs && (
              <Button
                size="sm"
                icon={<Upload className="h-4 w-4" aria-hidden="true" />}
                onClick={handleOpenUploadModal}
              >
                {t('docs.uploadBtn')}
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 mb-5">
          <div className="md:col-span-5 relative">
            <Search
              className="h-4 w-4 text-[#526071] dark:text-[#9AA8BA] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label={t('docs.searchAria')}
              placeholder={t('docs.searchPlaceholder')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full min-h-[40px] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] ps-9 pe-3 py-2 text-xs text-[#0F172A] dark:text-[#F4EFE6] placeholder:text-[#526071]/70 focus:outline-none focus:border-[#8C6623] focus:ring-2 focus:ring-[#8C6623]/20"
            />
          </div>

          <div className="md:col-span-3">
            <Select
              label=""
              aria-label={t('docs.categoryFilterAria')}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | DocumentCategory)}
              options={[
                { value: 'ALL', label: t('docs.categoryFilterAll') },
                ...DOCUMENT_CATEGORIES.map((c) => ({
                  value: c,
                  label: getDocumentCategoryLabel(c, locale),
                })),
              ]}
              className="min-h-[40px] text-xs"
            />
          </div>

          <div className="md:col-span-2">
            <Select
              label=""
              aria-label={t('docs.ocrFilterAria')}
              value={ocrFilter}
              onChange={(e) => setOcrFilter(e.target.value as 'ALL' | DocumentOcrStatus)}
              options={[
                { value: 'ALL', label: t('docs.ocrFilterAll') },
                ...OCR_STATUSES.map((s) => ({
                  value: s,
                  label: getOcrStatusLabel(s, locale),
                })),
              ]}
              className="min-h-[40px] text-xs"
            />
          </div>

          <div className="md:col-span-2">
            <Select
              label=""
              aria-label={t('docs.requestFilterAria')}
              value={requestFilter}
              onChange={(e) => setRequestFilter(e.target.value as 'ALL' | 'REQUESTS_ONLY')}
              options={[
                { value: 'ALL', label: t('docs.requestFilterAll') },
                { value: 'REQUESTS_ONLY', label: t('docs.requestFilterOnly') },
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
          emptyTitle={t('docs.emptyTitle')}
          emptyDescription={t('docs.emptyDesc')}
        />
      </section>

      {/* Dialog 1: Upload Private Document */}
      <Dialog
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        size="lg"
        title={t('docs.uploadDialogTitle')}
        description={t('docs.uploadDialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setUploadModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="upload-document-form" loading={uploadingDoc}>
              {t('docs.uploadSubmitBtn')}
            </Button>
          </>
        }
      >
        <form id="upload-document-form" onSubmit={handleUploadDocument} className="flex flex-col gap-4">
          <Input
            label={t('docs.fieldDocTitle')}
            required
            placeholder={t('docs.fieldDocTitlePlaceholder')}
            value={uploadTitle}
            onChange={(e) => setUploadTitle(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('docs.fieldMatterOptional')}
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
                { value: '', label: t('docs.fieldMatterGeneralOption') },
                ...matters.map((m) => ({
                  value: m.matterId,
                  label: `${m.internalRef} — ${m.title}`,
                })),
              ]}
            />
            <Select
              label={t('docs.fieldCategory')}
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value as DocumentCategory)}
              options={DOCUMENT_CATEGORIES.map((c) => ({
                value: c,
                label: getDocumentCategoryLabel(c, locale),
              }))}
            />
          </div>

          <Select
            label={t('docs.fieldConfidentiality')}
            value={uploadConfidentiality}
            onChange={(e) => setUploadConfidentiality(e.target.value as DocumentConfidentiality)}
            options={DOCUMENT_CONFIDENTIALITY_LEVELS.filter(
              (lvl) => lvl !== 'CLIENT_PORTAL' || canShareSelectedUploadToPortal,
            ).map((lvl) => ({
              value: lvl,
              label: getDocumentConfidentialityLabel(lvl, locale),
            }))}
            hint={
              canManageVisibility
                ? selectedUploadMatter?.linkedClientPortalUid
                  ? t('docs.confHintLinked')
                  : t('docs.confHintUnlinked')
                : t('docs.confHintNoPerm')
            }
          />

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="private-doc-file-input"
              className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]"
            >
              {t('docs.fieldSelectFile')} <span className="text-[#991B1B] dark:text-[#FCA5A5]">*</span>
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
                {t('docs.selectedFileSummary', {
                  name: uploadFile.name,
                  size: formatDigits(formatFileSizeFa(uploadFile.size, locale)),
                })}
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
              <span>{t('docs.autoRunOcrCheckbox')}</span>
            </label>
          )}

          <Textarea
            label={t('docs.fieldNotes')}
            placeholder={t('docs.fieldNotesPlaceholder')}
            value={uploadDescription}
            onChange={(e) => setUploadDescription(e.target.value)}
          />
        </form>
      </Dialog>

      {/* Dialog 2: Request Document From Client Portal */}
      <Dialog
        open={requestModalOpen}
        onClose={() => setRequestModalOpen(false)}
        title={t('docs.reqDialogTitle')}
        description={t('docs.reqDialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRequestModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              form="request-portal-doc-form"
              loading={savingRequest}
              disabled={portalLinkedMatters.length === 0}
            >
              {t('docs.reqSubmitBtn')}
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
              title={t('docs.reqNoPortalMattersTitle')}
              description={t('docs.reqNoPortalMattersDesc')}
            />
          ) : (
            <>
              <Select
                label={t('docs.reqMatterLabel')}
                required
                value={reqMatterId}
                onChange={(e) => setReqMatterId(e.target.value)}
                options={portalLinkedMatters.map((m) => ({
                  value: m.matterId,
                  label: `${m.internalRef} — ${m.title}`,
                }))}
              />

              <Input
                label={t('docs.reqTitleLabel')}
                required
                placeholder={t('docs.reqTitlePlaceholder')}
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
              />

              <Select
                label={t('docs.reqCategoryLabel')}
                value={reqCategory}
                onChange={(e) => setReqCategory(e.target.value as DocumentCategory)}
                options={DOCUMENT_CATEGORIES.map((c) => ({
                  value: c,
                  label: getDocumentCategoryLabel(c, locale),
                }))}
              />

              <Textarea
                label={t('docs.reqGuidanceLabel')}
                placeholder={t('docs.reqGuidancePlaceholder')}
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
