import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  DatabaseBackup,
  Download,
  FlaskConical,
  HardDriveDownload,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { hasPermission } from '../../../shared/auth/roles.ts';
import {
  FACTORY_RESET_KEYWORD,
  getTrashResourceLabel,
  parseAndVerifyBackupEnvelope,
  type FirmBackupBundle,
} from '../../../shared/admin/dataLifecycle.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { ConfirmDialog } from '../../design-system/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import {
  createFullFirmBackup,
  deleteFirmBackup,
  executeFactoryReset,
  getTestDataSummary,
  loadBackupJsonFromVault,
  permanentlyDeleteTrash,
  purgeAllTestData,
  restoreFirmBackup,
  restoreFromTrash,
  saveBackupTextToUserDestination,
  seedIsolatedTestData,
  type BackupSaveDestination,
  type TestDataSummary,
} from './dataManagementService.ts';
import {
  useFirmBackupsAndTrash,
  type BackupMetadataItem,
  type TrashEntryItem,
} from './useFirmBackupsAndTrash.ts';

export function FirmDataLifecyclePanel() {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { notify } = useToast();
  const { locale, t, formatDateTime, formatDigits, localizeError } = useI18n();
  const { trashEntries, backups, loading: hooksLoading } = useFirmBackupsAndTrash(true);

  const canManageData = activeMembership
    ? hasPermission(activeMembership.roles, 'firm.data.manage')
    : false;
  const actorName = profile?.displayName ?? user?.displayName ?? user?.email ?? t('lifecycle.defaultActor');

  const formatBytesLocalized = (bytes: number): string => {
    if (bytes < 1024) {
      return t('lifecycle.bytesUnit', { value: formatDigits(bytes) });
    }
    if (bytes < 1024 * 1024) {
      return t('lifecycle.kbUnit', { value: formatDigits((bytes / 1024).toFixed(1)) });
    }
    return t('lifecycle.mbUnit', { value: formatDigits((bytes / (1024 * 1024)).toFixed(2)) });
  };

  // Progress & Status Banner
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [progressText, setProgressText] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  // Test Data State
  const [testSummary, setTestSummary] = useState<TestDataSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [confirmPurgeTestOpen, setConfirmPurgeTestOpen] = useState(false);

  // Backup State
  const [backupLabel, setBackupLabel] = useState('');
  const [backupDest, setBackupDest] = useState<BackupSaveDestination>('LOCAL_AND_CLOUD');
  const [includeTestInBackup, setIncludeTestInBackup] = useState(false);

  // Restore / Delete Backup State
  const [restoreCandidate, setRestoreCandidate] = useState<{
    source: 'VAULT' | 'LOCAL_FILE';
    title: string;
    backupId?: string;
    rawJson?: string;
    parsedSummary?: FirmBackupBundle;
  } | null>(null);
  const [createPreRestoreBackup, setCreatePreRestoreBackup] = useState(true);
  const [deleteBackupTarget, setDeleteBackupTarget] = useState<BackupMetadataItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Trash State
  const [trashSearch, setTrashSearch] = useState('');
  const [trashFilter, setTrashFilter] = useState<'ALL' | 'REAL_ONLY' | 'TEST_ONLY'>('ALL');
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<TrashEntryItem | null>(null);

  // Factory Reset State
  const [factoryResetOpen, setFactoryResetOpen] = useState(false);
  const [preResetBackupLoading, setPreResetBackupLoading] = useState(false);

  const refreshTestSummary = async () => {
    if (!activeFirm || !user) return;
    setLoadingSummary(true);
    try {
      const summary = await getTestDataSummary(activeFirm, user.uid, locale);
      setTestSummary(summary);
    } catch {
      // Keep quiet on initial transient checks
    } finally {
      setLoadingSummary(false);
    }
  };

  useEffect(() => {
    if (canManageData && activeFirm && user) {
      void refreshTestSummary();
    }
  }, [canManageData, activeFirm?.firmId, user?.uid, locale]);

  const filteredTrash = useMemo(() => {
    const q = trashSearch.trim().toLowerCase();
    return trashEntries.filter((entry) => {
      if (trashFilter === 'REAL_ONLY' && entry.isTestData) return false;
      if (trashFilter === 'TEST_ONLY' && !entry.isTestData) return false;
      if (!q) return true;
      const typeLabel = getTrashResourceLabel(entry.resourceType, locale);
      return (
        entry.title.toLowerCase().includes(q) ||
        (entry.subtitle ?? '').toLowerCase().includes(q) ||
        typeLabel.toLowerCase().includes(q) ||
        entry.originalId.toLowerCase().includes(q)
      );
    });
  }, [trashEntries, trashSearch, trashFilter, locale]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const startProgress = (actionKey: string, initialText: string) => {
    setBusyAction(actionKey);
    setProgressPct(5);
    setProgressText(initialText);
    setStatusBanner(null);
  };

  const finishProgress = () => {
    setBusyAction(null);
    setProgressPct(0);
    setProgressText('');
  };

  // --- Handlers: Test Data ---
  const handleSeedTestData = async () => {
    startProgress('SEED_TEST', t('lifecycle.progress.seeding'));
    try {
      const res = await seedIsolatedTestData({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        memberships: firmMemberships,
        locale,
        onProgress: (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
      });
      await refreshTestSummary();
      const msg = t('lifecycle.test.seededMsg', { count: formatDigits(res.createdCount) });
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: t('lifecycle.test.seededTitle'), description: msg });
    } catch (error) {
      const msg = localizeError(error, 'lifecycle.test.seedErrDefault');
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: t('lifecycle.test.seedErrTitle'), description: msg });
    } finally {
      finishProgress();
    }
  };

  const handlePurgeTestData = async () => {
    startProgress('PURGE_TEST', t('lifecycle.progress.purgingTest'));
    try {
      const res = await purgeAllTestData(
        activeFirm,
        user.uid,
        (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
        locale,
      );
      await refreshTestSummary();
      setConfirmPurgeTestOpen(false);
      const msg = t('lifecycle.test.purgedMsg', { count: formatDigits(res.deletedCount) });
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: t('lifecycle.test.purgedTitle'), description: msg });
    } catch (error) {
      const msg = localizeError(error, 'lifecycle.test.purgeErrDefault');
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: t('lifecycle.test.purgeErrTitle'), description: msg });
    } finally {
      finishProgress();
    }
  };

  // --- Handlers: Full Backup & Restore ---
  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    startProgress('BACKUP', t('lifecycle.progress.creatingBackup'));
    try {
      const res = await createFullFirmBackup({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        label: backupLabel || t('lifecycle.defaultBackupLabel', { firm: activeFirm.name }),
        backupKind: 'MANUAL',
        destination: backupDest,
        includeTestData: includeTestInBackup,
        locale,
        onProgress: (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
      });
      setBackupLabel('');
      const msg = res.fileResult?.cancelledByUser
        ? t('lifecycle.backup.savedCloudOnly', { count: formatDigits(res.totalRecords) })
        : t('lifecycle.backup.savedFull', {
            count: formatDigits(res.totalRecords),
            size: formatBytesLocalized(res.totalBytes),
            hash: res.checksumSha256.slice(0, 12),
          });
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: t('lifecycle.backup.createdTitle'), description: msg });
    } catch (error) {
      const msg = localizeError(error, 'lifecycle.backup.createErrDefault');
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: t('lifecycle.backup.createErrTitle'), description: msg });
    } finally {
      finishProgress();
    }
  };

  const handleDownloadVaultBackup = async (item: BackupMetadataItem) => {
    startProgress('DOWNLOAD_BACKUP', t('lifecycle.progress.downloadingVault'));
    try {
      const jsonText = await loadBackupJsonFromVault(activeFirm, user.uid, item.backupId, locale);
      const fileName = `sina_${activeFirm.slug}_backup_${item.createdAtJalali.replace(/\//g, '-')}_${item.backupId.slice(-6)}.json`;
      const res = await saveBackupTextToUserDestination(fileName, jsonText);
      if (!res.cancelledByUser) {
        notify({
          tone: 'success',
          title: t('lifecycle.backup.fileSavedTitle'),
          description: t('lifecycle.backup.fileSavedDesc', { fileName: res.fileName }),
        });
      }
    } catch (error) {
      notify({
        tone: 'error',
        title: t('lifecycle.backup.downloadErrTitle'),
        description: localizeError(error, 'lifecycle.backup.downloadErrDesc'),
      });
    } finally {
      finishProgress();
    }
  };

  const handleSelectLocalBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const verified = await parseAndVerifyBackupEnvelope(text, locale);
      if (!verified.valid) {
        notify({ tone: 'error', title: t('lifecycle.backup.invalidFileTitle'), description: verified.error });
        setStatusBanner({ tone: 'error', message: verified.error });
        return;
      }
      if (verified.bundle.firmId !== activeFirm.firmId) {
        const msg = t('lifecycle.backup.firmMismatchDesc', { firmName: verified.bundle.firmName });
        notify({ tone: 'error', title: t('lifecycle.backup.firmMismatchTitle'), description: msg });
        setStatusBanner({ tone: 'error', message: msg });
        return;
      }
      setRestoreCandidate({
        source: 'LOCAL_FILE',
        title: verified.bundle.label,
        rawJson: text,
        parsedSummary: verified.bundle,
      });
    } catch {
      notify({
        tone: 'error',
        title: t('lifecycle.backup.readErrTitle'),
        description: t('lifecycle.backup.readErrDesc'),
      });
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreCandidate) return;
    startProgress('RESTORE', t('lifecycle.progress.restoring'));
    try {
      const rawJson =
        restoreCandidate.source === 'VAULT' && restoreCandidate.backupId
          ? await loadBackupJsonFromVault(activeFirm, user.uid, restoreCandidate.backupId, locale)
          : restoreCandidate.rawJson ?? '';

      const res = await restoreFirmBackup({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        rawJson,
        createPreRestoreBackup,
        locale,
        onProgress: (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
      });
      setRestoreCandidate(null);
      await refreshTestSummary();
      const msg = t('lifecycle.restore.doneMsg', {
        count: formatDigits(res.restoredCount),
        label: res.bundle.label,
      });
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: t('lifecycle.restore.doneTitle'), description: msg });
    } catch (error) {
      const msg = localizeError(error, 'lifecycle.restore.errDefault');
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: t('lifecycle.restore.errTitle'), description: msg });
    } finally {
      finishProgress();
    }
  };

  const handleConfirmDeleteBackup = async () => {
    if (!deleteBackupTarget) return;
    startProgress('DEL_BACKUP', t('lifecycle.progress.deletingBackup'));
    try {
      await deleteFirmBackup(
        activeFirm,
        user.uid,
        deleteBackupTarget.backupId,
        deleteBackupTarget.label,
        locale,
      );
      setDeleteBackupTarget(null);
      notify({ tone: 'success', title: t('lifecycle.backup.deletedTitle') });
    } catch (error) {
      notify({
        tone: 'error',
        title: t('lifecycle.backup.deleteErrTitle'),
        description: localizeError(error, 'lifecycle.backup.deleteErrDefault'),
      });
    } finally {
      finishProgress();
    }
  };

  // --- Handlers: Trash ---
  const handleRestoreTrashItem = async (entry: TrashEntryItem) => {
    startProgress('RESTORE_TRASH', t('lifecycle.progress.restoringTrash', { title: entry.title }));
    try {
      await restoreFromTrash(activeFirm, user.uid, entry, locale);
      await refreshTestSummary();
      notify({
        tone: 'success',
        title: t('lifecycle.trash.restoredTitle'),
        description: t('lifecycle.trash.restoredDesc', {
          label: getTrashResourceLabel(entry.resourceType, locale),
        }),
      });
    } catch (error) {
      notify({
        tone: 'error',
        title: t('lifecycle.trash.restoreErrTitle'),
        description: localizeError(error, 'lifecycle.trash.restoreErrDefault'),
      });
    } finally {
      finishProgress();
    }
  };

  const handleConfirmPermanentTrashDelete = async () => {
    if (!permanentDeleteTarget) return;
    startProgress('PURGE_TRASH', t('lifecycle.progress.purgingTrash'));
    try {
      await permanentlyDeleteTrash(activeFirm, user.uid, permanentDeleteTarget, locale);
      setPermanentDeleteTarget(null);
      await refreshTestSummary();
      notify({ tone: 'success', title: t('lifecycle.trash.purgedTitle') });
    } catch (error) {
      notify({
        tone: 'error',
        title: t('lifecycle.trash.purgeErrTitle'),
        description: localizeError(error, 'lifecycle.trash.purgeErrDefault'),
      });
    } finally {
      finishProgress();
    }
  };

  // --- Handlers: Factory Reset ---
  const handlePreResetBackup = async () => {
    setPreResetBackupLoading(true);
    try {
      const res = await createFullFirmBackup({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        label: t('lifecycle.preResetBackupLabel', { firm: activeFirm.name }),
        backupKind: 'PRE_RESET',
        destination: 'LOCAL_AND_CLOUD',
        includeTestData: false,
        locale,
      });
      notify({
        tone: 'success',
        title: t('lifecycle.reset.preBackupTitle'),
        description: t('lifecycle.reset.preBackupDesc', { count: formatDigits(res.totalRecords) }),
      });
    } catch (error) {
      notify({
        tone: 'error',
        title: t('lifecycle.reset.preBackupErrTitle'),
        description: localizeError(error, 'lifecycle.reset.preBackupErrDefault'),
      });
    } finally {
      setPreResetBackupLoading(false);
    }
  };

  const handleConfirmFactoryReset = async () => {
    startProgress('FACTORY_RESET', t('lifecycle.progress.factoryReset'));
    try {
      const res = await executeFactoryReset({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        confirmationText: FACTORY_RESET_KEYWORD,
        createPreResetBackup: false,
        locale,
        onProgress: (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
      });
      setFactoryResetOpen(false);
      await refreshTestSummary();
      const msg = t('lifecycle.reset.doneMsg', { count: formatDigits(res.deletedCount) });
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: t('lifecycle.reset.doneTitle'), description: msg });
    } catch (error) {
      const msg = localizeError(error, 'lifecycle.reset.errDefault');
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: t('lifecycle.reset.errTitle'), description: msg });
    } finally {
      finishProgress();
    }
  };

  const backupColumns: ColumnDef<BackupMetadataItem>[] = [
    {
      key: 'label',
      header: t('lifecycle.col.backupTitle'),
      render: (b) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-xs text-[#0F172A] dark:text-[#F4EFE6]">
            {b.label}
          </span>
          <span className="font-mono text-[10px] text-[#526071] dark:text-[#9AA8BA]">
            SHA-256: {b.checksumSha256.slice(0, 14)}...
          </span>
        </div>
      ),
    },
    {
      key: 'kind',
      header: t('lifecycle.col.kind'),
      render: (b) => (
        <StatusBadge
          tone={
            b.backupKind === 'PRE_RESET'
              ? 'warning'
              : b.backupKind === 'PRE_RESTORE'
                ? 'info'
                : 'success'
          }
          label={
            b.backupKind === 'PRE_RESET'
              ? t('lifecycle.kind.preReset')
              : b.backupKind === 'PRE_RESTORE'
                ? t('lifecycle.kind.preRestore')
                : t('lifecycle.kind.manual')
          }
        />
      ),
    },
    {
      key: 'date',
      header: t('lifecycle.col.recordedAt'),
      render: (b) => (
        <span className="text-xs tabular-nums">
          {b.createdAt ? formatDateTime(b.createdAt.toDate()) : formatDigits(b.createdAtJalali)}
        </span>
      ),
    },
    {
      key: 'stats',
      header: t('lifecycle.col.sizeAndCount'),
      render: (b) => (
        <span className="text-xs text-[#334155] dark:text-[#CBD5E1]">
          {t('lifecycle.recordsCount', { count: formatDigits(b.totalRecords) })} •{' '}
          {formatBytesLocalized(b.totalBytes)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('lifecycle.col.actions'),
      render: (b) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(busyAction)}
            icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void handleDownloadVaultBackup(b)}
          >
            {t('lifecycle.btn.downloadFile')}
          </Button>
          {canManageData && (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={Boolean(busyAction)}
                icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() =>
                  setRestoreCandidate({
                    source: 'VAULT',
                    title: b.label,
                    backupId: b.backupId,
                  })
                }
              >
                {t('lifecycle.btn.restore')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={Boolean(busyAction)}
                aria-label={t('lifecycle.aria.deleteBackup')}
                onClick={() => setDeleteBackupTarget(b)}
              >
                <Trash2 className="h-4 w-4 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const trashColumns: ColumnDef<TrashEntryItem>[] = [
    {
      key: 'title',
      header: t('lifecycle.col.trashTitle'),
      render: (entry) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-xs text-[#0F172A] dark:text-[#F4EFE6]">
              {entry.title}
            </span>
            <TestDataBadge id={entry.originalId} isTestData={entry.isTestData} />
          </div>
          {entry.subtitle && (
            <span className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">{entry.subtitle}</span>
          )}
        </div>
      ),
    },
    {
      key: 'type',
      header: t('lifecycle.col.section'),
      render: (entry) => (
        <StatusBadge
          tone="neutral"
          showIcon={false}
          label={getTrashResourceLabel(entry.resourceType, locale)}
        />
      ),
    },
    {
      key: 'deletedBy',
      header: t('lifecycle.col.deletedBy'),
      render: (entry) => (
        <div className="flex flex-col text-[11px] text-[#334155] dark:text-[#CBD5E1]">
          <span>{entry.deletedByName}</span>
          <span className="tabular-nums text-[#526071] dark:text-[#9AA8BA]">
            {entry.deletedAt ? formatDateTime(entry.deletedAt.toDate()) : t('lifecycle.trash.momentAgo')}
          </span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: t('lifecycle.col.trashActions'),
      render: (entry) => (
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(busyAction)}
            icon={<ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void handleRestoreTrashItem(entry)}
          >
            {t('lifecycle.btn.restore')}
          </Button>
          {canManageData && (
            <Button
              size="sm"
              variant="ghost"
              disabled={Boolean(busyAction)}
              aria-label={t('lifecycle.aria.purgeTrash')}
              onClick={() => setPermanentDeleteTarget(entry)}
            >
              <Trash2 className="h-4 w-4 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const percentSuffix = locale === 'en' ? '%' : '٪';

  return (
    <div className="flex flex-col gap-6">
      {(busyAction || statusBanner) && (
        <div
          className={`rounded-lg border p-4 ${
            busyAction
              ? 'border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D]'
              : statusBanner?.tone === 'success'
                ? 'border-[#BFE0D0] dark:border-[#1E543D] bg-[#ECF7F2] dark:bg-[#0D261D]'
                : 'border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2] dark:bg-[#281214]'
          }`}
        >
          {busyAction ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-medium text-[#7D5A1D] dark:text-[#E5C17A]">
                <span>{progressText}</span>
                <span className="tabular-nums">
                  {formatDigits(progressPct)}
                  {percentSuffix}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#FDFCF9] dark:bg-[#0D1420] overflow-hidden">
                <div
                  className="h-full bg-[#8C6623] dark:bg-[#D1AA63] transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(4, progressPct))}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 text-xs font-medium">
              <span
                className={
                  statusBanner?.tone === 'success'
                    ? 'text-[#14533C] dark:text-[#6EE7B7]'
                    : 'text-[#991B1B] dark:text-[#FCA5A5]'
                }
              >
                {statusBanner?.message}
              </span>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer"
              >
                {t('lifecycle.banner.close')}
              </button>
            </div>
          )}
        </div>
      )}

      {canManageData && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <DatabaseBackup className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <div>
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('lifecycle.section.backupTitle')}
                </h3>
                <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                  {t('lifecycle.section.backupDesc')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handleSelectLocalBackupFile(e)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={Boolean(busyAction)}
                icon={<Upload className="h-4 w-4" aria-hidden="true" />}
                onClick={() => fileInputRef.current?.click()}
              >
                {t('lifecycle.btn.restoreFromFile')}
              </Button>
            </div>
          </div>

          <form onSubmit={(e) => void handleCreateBackup(e)} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="min-w-0">
              <Input
                label={t('lifecycle.input.backupLabel')}
                placeholder={t('lifecycle.input.backupPlaceholder', { firm: activeFirm.name })}
                value={backupLabel}
                onChange={(e) => setBackupLabel(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Select
                label={t('lifecycle.input.backupDest')}
                value={backupDest}
                onChange={(e) => setBackupDest(e.target.value as BackupSaveDestination)}
                options={[
                  { value: 'LOCAL_AND_CLOUD', label: t('lifecycle.dest.localAndCloud') },
                  { value: 'LOCAL_FILE_ONLY', label: t('lifecycle.dest.localOnly') },
                  { value: 'CLOUD_VAULT', label: t('lifecycle.dest.cloudOnly') },
                ]}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 md:justify-end">
              <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTestInBackup}
                  onChange={(e) => setIncludeTestInBackup(e.target.checked)}
                  className="rounded border-[#DFD9CB] dark:border-[#222E42] accent-[#8C6623] dark:accent-[#D1AA63]"
                />
                <span>{t('lifecycle.checkbox.includeTest')}</span>
              </label>
              <Button
                type="submit"
                loading={busyAction === 'BACKUP'}
                disabled={Boolean(busyAction) && busyAction !== 'BACKUP'}
                icon={<HardDriveDownload className="h-4 w-4" aria-hidden="true" />}
              >
                {t('lifecycle.btn.createBackup')}
              </Button>
            </div>
          </form>

          <DataTable
            columns={backupColumns}
            rows={backups}
            rowKey={(b) => b.backupId}
            loading={hooksLoading}
            emptyTitle={t('lifecycle.empty.backupTitle')}
            emptyDescription={t('lifecycle.empty.backupDesc')}
          />
        </section>
      )}

      {canManageData && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <FlaskConical className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <div>
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('lifecycle.section.testTitle')}
                </h3>
                <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                  {t('lifecycle.section.testDesc')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                loading={loadingSummary}
                icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void refreshTestSummary()}
              >
                {t('lifecycle.btn.refreshStats')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                loading={busyAction === 'SEED_TEST'}
                disabled={Boolean(busyAction) && busyAction !== 'SEED_TEST'}
                icon={<FlaskConical className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handleSeedTestData()}
              >
                {t('lifecycle.btn.seedTest')}
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={
                  Boolean(busyAction) ||
                  (testSummary !== null && testSummary.totalTestRecords === 0)
                }
                icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setConfirmPurgeTestOpen(true)}
              >
                {t('lifecycle.btn.purgeTest')}
              </Button>
            </div>
          </div>

          {testSummary && (
            <div className="pt-4 border-t border-[#DFD9CB] dark:border-[#222E42]">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                  {t('lifecycle.test.currentStatus')}
                </span>
                <StatusBadge
                  tone={testSummary.totalTestRecords > 0 ? 'info' : 'neutral'}
                  label={t('lifecycle.test.activeBadge', {
                    count: formatDigits(testSummary.totalTestRecords),
                  })}
                />
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#334155] dark:text-[#CBD5E1]">
                {Object.entries(testSummary.byModule)
                  .filter(([, count]) => count > 0)
                  .map(([label, count]) => (
                    <span key={label} className="inline-flex items-center gap-1.5">
                      <span>{label}:</span>
                      <strong className="tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                        {formatDigits(count)}
                      </strong>
                    </span>
                  ))}
                {testSummary.totalTestRecords === 0 && (
                  <span className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                    {t('lifecycle.test.noneFound')}
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ArchiveRestore className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('lifecycle.section.trashTitle')}
              </h3>
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                {t('lifecycle.section.trashDesc')}
              </p>
            </div>
          </div>
          <StatusBadge
            tone={trashEntries.length > 0 ? 'warning' : 'neutral'}
            label={t('lifecycle.trash.countBadge', { count: formatDigits(trashEntries.length) })}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="md:col-span-2 min-w-0">
            <Input
              label={t('lifecycle.trash.searchLabel')}
              placeholder={t('lifecycle.trash.searchPlaceholder')}
              value={trashSearch}
              onChange={(e) => setTrashSearch(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <Select
              label={t('lifecycle.trash.filterLabel')}
              value={trashFilter}
              onChange={(e) => setTrashFilter(e.target.value as 'ALL' | 'REAL_ONLY' | 'TEST_ONLY')}
              options={[
                { value: 'ALL', label: t('lifecycle.trash.filterAll') },
                { value: 'REAL_ONLY', label: t('lifecycle.trash.filterReal') },
                { value: 'TEST_ONLY', label: t('lifecycle.trash.filterTest') },
              ]}
            />
          </div>
        </div>

        <DataTable
          columns={trashColumns}
          rows={filteredTrash}
          rowKey={(entry) => entry.trashId}
          loading={hooksLoading}
          emptyTitle={t('lifecycle.empty.trashTitle')}
          emptyDescription={t('lifecycle.empty.trashDesc')}
        />
      </section>

      {canManageData && (
        <section className="rounded-lg border border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2] dark:bg-[#281214] p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="h-5 w-5 text-[#991B1B] dark:text-[#FCA5A5] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <h3 className="text-base font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                  {t('lifecycle.section.resetTitle')}
                </h3>
                <p className="text-xs text-[#334155] dark:text-[#CBD5E1] mt-1 leading-6">
                  {t('lifecycle.section.resetDesc')}
                </p>
              </div>
            </div>
            <Button
              variant="danger"
              disabled={Boolean(busyAction)}
              icon={<AlertTriangle className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setFactoryResetOpen(true)}
            >
              {t('lifecycle.btn.factoryReset')}
            </Button>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmPurgeTestOpen}
        onClose={() => setConfirmPurgeTestOpen(false)}
        onConfirm={handlePurgeTestData}
        loading={busyAction === 'PURGE_TEST'}
        title={t('lifecycle.dialog.purgeTestTitle')}
        description={t('lifecycle.dialog.purgeTestDesc')}
        warningNotes={[
          t('lifecycle.dialog.purgeTestWarn1'),
          t('lifecycle.dialog.purgeTestWarn2'),
        ]}
        confirmLabel={t('lifecycle.dialog.purgeTestConfirm')}
      />

      <ConfirmDialog
        open={Boolean(restoreCandidate)}
        onClose={() => setRestoreCandidate(null)}
        onConfirm={handleConfirmRestore}
        loading={busyAction === 'RESTORE'}
        tone="warning"
        title={t('lifecycle.dialog.restoreTitle')}
        description={t('lifecycle.dialog.restoreDesc', { title: restoreCandidate?.title ?? '' })}
        warningNotes={[
          ...(restoreCandidate?.parsedSummary
            ? [
                t('lifecycle.dialog.restoreRecords', {
                  count: formatDigits(restoreCandidate.parsedSummary.totalRecords),
                  date: formatDigits(restoreCandidate.parsedSummary.createdAtJalali),
                }),
                t('lifecycle.dialog.restoreChecksum', {
                  hash: restoreCandidate.parsedSummary.checksumSha256?.slice(0, 12) ?? '',
                }),
              ]
            : [t('lifecycle.dialog.restoreChecksumPending')]),
          createPreRestoreBackup
            ? t('lifecycle.dialog.restoreAutoBackupOn')
            : t('lifecycle.dialog.restoreAutoBackupOff'),
        ]}
        confirmLabel={t('lifecycle.dialog.restoreConfirm')}
        secondaryAction={{
          label: createPreRestoreBackup
            ? t('lifecycle.dialog.restoreToggleOn')
            : t('lifecycle.dialog.restoreToggleOff'),
          onClick: () => setCreatePreRestoreBackup((prev) => !prev),
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteBackupTarget)}
        onClose={() => setDeleteBackupTarget(null)}
        onConfirm={handleConfirmDeleteBackup}
        loading={busyAction === 'DEL_BACKUP'}
        title={t('lifecycle.dialog.deleteBackupTitle')}
        description={t('lifecycle.dialog.deleteBackupDesc', { label: deleteBackupTarget?.label ?? '' })}
        confirmLabel={t('lifecycle.dialog.deleteBackupConfirm')}
      />

      <ConfirmDialog
        open={Boolean(permanentDeleteTarget)}
        onClose={() => setPermanentDeleteTarget(null)}
        onConfirm={handleConfirmPermanentTrashDelete}
        loading={busyAction === 'PURGE_TRASH'}
        title={t('lifecycle.dialog.purgeTrashTitle')}
        description={t('lifecycle.dialog.purgeTrashDesc', { title: permanentDeleteTarget?.title ?? '' })}
        confirmLabel={t('lifecycle.dialog.purgeTrashConfirm')}
      />

      <ConfirmDialog
        open={factoryResetOpen}
        onClose={() => setFactoryResetOpen(false)}
        onConfirm={handleConfirmFactoryReset}
        loading={busyAction === 'FACTORY_RESET'}
        tone="danger"
        title={t('lifecycle.dialog.resetTitle')}
        description={t('lifecycle.dialog.resetDesc')}
        warningNotes={[
          t('lifecycle.dialog.resetWarn1'),
          t('lifecycle.dialog.resetWarn2'),
        ]}
        confirmKeyword={FACTORY_RESET_KEYWORD}
        confirmKeywordLabel={t('lifecycle.dialog.resetKeywordLabel', { keyword: FACTORY_RESET_KEYWORD })}
        confirmLabel={t('lifecycle.dialog.resetConfirm')}
        secondaryAction={{
          label: t('lifecycle.dialog.resetPreBackupBtn'),
          loading: preResetBackupLoading,
          onClick: handlePreResetBackup,
        }}
      />

      <div className="flex items-center gap-2 text-[11px] text-[#526071] dark:text-[#9AA8BA] px-1">
        <ShieldCheck className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7] shrink-0" aria-hidden="true" />
        <span>{t('lifecycle.securityFooter')}</span>
      </div>
    </div>
  );
}
