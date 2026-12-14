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
  parseAndVerifyBackupEnvelope,
  TRASH_RESOURCE_LABELS_FA,
  type FirmBackupBundle,
} from '../../../shared/admin/dataLifecycle.ts';
import { formatJalaliDateTime, toPersianDigits } from '../../../shared/localization/jalali.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { ConfirmDialog } from '../../design-system/ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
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

function formatBytesFa(bytes: number): string {
  if (bytes < 1024) return `${toPersianDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${toPersianDigits((bytes / 1024).toFixed(1))} کیلوبایت`;
  return `${toPersianDigits((bytes / (1024 * 1024)).toFixed(2))} مگابایت`;
}

export function FirmDataLifecyclePanel() {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { notify } = useToast();
  const { trashEntries, backups, loading: hooksLoading } = useFirmBackupsAndTrash(true);

  const canManageData = activeMembership
    ? hasPermission(activeMembership.roles, 'firm.data.manage')
    : false;
  const actorName = profile?.displayName ?? user?.displayName ?? user?.email ?? 'مدیر سامانه';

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
      const summary = await getTestDataSummary(activeFirm, user.uid);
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
  }, [canManageData, activeFirm?.firmId, user?.uid]);

  const filteredTrash = useMemo(() => {
    const q = trashSearch.trim().toLowerCase();
    return trashEntries.filter((entry) => {
      if (trashFilter === 'REAL_ONLY' && entry.isTestData) return false;
      if (trashFilter === 'TEST_ONLY' && !entry.isTestData) return false;
      if (!q) return true;
      const typeLabel = TRASH_RESOURCE_LABELS_FA[entry.resourceType] ?? entry.resourceType;
      return (
        entry.title.toLowerCase().includes(q) ||
        (entry.subtitle ?? '').toLowerCase().includes(q) ||
        typeLabel.toLowerCase().includes(q) ||
        entry.originalId.toLowerCase().includes(q)
      );
    });
  }, [trashEntries, trashSearch, trashFilter]);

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
    startProgress('SEED_TEST', 'ایجاد داده‌های آزمایشی ایزوله...');
    try {
      const res = await seedIsolatedTestData({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        memberships: firmMemberships,
        onProgress: (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
      });
      await refreshTestSummary();
      const msg = `${toPersianDigits(res.createdCount)} رکورد آزمایشی واقعی‌نما در تمامی بخش‌ها ثبت شد.`;
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: 'داده‌های آزمایشی ایجاد شدند', description: msg });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'ایجاد داده‌های آزمایشی با خطا مواجه شد.';
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: 'خطا در ایجاد داده‌های آزمایشی', description: msg });
    } finally {
      finishProgress();
    }
  };

  const handlePurgeTestData = async () => {
    startProgress('PURGE_TEST', 'در حال پاک‌سازی داده‌های آزمایشی...');
    try {
      const res = await purgeAllTestData(activeFirm, user.uid, (pct, text) => {
        setProgressPct(pct);
        setProgressText(text);
      });
      await refreshTestSummary();
      setConfirmPurgeTestOpen(false);
      const msg = `${toPersianDigits(res.deletedCount)} رکورد آزمایشی پاک‌سازی شد؛ داده‌های واقعی کاملاً حفظ شدند.`;
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: 'داده‌های آزمایشی پاک‌سازی شدند', description: msg });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'پاک‌سازی داده‌های آزمایشی ناموفق بود.';
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: 'خطا در پاک‌سازی', description: msg });
    } finally {
      finishProgress();
    }
  };

  // --- Handlers: Full Backup & Restore ---
  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    startProgress('BACKUP', 'تهیه نسخه پشتیبان کامل...');
    try {
      const res = await createFullFirmBackup({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        label: backupLabel || `نسخه پشتیبان کامل ${activeFirm.name}`,
        backupKind: 'MANUAL',
        destination: backupDest,
        includeTestData: includeTestInBackup,
        onProgress: (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
      });
      setBackupLabel('');
      const msg = res.fileResult?.cancelledByUser
        ? `نسخه پشتیبان در خزانه ابری ثبت شد (${toPersianDigits(res.totalRecords)} رکورد)، اما ذخیره فایل محلی توسط کاربر لغو گردید.`
        : `نسخه پشتیبان کامل با ${toPersianDigits(res.totalRecords)} رکورد و حجم ${formatBytesFa(res.totalBytes)} با موفقیت تهیه شد (SHA-256: ${res.checksumSha256.slice(0, 12)}...).`;
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: 'پشتیبان‌گیری کامل انجام شد', description: msg });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'تهیه نسخه پشتیبان با خطا مواجه شد.';
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: 'خطا در پشتیبان‌گیری', description: msg });
    } finally {
      finishProgress();
    }
  };

  const handleDownloadVaultBackup = async (item: BackupMetadataItem) => {
    startProgress('DOWNLOAD_BACKUP', 'دریافت قطعات نسخه پشتیبان از خزانه...');
    try {
      const jsonText = await loadBackupJsonFromVault(activeFirm, user.uid, item.backupId);
      const fileName = `sina_${activeFirm.slug}_backup_${item.createdAtJalali.replace(/\//g, '-')}_${item.backupId.slice(-6)}.json`;
      const res = await saveBackupTextToUserDestination(fileName, jsonText);
      if (!res.cancelledByUser) {
        notify({
          tone: 'success',
          title: 'فایل پشتیبان ذخیره شد',
          description: `فایل ${res.fileName} با موفقیت ذخیره گردید.`,
        });
      }
    } catch (error) {
      notify({
        tone: 'error',
        title: 'خطا در دریافت فایل پشتیبان',
        description: error instanceof Error ? error.message : 'امکان دریافت نسخه پشتیبان وجود ندارد.',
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
      const verified = await parseAndVerifyBackupEnvelope(text);
      if (!verified.valid) {
        notify({ tone: 'error', title: 'فایل پشتیبان نامعتبر است', description: verified.error });
        setStatusBanner({ tone: 'error', message: verified.error });
        return;
      }
      if (verified.bundle.firmId !== activeFirm.firmId) {
        const msg = `این فایل متعلق به موسسه «${verified.bundle.firmName}» است و با موسسه فعلی مطابقت ندارد.`;
        notify({ tone: 'error', title: 'عدم تطابق موسسه', description: msg });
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
      notify({ tone: 'error', title: 'خطا در خواندن فایل', description: 'امکان خواندن فایل انتخاب‌شده وجود ندارد.' });
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreCandidate) return;
    startProgress('RESTORE', 'در حال آماده‌سازی بازیابی نسخه پشتیبان...');
    try {
      const rawJson =
        restoreCandidate.source === 'VAULT' && restoreCandidate.backupId
          ? await loadBackupJsonFromVault(activeFirm, user.uid, restoreCandidate.backupId)
          : restoreCandidate.rawJson ?? '';

      const res = await restoreFirmBackup({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        rawJson,
        createPreRestoreBackup,
        onProgress: (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
      });
      setRestoreCandidate(null);
      await refreshTestSummary();
      const msg = `${toPersianDigits(res.restoredCount)} سند از نسخه پشتیبان «${res.bundle.label}» با موفقیت بازیابی شد.`;
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: 'بازیابی نسخه پشتیبان تکمیل شد', description: msg });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'بازیابی نسخه پشتیبان ناموفق بود.';
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: 'خطا در بازیابی', description: msg });
    } finally {
      finishProgress();
    }
  };

  const handleConfirmDeleteBackup = async () => {
    if (!deleteBackupTarget) return;
    startProgress('DEL_BACKUP', 'حذف نسخه پشتیبان...');
    try {
      await deleteFirmBackup(
        activeFirm,
        user.uid,
        deleteBackupTarget.backupId,
        deleteBackupTarget.label,
      );
      setDeleteBackupTarget(null);
      notify({ tone: 'success', title: 'نسخه پشتیبان حذف شد' });
    } catch (error) {
      notify({
        tone: 'error',
        title: 'خطا در حذف نسخه پشتیبان',
        description: error instanceof Error ? error.message : 'عملیات حذف انجام نشد.',
      });
    } finally {
      finishProgress();
    }
  };

  // --- Handlers: Trash ---
  const handleRestoreTrashItem = async (entry: TrashEntryItem) => {
    startProgress('RESTORE_TRASH', `بازیابی ${entry.title}...`);
    try {
      await restoreFromTrash(activeFirm, user.uid, entry);
      await refreshTestSummary();
      notify({
        tone: 'success',
        title: 'رکورد با موفقیت بازیابی شد',
        description: `${TRASH_RESOURCE_LABELS_FA[entry.resourceType]} به بخش مربوطه بازگردانده شد.`,
      });
    } catch (error) {
      notify({
        tone: 'error',
        title: 'خطا در بازیابی رکورد',
        description: error instanceof Error ? error.message : 'امکان بازیابی وجود ندارد.',
      });
    } finally {
      finishProgress();
    }
  };

  const handleConfirmPermanentTrashDelete = async () => {
    if (!permanentDeleteTarget) return;
    startProgress('PURGE_TRASH', 'حذف قطعی از پایگاه داده...');
    try {
      await permanentlyDeleteTrash(activeFirm, user.uid, permanentDeleteTarget);
      setPermanentDeleteTarget(null);
      await refreshTestSummary();
      notify({ tone: 'success', title: 'رکورد به‌صورت قطعی حذف شد' });
    } catch (error) {
      notify({
        tone: 'error',
        title: 'خطا در حذف قطعی',
        description: error instanceof Error ? error.message : 'عملیات انجام نشد.',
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
        label: `پشتیبان پیش از بازنشانی (${activeFirm.name})`,
        backupKind: 'PRE_RESET',
        destination: 'LOCAL_AND_CLOUD',
        includeTestData: false,
      });
      notify({
        tone: 'success',
        title: 'نسخه پشتیبان پیش از بازنشانی آماده شد',
        description: `${toPersianDigits(res.totalRecords)} رکورد ذخیره گردید.`,
      });
    } catch (error) {
      notify({
        tone: 'error',
        title: 'خطا در تهیه نسخه پشتیبان',
        description: error instanceof Error ? error.message : 'پشتیبان‌گیری انجام نشد.',
      });
    } finally {
      setPreResetBackupLoading(false);
    }
  };

  const handleConfirmFactoryReset = async () => {
    startProgress('FACTORY_RESET', 'اجرای بازنشانی کامل نرم‌افزار...');
    try {
      const res = await executeFactoryReset({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        confirmationText: FACTORY_RESET_KEYWORD,
        createPreResetBackup: false,
        onProgress: (pct, text) => {
          setProgressPct(pct);
          setProgressText(text);
        },
      });
      setFactoryResetOpen(false);
      await refreshTestSummary();
      const msg = `بازنشانی کامل با موفقیت انجام شد (${toPersianDigits(res.deletedCount)} رکورد عملیاتی حذف و تنظیمات پایه بازگردانی شدند).`;
      setStatusBanner({ tone: 'success', message: msg });
      notify({ tone: 'success', title: 'بازنشانی کامل نرم‌افزار انجام شد', description: msg });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'عملیات بازنشانی کامل با خطا مواجه شد.';
      setStatusBanner({ tone: 'error', message: msg });
      notify({ tone: 'error', title: 'خطا در بازنشانی کامل', description: msg });
    } finally {
      finishProgress();
    }
  };

  const backupColumns: ColumnDef<BackupMetadataItem>[] = [
    {
      key: 'label',
      header: 'عنوان نسخه پشتیبان',
      render: (b) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-xs text-[#0F172A] dark:text-[#F4EFE6]">
            {b.label}
          </span>
          <span className="font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8]">
            SHA-256: {b.checksumSha256.slice(0, 14)}...
          </span>
        </div>
      ),
    },
    {
      key: 'kind',
      header: 'نوع',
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
              ? 'پیش از بازنشانی'
              : b.backupKind === 'PRE_RESTORE'
                ? 'پیش از بازیابی'
                : 'نسخه کامل دستی'
          }
        />
      ),
    },
    {
      key: 'date',
      header: 'تاریخ و ساعت ثبت',
      render: (b) => (
        <span className="text-xs tabular-nums">
          {b.createdAt ? formatJalaliDateTime(b.createdAt.toDate()) : b.createdAtJalali}
        </span>
      ),
    },
    {
      key: 'stats',
      header: 'حجم و رکوردها',
      render: (b) => (
        <span className="text-xs text-[#334155] dark:text-[#CBD5E1]">
          {toPersianDigits(b.totalRecords)} رکورد • {formatBytesFa(b.totalBytes)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'عملیات',
      render: (b) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(busyAction)}
            icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void handleDownloadVaultBackup(b)}
          >
            دریافت فایل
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
                بازیابی
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={Boolean(busyAction)}
                aria-label="حذف نسخه پشتیبان"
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
      header: 'عنوان رکورد',
      render: (t) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-xs text-[#0F172A] dark:text-[#F4EFE6]">
              {t.title}
            </span>
            <TestDataBadge id={t.originalId} isTestData={t.isTestData} />
          </div>
          {t.subtitle && (
            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">{t.subtitle}</span>
          )}
        </div>
      ),
    },
    {
      key: 'type',
      header: 'بخش',
      render: (t) => (
        <StatusBadge
          tone="neutral"
          showIcon={false}
          label={TRASH_RESOURCE_LABELS_FA[t.resourceType] ?? t.resourceType}
        />
      ),
    },
    {
      key: 'deletedBy',
      header: 'حذف‌کننده و زمان',
      render: (t) => (
        <div className="flex flex-col text-[11px] text-[#334155] dark:text-[#CBD5E1]">
          <span>{t.deletedByName}</span>
          <span className="tabular-nums text-[#64748B] dark:text-[#94A3B8]">
            {t.deletedAt ? formatJalaliDateTime(t.deletedAt.toDate()) : 'لحظاتی پیش'}
          </span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'بازیابی / حذف قطعی',
      render: (t) => (
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(busyAction)}
            icon={<ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void handleRestoreTrashItem(t)}
          >
            بازیابی
          </Button>
          {canManageData && (
            <Button
              size="sm"
              variant="ghost"
              disabled={Boolean(busyAction)}
              aria-label="حذف قطعی از سطل بازیافت"
              onClick={() => setPermanentDeleteTarget(t)}
            >
              <Trash2 className="h-4 w-4 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Live Operation Progress & Status Alert */}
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
                <span className="tabular-nums">{toPersianDigits(progressPct)}٪</span>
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
                بستن
              </button>
            </div>
          )}
        </div>
      )}

      {/* 1. Full Backup & Restore */}
      {canManageData && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <DatabaseBackup className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <div>
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  پشتیبان‌گیری کامل و بازیابی
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  پشتیبان‌گیری یکپارچه با امضای SHA-256 از پرونده‌ها، اسناد، تنظیمات، مالی و پایگاه دانش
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
                بازیابی از فایل (JSON)
              </Button>
            </div>
          </div>

          <form onSubmit={(e) => void handleCreateBackup(e)} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="min-w-0">
              <Input
                label="عنوان نسخه پشتیبان"
                placeholder={`مثلاً: پشتیبان پایان ماه ${activeFirm.name}`}
                value={backupLabel}
                onChange={(e) => setBackupLabel(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Select
                label="محل ذخیره نسخه پشتیبان"
                value={backupDest}
                onChange={(e) => setBackupDest(e.target.value as BackupSaveDestination)}
                options={[
                  {
                    value: 'LOCAL_AND_CLOUD',
                    label: 'خزانه ابری + ذخیره فایل در سیستم',
                  },
                  {
                    value: 'LOCAL_FILE_ONLY',
                    label: 'فقط ذخیره فایل در سیستم (JSON)',
                  },
                  {
                    value: 'CLOUD_VAULT',
                    label: 'فقط خزانه ابری پایگاه داده',
                  },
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
                <span>شامل داده‌های آزمایشی</span>
              </label>
              <Button
                type="submit"
                loading={busyAction === 'BACKUP'}
                disabled={Boolean(busyAction) && busyAction !== 'BACKUP'}
                icon={<HardDriveDownload className="h-4 w-4" aria-hidden="true" />}
              >
                تهیه نسخه پشتیبان
              </Button>
            </div>
          </form>

          <DataTable
            columns={backupColumns}
            rows={backups}
            rowKey={(b) => b.backupId}
            loading={hooksLoading}
            emptyTitle="نسخه پشتیبانی ثبت نشده است"
            emptyDescription="با زدن دکمه «تهیه نسخه پشتیبان» یک کپی یکپارچه با امضای SHA-256 ذخیره می‌شود."
          />
        </section>
      )}

      {/* 2. Isolated Test Data Manager */}
      {canManageData && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <FlaskConical className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <div>
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  داده‌های آزمایشی ایزوله (میز کار و پورتال موکل)
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  تمامی رکوردهای آزمایشی با پیشوند <span className="font-mono">td_</span> کاملاً جدا از اطلاعات واقعی شما ثبت و پاک‌سازی می‌شوند.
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
                بروزرسانی آمار
              </Button>
              <Button
                size="sm"
                variant="secondary"
                loading={busyAction === 'SEED_TEST'}
                disabled={Boolean(busyAction) && busyAction !== 'SEED_TEST'}
                icon={<FlaskConical className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handleSeedTestData()}
              >
                ایجاد داده‌های آزمایشی در تمام بخش‌ها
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
                حذف کامل داده‌های آزمایشی
              </Button>
            </div>
          </div>

          {testSummary && (
            <div className="pt-4 border-t border-[#DFD9CB] dark:border-[#222E42]">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                  وضعیت فعلی داده‌های آزمایشی:
                </span>
                <StatusBadge
                  tone={testSummary.totalTestRecords > 0 ? 'info' : 'neutral'}
                  label={`${toPersianDigits(testSummary.totalTestRecords)} رکورد آزمایشی فعال`}
                />
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#334155] dark:text-[#CBD5E1]">
                {Object.entries(testSummary.byModule)
                  .filter(([, count]) => count > 0)
                  .map(([label, count]) => (
                    <span key={label} className="inline-flex items-center gap-1.5">
                      <span>{label}:</span>
                      <strong className="tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                        {toPersianDigits(count)}
                      </strong>
                    </span>
                  ))}
                {testSummary.totalTestRecords === 0 && (
                  <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    در حال حاضر هیچ داده آزمایشی در پایگاه داده وجود ندارد.
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 3. Recoverable Recycle Bin */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ArchiveRestore className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                سطل بازیافت و بازیابی موارد حذف‌شده
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                رکوردهای حذف‌شده پیش از حذف قطعی در اینجا نگهداری می‌شوند و با یک کلیک قابل بازگردانی هستند.
              </p>
            </div>
          </div>
          <StatusBadge
            tone={trashEntries.length > 0 ? 'warning' : 'neutral'}
            label={`${toPersianDigits(trashEntries.length)} مورد در سطل بازیافت`}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="md:col-span-2 min-w-0">
            <Input
              label="جستجو در موارد حذف‌شده"
              placeholder="جستجو بر اساس عنوان، شناسه یا نوع بخش..."
              value={trashSearch}
              onChange={(e) => setTrashSearch(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <Select
              label="فیلتر نوع داده"
              value={trashFilter}
              onChange={(e) => setTrashFilter(e.target.value as 'ALL' | 'REAL_ONLY' | 'TEST_ONLY')}
              options={[
                { value: 'ALL', label: 'همه موارد حذف‌شده' },
                { value: 'REAL_ONLY', label: 'فقط داده‌های واقعی' },
                { value: 'TEST_ONLY', label: 'فقط داده‌های آزمایشی' },
              ]}
            />
          </div>
        </div>

        <DataTable
          columns={trashColumns}
          rows={filteredTrash}
          rowKey={(t) => t.trashId}
          loading={hooksLoading}
          emptyTitle="سطل بازیافت خالی است"
          emptyDescription="مورد حذف‌شده‌ای برای نمایش یا بازیابی وجود ندارد."
        />
      </section>

      {/* 4. Factory Reset (Danger Zone) */}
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
                  بازنشانی کامل نرم‌افزار (Factory Reset)
                </h3>
                <p className="text-xs text-[#334155] dark:text-[#CBD5E1] mt-1 leading-6">
                  تمامی اطلاعات عملیاتی موسسه (پرونده‌ها، موکلین، وظایف، اسناد، صورت‌حساب‌ها، پیام‌ها، پایگاه دانش، پیش‌نویس‌های AI و داده‌های آزمایشی) پاک‌سازی و تنظیمات به وضعیت اولیه بازگردانده می‌شود. حساب‌های کاربری، عضویت‌های تیم، خزانه نسخه‌های پشتیبان و گزارش‌های ممیزی حفظ می‌شوند.
                </p>
              </div>
            </div>
            <Button
              variant="danger"
              disabled={Boolean(busyAction)}
              icon={<AlertTriangle className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setFactoryResetOpen(true)}
            >
              بازنشانی کامل نرم‌افزار
            </Button>
          </div>
        </section>
      )}

      {/* Dialog: Confirm Purge Test Data */}
      <ConfirmDialog
        open={confirmPurgeTestOpen}
        onClose={() => setConfirmPurgeTestOpen(false)}
        onConfirm={handlePurgeTestData}
        loading={busyAction === 'PURGE_TEST'}
        title="حذف کامل داده‌های آزمایشی"
        description="آیا از پاک‌سازی تمام رکوردهای آزمایشی (دارای شناسه td_) مطمئن هستید؟"
        warningNotes={[
          'فقط داده‌های آزمایشی در تمامی ماژول‌ها و سطل بازیافت حذف می‌شوند.',
          'تمامی پرونده‌ها، موکلین، اسناد و اطلاعات مالی واقعی شما بدون تغییر حفظ خواهند شد.',
        ]}
        confirmLabel="پاک‌سازی داده‌های آزمایشی"
      />

      {/* Dialog: Confirm Restore Backup */}
      <ConfirmDialog
        open={Boolean(restoreCandidate)}
        onClose={() => setRestoreCandidate(null)}
        onConfirm={handleConfirmRestore}
        loading={busyAction === 'RESTORE'}
        tone="warning"
        title="تأیید نهایی بازیابی نسخه پشتیبان"
        description={`آیا می‌خواهید وضعیت فعلی نرم‌افزار با اطلاعات نسخه پشتیبان «${restoreCandidate?.title ?? ''}» جایگزین شود؟`}
        warningNotes={[
          ...(restoreCandidate?.parsedSummary
            ? [
                `تعداد رکورد قابل بازیابی: ${toPersianDigits(restoreCandidate.parsedSummary.totalRecords)} — تاریخ نسخه: ${restoreCandidate.parsedSummary.createdAtJalali}`,
                `امضای یکپارچگی SHA-256 تأیید شده است (${restoreCandidate.parsedSummary.checksumSha256?.slice(0, 12) ?? ''}).`,
              ]
            : ['امضای یکپارچگی SHA-256 پیش از بازنویسی به‌طور خودکار بررسی می‌شود.']),
          createPreRestoreBackup
            ? 'پیش از بازیابی، یک نسخه پشتیبان خودکار از داده‌های فعلی در خزانه ذخیره می‌شود تا از بازنویسی ناخواسته جلوگیری شود.'
            : 'توصیه می‌شود گزینه تهیه پشتیبان خودکار پیش از بازیابی فعال بماند.',
        ]}
        confirmLabel="تأیید و اجرای بازیابی"
        secondaryAction={{
          label: createPreRestoreBackup
            ? '✓ پشتیبان‌گیری خودکار قبل از بازیابی فعال است'
            : 'فعال‌سازی پشتیبان‌گیری خودکار قبل از بازیابی',
          onClick: () => setCreatePreRestoreBackup((prev) => !prev),
        }}
      />

      {/* Dialog: Confirm Delete Backup */}
      <ConfirmDialog
        open={Boolean(deleteBackupTarget)}
        onClose={() => setDeleteBackupTarget(null)}
        onConfirm={handleConfirmDeleteBackup}
        loading={busyAction === 'DEL_BACKUP'}
        title="حذف نسخه پشتیبان از خزانه"
        description={`آیا از حذف نسخه پشتیبان «${deleteBackupTarget?.label ?? ''}» مطمئن هستید؟ این عمل غیرقابل بازگشت است.`}
        confirmLabel="حذف نسخه پشتیبان"
      />

      {/* Dialog: Confirm Permanent Trash Delete */}
      <ConfirmDialog
        open={Boolean(permanentDeleteTarget)}
        onClose={() => setPermanentDeleteTarget(null)}
        onConfirm={handleConfirmPermanentTrashDelete}
        loading={busyAction === 'PURGE_TRASH'}
        title="حذف قطعی از سطل بازیافت"
        description={`رکورد «${permanentDeleteTarget?.title ?? ''}» برای همیشه از پایگاه داده حذف خواهد شد و دیگر قابل بازیابی نخواهد بود.`}
        confirmLabel="حذف قطعی"
      />

      {/* Dialog: Factory Reset with Mandatory 'RESET' Confirmation + Pre-Reset Backup */}
      <ConfirmDialog
        open={factoryResetOpen}
        onClose={() => setFactoryResetOpen(false)}
        onConfirm={handleConfirmFactoryReset}
        loading={busyAction === 'FACTORY_RESET'}
        tone="danger"
        title="هشدار جدی: بازنشانی کامل نرم‌افزار"
        description="این عملیات غیرقابل بازگشت است و تمام پرونده‌ها، موکلین، اسناد، فاکتورها، وظایف، پیام‌ها و پایگاه دانش را پاک کرده و تنظیمات را به وضعیت اولیه بازمی‌گرداند."
        warningNotes={[
          'فایل‌های اصلی برنامه، کدها، عضویت تیم و گزارش‌های ممیزی امنیتی آسیب نمی‌بینند.',
          'توصیه اکید می‌شود پیش از بازنشانی، دکمه تهیه نسخه پشتیبان کامل زیر را کلیک کنید.',
        ]}
        confirmKeyword={FACTORY_RESET_KEYWORD}
        confirmKeywordLabel={`برای تأیید قطعی بازنشانی کامل، عبارت ${FACTORY_RESET_KEYWORD} را با حروف بزرگ انگلیسی وارد کنید`}
        confirmLabel="اجرای بازنشانی کامل نرم‌افزار"
        secondaryAction={{
          label: 'تهیه نسخه پشتیبان پیش از بازنشانی',
          loading: preResetBackupLoading,
          onClick: handlePreResetBackup,
        }}
      />

      {/* Security Note Footer */}
      <div className="flex items-center gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8] px-1">
        <ShieldCheck className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7] shrink-0" aria-hidden="true" />
        <span>
          تمام عملیات حذف، بازیابی، پشتیبان‌گیری و بازنشانی کامل فقط با سطح دسترسی مجاز و ثبت خودکار در گزارش ممیزی تغییرناپذیر انجام می‌شوند.
        </span>
      </div>
    </div>
  );
}
