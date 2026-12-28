import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Briefcase,
  Calendar,
  CreditCard,
  Download,
  History,
  Printer,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { hasPermission } from '../../../shared/auth/roles.ts';
import {
  buildAiGovernanceReport,
  buildFinanceAnalyticsReport,
  buildLawyerWorkloadReport,
  buildMatterAnalyticsReport,
  buildScheduleComplianceReport,
  getAllowedReportTabs,
  getReportTabLabel,
  getReportTimeframeLabel,
  REPORT_TIMEFRAMES,
  type LawyerWorkloadRow,
  type ReportTabId,
  type ReportTimeframe,
} from '../../../shared/reports/reportTypes.ts';
import { getTodayTehranGregorianYmd, isTaskOverdue } from '../../../shared/schedule/deadlineCalculator.ts';
import { getDeadlineSourceLabel } from '../../../shared/schedule/scheduleTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { formatAuditSummaryForLocale } from '../../../shared/localization/formatPersistedText.ts';
import { useFirmAi } from '../ai/useFirmAi.ts';
import { useFirmDrafts } from '../ai/useFirmDrafts.ts';
import { useFirmCrm } from '../crm/useFirmCrm.ts';
import { useFirmDocuments } from '../documents/useFirmDocuments.ts';
import { useFirmFinance } from '../finance/useFirmFinance.ts';
import type { AuditLogDoc } from '../identity/identityService.ts';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import { useFirmSchedule } from '../schedule/useFirmSchedule.ts';
import { downloadCsvFile, recordReportExportAudit } from './reportService.ts';

function MetricTile({
  label,
  value,
  sublabel,
}: {
  label: string;
  value: string;
  sublabel?: string;
}) {
  return (
    <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 min-w-0">
      <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
        {value}
      </p>
      {sublabel && (
        <p className="mt-1.5 text-xs text-[#414E61] dark:text-[#CBD5E1] tabular-nums">{sublabel}</p>
      )}
    </div>
  );
}

