import React, { useEffect, useMemo, useState } from 'react';
import { Download, History, Settings } from 'lucide-react';
import { hasPermission } from '../../../shared/auth/roles.ts';
import type { CurrencyUnit } from '../../../shared/localization/currency.ts';
import { nonEmptyPersianTextSchema } from '../../../shared/validation/primitives.ts';
import { formatAuditSummaryForLocale } from '../../../shared/localization/formatPersistedText.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { FirmOnboardingView } from './FirmOnboardingView.tsx';
import { FirmDataLifecyclePanel } from '../admin/FirmDataLifecyclePanel.tsx';
import { PracticeSetupSection } from '../crm/PracticeSetupSection.tsx';
import { useFirmFinance } from '../finance/useFirmFinance.ts';
import { downloadCsvFile, recordReportExportAudit } from '../reports/reportService.ts';
import { updateFirmSettings, type AuditLogDoc } from './identityService.ts';

export function FirmSettingsSection() {
  const { user, activeFirm, activeMembership, firmAuditLogs } = useAuth();
  const { invoices, expenses, payments } = useFirmFinance('staff');
  const { notify } = useToast();
  const { locale, t, formatDateTime, formatDigits, getCurrencyLabel } = useI18n();

  const [name, setName] = useState('');
  const [firmType, setFirmType] = useState<'LAW_FIRM' | 'SOLO_PRACTICE' | 'LEGAL_INSTITUTE'>('LAW_FIRM');
  const [currencyUnit, setCurrencyUnit] = useState<CurrencyUnit>('IRT');
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [showNewFirmForm, setShowNewFirmForm] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditOutcomeFilter, setAuditOutcomeFilter] = useState<'ALL' | 'SUCCESS' | 'DENIED' | 'FAILURE'>('ALL');
  const [exportingAudit, setExportingAudit] = useState(false);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return firmAuditLogs.filter((log) => {
      if (auditOutcomeFilter !== 'ALL' && log.outcome !== auditOutcomeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.resourceType.toLowerCase().includes(q) ||
        log.actorUid.toLowerCase().includes(q)
      );
    });
  }, [firmAuditLogs, auditSearch, auditOutcomeFilter]);

  useEffect(() => {
    if (activeFirm) {
      setName(activeFirm.name);
      setFirmType(activeFirm.firmType);
      setCurrencyUnit(activeFirm.currencyUnit);
    }
  }, [activeFirm]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const canManageFirm = hasPermission(activeMembership.roles, 'firm.settings.manage');
  const hasFinancialActivity =
    invoices.length > 0 || expenses.length > 0 || payments.length > 0;

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = nonEmptyPersianTextSchema(2, 160).safeParse(name);
    if (!parsed.success) {
      setNameError(
        parsed.error.issues[0]?.message
          ? localizeValidationMessage(parsed.error.issues[0].message, locale)
          : t('settings.invalidFirmName'),
      );
      return;
    }
    setNameError(undefined);
    setSaving(true);
    try {
      await updateFirmSettings(activeFirm, user.uid, {
        name: parsed.data,
        firmType,
        currencyUnit: hasFinancialActivity ? activeFirm.currencyUnit : currencyUnit,
      });
      notify({
        tone: 'success',
        title: t('settings.savedTitle'),
      });
    } catch {
      notify({
        tone: 'error',
        title: t('settings.saveErrorTitle'),
        description: t('settings.saveErrorDesc'),
      });
    } finally {
      setSaving(false);
    }
  };

  const auditColumns: ColumnDef<AuditLogDoc>[] = [
    {
      key: 'time',
      header: t('settings.auditColTime'),
      render: (log) =>
        log.createdAt ? (
          <span className="text-xs tabular-nums">{formatDateTime(log.createdAt.toDate())}</span>
        ) : (
          t('settings.recording')
        ),
    },
    {
      key: 'action',
      header: t('settings.auditColAction'),
      render: (log) => <span className="font-mono text-xs">{log.action}</span>,
    },
    {
      key: 'summary',
      header: t('settings.auditColSummary'),
      render: (log) => <span className="text-xs">{formatAuditSummaryForLocale(log, locale)}</span>,
    },
    {
      key: 'outcome',
      header: t('settings.auditColOutcome'),
      render: (log) => (
        <StatusBadge
          tone={log.outcome === 'SUCCESS' ? 'success' : 'danger'}
          label={log.outcome === 'SUCCESS' ? t('settings.outcomeSuccess') : t('settings.outcomeFailed')}
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Settings className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('settings.baseTitle')}
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                {t('settings.uniqueSlugLabel')} <span className="font-mono">{activeFirm.slug}</span>
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowNewFirmForm((prev) => !prev)}
          >
            {showNewFirmForm ? t('settings.closeNewFirm') : t('settings.openNewFirm')}
          </Button>
        </div>

        <form onSubmit={(e) => void handleSaveSettings(e)} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="min-w-0">
            <Input
              label={t('settings.firmNameLabel')}
              disabled={!canManageFirm}
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={nameError}
            />
          </div>
          <div className="min-w-0">
            <Select
              label={t('settings.structureLabel')}
              disabled={!canManageFirm}
              value={firmType}
              onChange={(e) =>
                setFirmType(e.target.value as 'LAW_FIRM' | 'SOLO_PRACTICE' | 'LEGAL_INSTITUTE')
              }
              options={[
                { value: 'LAW_FIRM', label: t('settings.structureLawFirm') },
                { value: 'SOLO_PRACTICE', label: t('settings.structureSolo') },
                { value: 'LEGAL_INSTITUTE', label: t('settings.structureInstitute') },
              ]}
            />
          </div>
          <div className="min-w-0">
            <Select
              label={t('settings.currencyLabel')}
              disabled={!canManageFirm || hasFinancialActivity}
              value={currencyUnit}
              onChange={(e) => setCurrencyUnit(e.target.value as CurrencyUnit)}
              hint={hasFinancialActivity ? t('settings.currencyLockedHint') : undefined}
              options={[
                { value: 'IRT', label: `${getCurrencyLabel('IRT')} (IRT)` },
                { value: 'IRR', label: `${getCurrencyLabel('IRR')} (IRR)` },
              ]}
            />
          </div>
          {canManageFirm && (
            <div className="md:col-span-3 flex justify-end">
              <Button type="submit" loading={saving}>
                {t('settings.saveBtn')}
              </Button>
            </div>
          )}
        </form>
      </section>

      {showNewFirmForm && (
        <FirmOnboardingView onCompleted={() => setShowNewFirmForm(false)} />
      )}

      <PracticeSetupSection />

      <FirmDataLifecyclePanel />

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('settings.auditSectionTitle')}
            </h3>
          </div>
          {canManageFirm && (
            <Button
              size="sm"
              variant="outline"
              loading={exportingAudit}
              icon={<Download className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                setExportingAudit(true);
                const rows = filteredAuditLogs.map((log) => [
                  log.createdAt ? formatDateTime(log.createdAt.toDate()) : '—',
                  log.actorUid,
                  log.action,
                  log.resourceType,
                  log.outcome,
                  log.summary,
                ]);
                downloadCsvFile(
                  `sina_${activeFirm.slug}_audit`,
                  [
                    t('settings.auditColTime'),
                    t('settings.auditColActor'),
                    t('settings.auditColAction'),
                    t('settings.auditColResourceType'),
                    t('settings.auditColOutcome'),
                    t('settings.auditColSummary'),
                  ],
                  rows,
                );
                void recordReportExportAudit(activeFirm, user.uid, 'settings_audit', rows.length)
                  .then(() =>
                    notify({
                      tone: 'success',
                      title: t('settings.auditExportedTitle'),
                      description: t('settings.auditExportedDesc', {
                        count: formatDigits(rows.length),
                      }),
                    }),
                  )
                  .finally(() => setExportingAudit(false));
              }}
            >
              {t('settings.auditExportBtn')}
            </Button>
          )}
        </div>
        <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="md:col-span-2 min-w-0">
            <Input
              label={t('settings.auditSearchLabel')}
              placeholder={t('settings.auditSearchPlaceholder')}
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <Select
              label={t('settings.auditOutcomeFilter')}
              value={auditOutcomeFilter}
              onChange={(e) =>
                setAuditOutcomeFilter(e.target.value as 'ALL' | 'SUCCESS' | 'DENIED' | 'FAILURE')
              }
              options={[
                { value: 'ALL', label: t('settings.auditOutcomeAll') },
                { value: 'SUCCESS', label: t('settings.auditOutcomeSuccess') },
                { value: 'DENIED', label: t('settings.auditOutcomeDenied') },
                { value: 'FAILURE', label: t('settings.auditOutcomeFailure') },
              ]}
            />
          </div>
        </div>
        <DataTable
          columns={auditColumns}
          rows={filteredAuditLogs}
          rowKey={(l) => l.logId}
          emptyTitle={t('settings.auditEmptyTitle')}
          emptyDescription={t('settings.auditEmptyDesc')}
        />
      </section>
    </div>
  );
}