export function FirmReportsSection() {
  const { user, profile, activeFirm, activeMembership, firmMemberships, firmAuditLogs } = useAuth();
  const { notify } = useToast();
  const { locale, t, formatDigits, formatDate, formatDateTime, formatMoney } = useI18n();

  const { loadingMatters, matters } = useFirmMatters(null, 'staff');
  const { loading: loadingCrm, clients, inquiries, conflictChecks, consultations } = useFirmCrm();
  const { loading: loadingSchedule, tasks, deadlines, calendarEvents } = useFirmSchedule('staff');
  const { loading: loadingFinance, invoices, installments, expenses } = useFirmFinance('staff');
  const { loadingDocs, documents } = useFirmDocuments(null, 'staff');
  const { usageLogs } = useFirmAi(null);
  const { drafts } = useFirmDrafts(null);

  const roles = activeMembership?.roles ?? [];
  const allowedTabs = useMemo(() => getAllowedReportTabs(roles), [roles]);

  const [selectedTab, setSelectedTab] = useState<ReportTabId>('executive');
  const [timeframe, setTimeframe] = useState<ReportTimeframe>('ALL');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditOutcomeFilter, setAuditOutcomeFilter] = useState<'ALL' | 'SUCCESS' | 'DENIED' | 'FAILURE'>('ALL');
  const [exporting, setExporting] = useState(false);

  const activeTab: ReportTabId = allowedTabs.includes(selectedTab)
    ? selectedTab
    : (allowedTabs[0] ?? 'executive');

  const todayGregorian = useMemo(() => getTodayTehranGregorianYmd(), []);

  const canFirmReport = hasPermission(roles, 'reports.firm.read');
  const canTeamReport = hasPermission(roles, 'reports.team.read');
  const canFinanceReport = canFirmReport || hasPermission(roles, 'reports.finance.read');

  const matterReport = useMemo(
    () =>
      buildMatterAnalyticsReport(
        matters.map((m) => ({
          matterId: m.matterId,
          category: m.category,
          status: m.status,
          priority: m.priority,
          isTemporary: m.isTemporary,
          leadLawyerUid: m.leadLawyerUid,
          assignedLawyerUids: m.assignedLawyerUids,
          createdAtMs: m.createdAt?.toMillis() ?? null,
        })),
        timeframe,
        undefined,
        locale,
      ),
    [matters, timeframe, locale],
  );

  const workloadRows = useMemo(
    () =>
      buildLawyerWorkloadReport({
        memberships: firmMemberships.map((m) => ({
          uid: m.uid,
          memberDisplayName: m.memberDisplayName,
          roles: m.roles,
          status: m.status,
        })),
        matters: matters.map((m) => ({
          matterId: m.matterId,
          category: m.category,
          status: m.status,
          priority: m.priority,
          isTemporary: m.isTemporary,
          leadLawyerUid: m.leadLawyerUid,
          assignedLawyerUids: m.assignedLawyerUids,
          createdAtMs: m.createdAt?.toMillis() ?? null,
        })),
        tasks: tasks.map((tk) => ({
          taskId: tk.taskId,
          assigneeUid: tk.assigneeUid,
          status: tk.status,
          dueDateGregorian: tk.dueDateGregorian,
          createdAtMs: tk.createdAt?.toMillis() ?? null,
        })),
        deadlines: deadlines.map((d) => ({
          deadlineId: d.deadlineId,
          responsibleUid: d.verifiedByUid ?? d.createdByUid,
          sourceType: d.sourceType,
          status: d.status,
          isVerified: d.isVerified,
          dueDateGregorian: d.dueDateGregorian,
          createdAtMs: d.createdAt?.toMillis() ?? null,
        })),
        calendarEvents: calendarEvents.map((e) => ({
          eventId: e.eventId,
          assignedLawyerUid: e.assignedLawyerUid,
          eventKind: e.eventKind,
          status: e.status,
          dateGregorian: e.dateGregorian,
        })),
        drafts: drafts.map((d) => ({
          draftId: d.draftId,
          createdByUid: d.createdByUid,
          status: d.status,
          createdAtMs: d.createdAt?.toMillis() ?? null,
        })),
        todayGregorian,
        includeAllTeam: canFirmReport || canTeamReport,
        currentUid: user?.uid ?? '',
        currentDisplayName: profile?.displayName ?? user?.email ?? t('reports.defaultActiveMember'),
        currentRoles: roles,
        locale,
      }),
    [
      firmMemberships,
      matters,
      tasks,
      deadlines,
      calendarEvents,
      drafts,
      todayGregorian,
      canFirmReport,
      canTeamReport,
      user,
      profile,
      roles,
      locale,
      t,
    ],
  );

  const scheduleReport = useMemo(
    () =>
      buildScheduleComplianceReport({
        tasks: tasks.map((tk) => ({
          taskId: tk.taskId,
          assigneeUid: tk.assigneeUid,
          status: tk.status,
          dueDateGregorian: tk.dueDateGregorian,
          createdAtMs: tk.createdAt?.toMillis() ?? null,
        })),
        deadlines: deadlines.map((d) => ({
          deadlineId: d.deadlineId,
          responsibleUid: d.verifiedByUid ?? d.createdByUid,
          sourceType: d.sourceType,
          status: d.status,
          isVerified: d.isVerified,
          dueDateGregorian: d.dueDateGregorian,
          createdAtMs: d.createdAt?.toMillis() ?? null,
        })),
        calendarEvents: calendarEvents.map((e) => ({
          eventId: e.eventId,
          assignedLawyerUid: e.assignedLawyerUid,
          eventKind: e.eventKind,
          status: e.status,
          dateGregorian: e.dateGregorian,
        })),
        todayGregorian,
      }),
    [tasks, deadlines, calendarEvents, todayGregorian],
  );

  const financeReport = useMemo(
    () =>
      buildFinanceAnalyticsReport({
        currencyUnit: activeFirm?.currencyUnit ?? 'IRT',
        invoices: invoices.map((inv) => ({
          invoiceId: inv.invoiceId,
          invoiceType: inv.invoiceType,
          status: inv.status,
          totalAmount: inv.totalAmount,
          paidAmount: inv.paidAmount,
          refundedAmount: inv.refundedAmount,
          createdAtMs: inv.createdAt?.toMillis() ?? null,
        })),
        expenses: expenses.map((exp) => ({
          expenseId: exp.expenseId,
          category: exp.category,
          status: exp.status,
          amount: exp.amount,
          createdAtMs: exp.createdAt?.toMillis() ?? null,
        })),
        installments: installments.map((inst) => ({ status: inst.status })),
        timeframe,
        locale,
      }),
    [activeFirm?.currencyUnit, invoices, expenses, installments, timeframe, locale],
  );

  const aiReport = useMemo(
    () =>
      buildAiGovernanceReport({
        usageLogs: usageLogs.map((l) => ({
          logId: l.logId,
          consentAcknowledged: l.consentAcknowledged,
          contextItemCount: l.contextItemCount,
          createdAtMs: l.createdAt?.toMillis() ?? null,
        })),
        drafts: drafts.map((d) => ({
          draftId: d.draftId,
          createdByUid: d.createdByUid,
          status: d.status,
          createdAtMs: d.createdAt?.toMillis() ?? null,
        })),
        timeframe,
      }),
    [usageLogs, drafts, timeframe],
  );

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return firmAuditLogs.filter((log) => {
      if (auditOutcomeFilter !== 'ALL' && log.outcome !== auditOutcomeFilter) {
        return false;
      }
      if (!q) return true;
      const localizedSummary = formatAuditSummaryForLocale(log, locale).toLowerCase();
      return (
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        localizedSummary.includes(q) ||
        log.resourceType.toLowerCase().includes(q) ||
        log.actorUid.toLowerCase().includes(q)
      );
    });
  }, [firmAuditLogs, auditSearch, auditOutcomeFilter, locale]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  if (allowedTabs.length === 0) {
    return (
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
          title={t('reports.restrictedTitle')}
          description={t('reports.restrictedDesc')}
        />
      </div>
    );
  }

  const isLoadingAny =
    loadingMatters && loadingCrm && loadingSchedule && loadingFinance && loadingDocs;

  if (isLoadingAny) {
    return <LoadingState label={t('reports.loading')} />;
  }

  const formatRecordDate = (gregorian?: string, jalaliFallback?: string) => {
    if (gregorian) return formatDate(gregorian);
    return formatDigits(jalaliFallback ?? '—');
  };

  const handleExportCurrentTabCsv = async () => {
    setExporting(true);
    try {
      let headers: string[] = [];
      let rows: Array<Array<string | number>> = [];

      if (activeTab === 'matters' || activeTab === 'executive') {
        headers = [
          t('reports.csvColMatterStatus'),
          t('reports.csvColCount'),
          t('reports.csvColPercent'),
        ];
        rows = matterReport.byStatus.map((item) => [
          item.label,
          item.count,
          `${item.percent}%`,
        ]);
      } else if (activeTab === 'workload') {
        headers = [
          t('reports.csvColMemberName'),
          t('reports.csvColRole'),
          t('reports.csvColActiveMatters'),
          t('reports.csvColClosedMatters'),
          t('reports.csvColOpenTasks'),
          t('reports.csvColOverdueTasks'),
          t('reports.csvColOpenDeadlines'),
          t('reports.csvColUnverifiedDeadlines'),
          t('reports.csvColUpcomingHearings'),
          t('reports.csvColPendingAiDrafts'),
        ];
        rows = workloadRows.map((row) => [
          row.displayName,
          row.roleSummary,
          row.activeMattersCount,
          row.closedMattersCount,
          row.openTasksCount,
          row.overdueTasksCount,
          row.openDeadlinesCount,
          row.unverifiedDeadlinesCount,
          row.upcomingHearingsCount,
          row.pendingAiDraftsCount,
        ]);
      } else if (activeTab === 'schedule') {
        headers = [
          t('reports.csvColDeadlineTitle'),
          t('reports.csvColMatter'),
          t('reports.csvColDeadlineSource'),
          t('reports.csvColDueDate'),
          t('reports.csvColVerification'),
        ];
        rows = deadlines.map((d) => [
          d.title,
          d.matterInternalRef,
          getDeadlineSourceLabel(d.sourceType, locale),
          formatRecordDate(d.dueDateGregorian, d.dueDateJalali),
          d.isVerified ? t('reports.verifiedShort') : t('reports.pendingCounselVerify'),
        ]);
      } else if (activeTab === 'finance') {
        headers = [
          t('reports.csvColInvoiceType'),
          t('reports.csvColCount'),
          t('reports.csvColTotalAmount', { currency: financeReport.currencyUnit }),
        ];
        rows = financeReport.byInvoiceType.map((item) => [
          item.label,
          item.count,
          item.totalAmount,
        ]);
      } else if (activeTab === 'ai') {
        headers = [t('reports.csvColAiMetric'), t('reports.csvColValue')];
        rows = [
          [t('reports.aiMetricTotalInvocations'), aiReport.totalInvocations],
          [t('reports.aiMetricConsentVerified'), aiReport.consentVerifiedInvocations],
          [t('reports.aiMetricGrounded'), aiReport.groundedContextInvocations],
          [t('reports.aiMetricTotalDrafts'), aiReport.totalDrafts],
          [t('reports.aiMetricPendingDrafts'), aiReport.pendingReviewDrafts],
          [t('reports.aiMetricApprovedDrafts'), aiReport.approvedDrafts],
          [t('reports.aiMetricFinalizedDrafts'), aiReport.finalizedDrafts],
        ];
      } else if (activeTab === 'audit') {
        headers = [
          t('reports.csvColAuditTime'),
          t('reports.csvColActorUid'),
          t('reports.csvColAction'),
          t('reports.csvColResourceType'),
          t('reports.csvColOutcome'),
          t('reports.csvColSummary'),
        ];
        rows = filteredAuditLogs.map((log) => [
          log.createdAt ? formatDateTime(log.createdAt.toDate()) : '—',
          log.actorUid,
          log.action,
          log.resourceType,
          log.outcome === 'SUCCESS'
            ? t('reports.auditOutcomeSuccess')
            : log.outcome === 'DENIED'
              ? t('reports.auditOutcomeDenied')
              : t('reports.auditOutcomeFailure'),
          formatAuditSummaryForLocale(log, locale),
        ]);
      }

      downloadCsvFile(`sina_${activeFirm.slug}_${activeTab}`, headers, rows);
      await recordReportExportAudit(activeFirm, user.uid, activeTab, rows.length);
      notify({
        tone: 'success',
        title: t('reports.csvSuccessTitle'),
        description: t('reports.csvSuccessDesc', { count: rows.length }),
      });
    } catch {
      notify({
        tone: 'error',
        title: t('reports.csvErrorTitle'),
      });
    } finally {
      setExporting(false);
    }
  };

  const workloadColumns: ColumnDef<LawyerWorkloadRow>[] = [
    {
      key: 'name',
      header: t('reports.colLawyerName'),
      sortValue: (r) => r.displayName,
      render: (r) => (
        <div>
          <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{r.displayName}</p>
          <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">{r.roleSummary}</p>
        </div>
      ),
    },
    {
      key: 'activeMatters',
      header: t('reports.colActiveMatters'),
      align: 'end',
      numeric: true,
      sortValue: (r) => r.activeMattersCount,
      render: (r) => formatDigits(r.activeMattersCount),
    },
    {
      key: 'closedMatters',
      header: t('reports.colClosedMatters'),
      align: 'end',
      numeric: true,
      sortValue: (r) => r.closedMattersCount,
      render: (r) => formatDigits(r.closedMattersCount),
    },
    {
      key: 'tasks',
      header: t('reports.colOpenTasks'),
      align: 'end',
      numeric: true,
      sortValue: (r) => r.openTasksCount,
      render: (r) => (
        <span>
          {formatDigits(r.openTasksCount)}
          {r.overdueTasksCount > 0 && (
            <span className="text-[#991B1B] dark:text-[#FCA5A5]">
              {' '}
              ({formatDigits(r.overdueTasksCount)})
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'deadlines',
      header: t('reports.colOpenDeadlines'),
      align: 'end',
      numeric: true,
      sortValue: (r) => r.openDeadlinesCount,
      render: (r) => (
        <span>
          {formatDigits(r.openDeadlinesCount)} ({formatDigits(r.unverifiedDeadlinesCount)})
        </span>
      ),
    },
    {
      key: 'hearings',
      header: t('reports.colUpcomingHearings'),
      align: 'end',
      numeric: true,
      sortValue: (r) => r.upcomingHearingsCount,
      render: (r) => formatDigits(r.upcomingHearingsCount),
    },
    {
      key: 'drafts',
      header: t('reports.colPendingDrafts'),
      align: 'end',
      numeric: true,
      sortValue: (r) => r.pendingAiDraftsCount,
      render: (r) => formatDigits(r.pendingAiDraftsCount),
    },
  ];

  const auditColumns: ColumnDef<AuditLogDoc>[] = [
    {
      key: 'time',
      header: t('reports.auditColTime'),
      render: (log) =>
        log.createdAt ? (
          <span className="text-xs tabular-nums">{formatDateTime(log.createdAt.toDate())}</span>
        ) : (
          t('reports.auditRecording')
        ),
    },
    {
      key: 'action',
      header: t('reports.auditColAction'),
      sortValue: (log) => log.action,
      render: (log) => <span className="font-mono text-xs">{log.action}</span>,
    },
    {
      key: 'resource',
      header: t('reports.auditColResource'),
      render: (log) => <span className="font-mono text-xs">{log.resourceType}</span>,
    },
    {
      key: 'summary',
      header: t('reports.auditColSummary'),
      render: (log) => (
        <span className="text-xs">{formatAuditSummaryForLocale(log, locale)}</span>
      ),
    },
    {
      key: 'outcome',
      header: t('reports.auditColOutcome'),
      render: (log) => (
        <StatusBadge
          tone={log.outcome === 'SUCCESS' ? 'success' : 'danger'}
          label={
            log.outcome === 'SUCCESS'
              ? t('reports.auditOutcomeSuccess')
              : log.outcome === 'DENIED'
                ? t('reports.auditOutcomeDenied')
                : t('reports.auditOutcomeFailure')
          }
        />
      ),
    },
  ];

  const tabIcons: Record<ReportTabId, React.ReactNode> = {
    executive: <Activity className="h-4 w-4" aria-hidden="true" />,
    matters: <Briefcase className="h-4 w-4" aria-hidden="true" />,
    workload: <Users className="h-4 w-4" aria-hidden="true" />,
    schedule: <Calendar className="h-4 w-4" aria-hidden="true" />,
    finance: <CreditCard className="h-4 w-4" aria-hidden="true" />,
    ai: <Bot className="h-4 w-4" aria-hidden="true" />,
    audit: <History className="h-4 w-4" aria-hidden="true" />,
  };

  const pctSuffix = locale === 'en' ? '%' : '٪';

  return (
    <div className="flex flex-col gap-6">
      {/* Header Toolbar */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 pb-0">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('reports.headerTitle', { firm: activeFirm.name })}
            </h2>
            <p className="mt-1 text-xs text-[#526071] dark:text-[#9AA8BA]">
              {t('reports.headerDesc')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 print:hidden">
            <select
              aria-label={t('reports.timeframeAria')}
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value as ReportTimeframe)}
              className="sina-select-chevron min-h-[36px] rounded-[5px] border border-[#DFD9CB] dark:border-[#26354C] bg-[#F7F4EC] dark:bg-[#0D1420] ps-3 pe-8 py-1.5 text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8C6623]/25 dark:focus-visible:ring-[#D1AA63]/25 focus:border-[#8C6623] dark:focus:border-[#D1AA63]"
            >
              {REPORT_TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {getReportTimeframeLabel(tf, locale)}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="outline"
              icon={<Printer className="h-4 w-4" aria-hidden="true" />}
              onClick={() => window.print()}
            >
              {t('reports.printBtn')}
            </Button>
            <Button
              size="sm"
              loading={exporting}
              icon={<Download className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void handleExportCurrentTabCsv()}
            >
              {t('reports.exportCsvBtn')}
            </Button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label={t('reports.tabsAria')}
          className="mt-5 flex items-center gap-6 overflow-x-auto border-t border-[#DFD9CB] dark:border-[#222E42] pt-4 print:hidden"
        >
          {allowedTabs.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => setSelectedTab(tab)}
              className={`inline-flex items-center gap-1.5 pb-3 border-b-2 -mb-px text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === tab
                  ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                  : 'border-transparent text-[#526071] dark:text-[#9AA8BA] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
              }`}
            >
              {tabIcons[tab]}
              <span>{getReportTabLabel(tab, locale)}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Executive Summary */}
      {activeTab === 'executive' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label={t('reports.kpiMattersTitle')}
              value={formatDigits(matterReport.totalMatters)}
              sublabel={t('reports.kpiMattersSub', {
                active: matterReport.activeMatters,
                closed: matterReport.closedOrArchivedMatters,
              })}
            />
            <MetricTile
              label={t('reports.kpiClientsTitle')}
              value={formatDigits(clients.length)}
              sublabel={t('reports.kpiClientsSub', { docs: documents.length })}
            />
            <MetricTile
              label={t('reports.kpiComplianceTitle')}
              value={`${formatDigits(scheduleReport.taskCompletionRatePercent)}${pctSuffix}`}
              sublabel={t('reports.kpiComplianceSub', {
                overdue: scheduleReport.overdueTasks,
                unverified: scheduleReport.unverifiedCalculatedDeadlines,
              })}
            />
            {canFinanceReport ? (
              <MetricTile
                label={t('reports.kpiNetCashflowTitle')}
                value={formatMoney(financeReport.netCashflow, financeReport.currencyUnit)}
                sublabel={t('reports.kpiCollectionSub', {
                  rate: financeReport.collectionRatePercent,
                })}
              />
            ) : (
              <MetricTile
                label={t('reports.kpiAiDraftsTitle')}
                value={formatDigits(aiReport.totalDrafts)}
                sublabel={t('reports.kpiAiDraftsSub', { finalized: aiReport.finalizedDrafts })}
              />
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                {t('reports.matterStatusDistTitle')}
              </h3>
              {matterReport.byStatus.length === 0 ? (
                <EmptyState
                  title={t('reports.matterStatusEmptyTitle')}
                  description={t('reports.matterStatusEmptyDesc')}
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {matterReport.byStatus.map((item) => (
                    <div key={item.key} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                          {item.label}
                        </span>
                        <span className="font-mono tabular-nums text-[#414E61] dark:text-[#CBD5E1]">
                          {formatDigits(item.count)} ({formatDigits(item.percent)}
                          {pctSuffix})
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#EFEAE0] dark:bg-[#1A2333] overflow-hidden">
                        <div
                          className="h-full bg-[#0F172A] dark:bg-[#D1AA63]"
                          style={{ width: `${Math.max(4, item.percent)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                {t('reports.intakeFunnelTitle')}
              </h3>
              <div className="grid grid-cols-2 divide-x rtl:divide-x-reverse divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-sm">
                <div className="p-3.5">
                  <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                    {t('reports.funnelTotalInquiries')}
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                    {formatDigits(inquiries.length)}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                    {t('reports.funnelPendingConflicts')}
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#991B1B] dark:text-[#FCA5A5]">
                    {formatDigits(
                      conflictChecks.filter((c) => c.reviewStatus === 'PENDING_HUMAN_REVIEW').length,
                    )}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                    {t('reports.funnelConfirmedConflicts')}
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                    {formatDigits(
                      conflictChecks.filter((c) => c.reviewStatus === 'CONFIRMED_CONFLICT').length,
                    )}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                    {t('reports.funnelScheduledConsultations')}
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                    {formatDigits(consultations.filter((c) => c.status === 'SCHEDULED').length)}
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Matters Analytics */}
      {activeTab === 'matters' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label={t('reports.mattersTotal')}
              value={formatDigits(matterReport.totalMatters)}
            />
            <MetricTile
              label={t('reports.mattersOfficial')}
              value={formatDigits(matterReport.officialMatters)}
              sublabel={t('reports.mattersTempSub', { count: matterReport.temporaryMatters })}
            />
            <MetricTile
              label={t('reports.mattersActive')}
              value={formatDigits(matterReport.activeMatters)}
            />
            <MetricTile
              label={t('reports.mattersCompletionRate')}
              value={`${formatDigits(matterReport.completionRatePercent)}${pctSuffix}`}
              sublabel={t('reports.mattersClosedSub', {
                count: matterReport.closedOrArchivedMatters,
              })}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                {t('reports.mattersByCategoryTitle')}
              </h3>
              <DataTable
                columns={[
                  { key: 'label', header: t('reports.colLegalCategory'), render: (r) => r.label },
                  {
                    key: 'count',
                    header: t('reports.csvColCount'),
                    align: 'end',
                    numeric: true,
                    sortValue: (r) => r.count,
                    render: (r) => formatDigits(r.count),
                  },
                  {
                    key: 'pct',
                    header: t('reports.colShare'),
                    align: 'end',
                    numeric: true,
                    render: (r) => `${formatDigits(r.percent)}${pctSuffix}`,
                  },
                ]}
                rows={matterReport.byCategory}
                rowKey={(r) => r.key}
                emptyTitle={t('reports.noDataFound')}
              />
            </section>

            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                {t('reports.mattersByPriorityTitle')}
              </h3>
              <DataTable
                columns={[
                  { key: 'label', header: t('reports.colPriorityLevel'), render: (r) => r.label },
                  {
                    key: 'count',
                    header: t('reports.csvColCount'),
                    align: 'end',
                    numeric: true,
                    sortValue: (r) => r.count,
                    render: (r) => formatDigits(r.count),
                  },
                  {
                    key: 'pct',
                    header: t('reports.colShare'),
                    align: 'end',
                    numeric: true,
                    render: (r) => `${formatDigits(r.percent)}${pctSuffix}`,
                  },
                ]}
                rows={matterReport.byPriority}
                rowKey={(r) => r.key}
                emptyTitle={t('reports.noDataFound')}
              />
            </section>
          </div>
        </div>
      )}

      {/* Lawyer Workload */}
      {activeTab === 'workload' && (
        <section className="flex flex-col gap-4">
          <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-4 text-xs text-[#414E61] dark:text-[#CBD5E1]">
            {t('reports.workloadAdvisoryBanner')}
          </div>
          <DataTable
            columns={workloadColumns}
            rows={workloadRows}
            rowKey={(r) => r.uid}
            emptyTitle={t('reports.workloadEmptyTitle')}
          />
        </section>
      )}

      {/* Schedule & Deadlines */}
      {activeTab === 'schedule' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label={t('reports.schedTotalTasks')}
              value={formatDigits(scheduleReport.totalTasks)}
              sublabel={t('reports.schedCompletedTasksSub', {
                done: scheduleReport.completedTasks,
                rate: scheduleReport.taskCompletionRatePercent,
              })}
            />
            <MetricTile
              label={t('reports.schedOpenTasks')}
              value={formatDigits(scheduleReport.openTasks)}
              sublabel={t('reports.schedOverdueSub', { count: scheduleReport.overdueTasks })}
            />
            <MetricTile
              label={t('reports.schedOpenDeadlines')}
              value={formatDigits(scheduleReport.openDeadlines)}
              sublabel={t('reports.schedUnverifiedSub', {
                count: scheduleReport.unverifiedCalculatedDeadlines,
              })}
            />
            <MetricTile
              label={t('reports.schedUpcomingEvents')}
              value={formatDigits(scheduleReport.upcomingEventsCount)}
              sublabel={t('reports.schedUpcomingHearingsSub', {
                count: scheduleReport.upcomingHearingsCount,
              })}
            />
          </div>

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('reports.schedDeadlinesListTitle')}
            </h3>
            <DataTable
              columns={[
                { key: 'title', header: t('reports.colDeadlineTitle'), render: (d) => d.title },
                {
                  key: 'matter',
                  header: t('reports.colMatterRef'),
                  render: (d) => <span className="font-mono text-xs">{d.matterInternalRef}</span>,
                },
                {
                  key: 'source',
                  header: t('reports.colSource'),
                  render: (d) => getDeadlineSourceLabel(d.sourceType, locale),
                },
                {
                  key: 'date',
                  header: t('reports.colDueDate'),
                  numeric: true,
                  sortValue: (d) => d.dueDateGregorian,
                  render: (d) => formatRecordDate(d.dueDateGregorian, d.dueDateJalali),
                },
                {
                  key: 'verified',
                  header: t('reports.colVerificationStatus'),
                  render: (d) => (
                    <StatusBadge
                      tone={d.isVerified ? 'success' : 'warning'}
                      label={
                        d.isVerified
                          ? t('reports.verifiedByCounsel')
                          : t('reports.pendingCounselVerify')
                      }
                    />
                  ),
                },
              ]}
              rows={deadlines.filter((d) => d.status === 'OPEN')}
              rowKey={(d) => d.deadlineId}
              emptyTitle={t('reports.emptyOpenDeadlines')}
            />
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('reports.schedOverdueTasksTitle')}
            </h3>
            <DataTable
              columns={[
                { key: 'title', header: t('reports.colTaskTitle'), render: (tk) => tk.title },
                { key: 'assignee', header: t('reports.colAssignee'), render: (tk) => tk.assigneeName },
                {
                  key: 'due',
                  header: t('reports.colDueDateShort'),
                  numeric: true,
                  render: (tk) => formatRecordDate(tk.dueDateGregorian, tk.dueDateJalali),
                },
              ]}
              rows={tasks.filter((tk) =>
                isTaskOverdue(tk.dueDateGregorian, tk.status, todayGregorian),
              )}
              rowKey={(tk) => tk.taskId}
              emptyTitle={t('reports.emptyOverdueTasks')}
            />
          </section>
        </div>
      )}

      {/* Finance Analytics */}
      {activeTab === 'finance' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label={t('reports.finTotalInvoiced')}
              value={formatMoney(financeReport.totalInvoiced, financeReport.currencyUnit)}
              sublabel={t('reports.finCollectionRateSub', {
                rate: financeReport.collectionRatePercent,
              })}
            />
            <MetricTile
              label={t('reports.finTotalCollected')}
              value={formatMoney(financeReport.totalCollected, financeReport.currencyUnit)}
              sublabel={t('reports.finRefundedSub', {
                amount: formatMoney(financeReport.totalRefunded, financeReport.currencyUnit),
              })}
            />
            <MetricTile
              label={t('reports.finTotalOutstanding')}
              value={formatMoney(financeReport.totalOutstanding, financeReport.currencyUnit)}
              sublabel={t('reports.finOverdueInstallmentsSub', {
                count: financeReport.overdueInstallmentsCount,
              })}
            />
            <MetricTile
              label={t('reports.finNetCashflow')}
              value={formatMoney(financeReport.netCashflow, financeReport.currencyUnit)}
              sublabel={t('reports.finExpensesSub', {
                amount: formatMoney(financeReport.totalExpenses, financeReport.currencyUnit),
              })}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                {t('reports.finRevenueByTypeTitle')}
              </h3>
              <DataTable
                columns={[
                  { key: 'label', header: t('reports.colInvoiceType'), render: (r) => r.label },
                  {
                    key: 'count',
                    header: t('reports.csvColCount'),
                    align: 'end',
                    numeric: true,
                    render: (r) => formatDigits(r.count),
                  },
                  {
                    key: 'amount',
                    header: t('reports.colTotalAmount'),
                    align: 'end',
                    numeric: true,
                    sortValue: (r) => r.totalAmount,
                    render: (r) => formatMoney(r.totalAmount, financeReport.currencyUnit),
                  },
                ]}
                rows={financeReport.byInvoiceType}
                rowKey={(r) => r.type}
                emptyTitle={t('reports.emptyIssuedInvoices')}
              />
            </section>

            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                {t('reports.finExpensesByCategoryTitle')}
              </h3>
              <DataTable
                columns={[
                  { key: 'label', header: t('reports.colExpenseCategory'), render: (r) => r.label },
                  {
                    key: 'count',
                    header: t('reports.csvColCount'),
                    align: 'end',
                    numeric: true,
                    render: (r) => formatDigits(r.count),
                  },
                  {
                    key: 'amount',
                    header: t('reports.colTotalExpense'),
                    align: 'end',
                    numeric: true,
                    sortValue: (r) => r.totalAmount,
                    render: (r) => formatMoney(r.totalAmount, financeReport.currencyUnit),
                  },
                ]}
                rows={financeReport.byExpenseCategory}
                rowKey={(r) => r.category}
                emptyTitle={t('reports.emptyExpenses')}
              />
            </section>
          </div>
        </div>
      )}

      {/* AI Governance & Draft Review Metrics */}
      {activeTab === 'ai' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label={t('reports.aiTileInvocations')}
              value={formatDigits(aiReport.totalInvocations)}
              sublabel={t('reports.aiTileInvocationsSub', {
                consented: aiReport.consentVerifiedInvocations,
                grounded: aiReport.groundedContextInvocations,
              })}
            />
            <MetricTile
              label={t('reports.aiTileDrafts')}
              value={formatDigits(aiReport.totalDrafts)}
              sublabel={t('reports.aiTilePendingSub', { count: aiReport.pendingReviewDrafts })}
            />
            <MetricTile
              label={t('reports.aiTileFinalized')}
              value={formatDigits(aiReport.finalizedDrafts)}
              sublabel={t('reports.aiTileApprovedSub', { count: aiReport.approvedDrafts })}
            />
            <MetricTile
              label={t('reports.aiTileNeedsRevision')}
              value={formatDigits(aiReport.needsRevisionOrRejectedDrafts)}
              sublabel={t('reports.aiTileNoAutoFilingSub')}
            />
          </div>
        </div>
      )}

      {/* Admin Security Audit Console */}
      {activeTab === 'audit' && (
        <section className="flex flex-col gap-4">
          <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="md:col-span-2 min-w-0">
              <Input
                label={t('reports.auditSearchLabel')}
                placeholder={t('reports.auditSearchPlaceholder')}
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
              />
            </div>
            <Select
              label={t('reports.auditOutcomeFilterLabel')}
              value={auditOutcomeFilter}
              onChange={(e) =>
                setAuditOutcomeFilter(e.target.value as 'ALL' | 'SUCCESS' | 'DENIED' | 'FAILURE')
              }
              options={[
                { value: 'ALL', label: t('reports.auditOutcomeAll') },
                { value: 'SUCCESS', label: t('reports.auditOutcomeSuccessFilter') },
                { value: 'DENIED', label: t('reports.auditOutcomeDeniedFilter') },
                { value: 'FAILURE', label: t('reports.auditOutcomeFailureFilter') },
              ]}
            />
          </div>
          <DataTable
            columns={auditColumns}
            rows={filteredAuditLogs}
            rowKey={(l) => l.logId}
            emptyTitle={t('reports.auditEmptyTitle')}
            emptyDescription={t('reports.auditEmptyDesc')}
          />
        </section>
      )}
    </div>
  );
}
