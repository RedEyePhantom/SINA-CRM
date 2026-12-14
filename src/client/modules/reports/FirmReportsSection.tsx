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
import { formatMoney } from '../../../shared/localization/currency.ts';
import { formatJalaliDateTime, toPersianDigits } from '../../../shared/localization/jalali.ts';
import {
  buildAiGovernanceReport,
  buildFinanceAnalyticsReport,
  buildLawyerWorkloadReport,
  buildMatterAnalyticsReport,
  buildScheduleComplianceReport,
  getAllowedReportTabs,
  REPORT_TAB_LABELS_FA,
  REPORT_TIMEFRAME_LABELS_FA,
  REPORT_TIMEFRAMES,
  type LawyerWorkloadRow,
  type ReportTabId,
  type ReportTimeframe,
} from '../../../shared/reports/reportTypes.ts';
import { getTodayTehranGregorianYmd, isTaskOverdue } from '../../../shared/schedule/deadlineCalculator.ts';
import { DEADLINE_SOURCE_LABELS_FA } from '../../../shared/schedule/scheduleTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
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
      <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
        {value}
      </p>
      {sublabel && (
        <p className="mt-1.5 text-xs text-[#475569] dark:text-[#CBD5E1] tabular-nums">{sublabel}</p>
      )}
    </div>
  );
}

export function FirmReportsSection() {
  const { user, profile, activeFirm, activeMembership, firmMemberships, firmAuditLogs } = useAuth();
  const { notify } = useToast();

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
      ),
    [matters, timeframe],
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
        tasks: tasks.map((t) => ({
          taskId: t.taskId,
          assigneeUid: t.assigneeUid,
          status: t.status,
          dueDateGregorian: t.dueDateGregorian,
          createdAtMs: t.createdAt?.toMillis() ?? null,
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
        currentDisplayName: profile?.displayName ?? user?.email ?? 'عضو فعال',
        currentRoles: roles,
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
    ],
  );

  const scheduleReport = useMemo(
    () =>
      buildScheduleComplianceReport({
        tasks: tasks.map((t) => ({
          taskId: t.taskId,
          assigneeUid: t.assigneeUid,
          status: t.status,
          dueDateGregorian: t.dueDateGregorian,
          createdAtMs: t.createdAt?.toMillis() ?? null,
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
      }),
    [activeFirm?.currencyUnit, invoices, expenses, installments, timeframe],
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
      return (
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.resourceType.toLowerCase().includes(q) ||
        log.actorUid.toLowerCase().includes(q)
      );
    });
  }, [firmAuditLogs, auditSearch, auditOutcomeFilter]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  if (allowedTabs.length === 0) {
    return (
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
          title="دسترسی گزارش‌های تحلیلی برای نقش فعلی تعریف نشده است"
          description="مطابق ماتریس مجوزهای موسسه، مشاهده گزارش‌های عملکردی و مالی صرفاً برای مالک، مدیر موسسه، وکلا، مسئول مالی و بخش زمان‌بندی مجاز است."
        />
      </div>
    );
  }

  const isLoadingAny =
    loadingMatters && loadingCrm && loadingSchedule && loadingFinance && loadingDocs;

  if (isLoadingAny) {
    return <LoadingState label="در حال تجمیع و محاسبه گزارش‌های موسسه..." />;
  }

  const handleExportCurrentTabCsv = async () => {
    setExporting(true);
    try {
      let headers: string[] = [];
      let rows: Array<Array<string | number>> = [];

      if (activeTab === 'matters' || activeTab === 'executive') {
        headers = ['وضعیت پرونده', 'تعداد', 'درصد از کل'];
        rows = matterReport.byStatus.map((item) => [
          item.label,
          item.count,
          `${item.percent}%`,
        ]);
      } else if (activeTab === 'workload') {
        headers = [
          'نام عضو',
          'نقش',
          'پرونده‌های فعال',
          'پرونده‌های مختومه',
          'وظایف باز',
          'وظایف سررسیدگذشته',
          'مهلت‌های باز',
          'مهلت‌های تاییدنشده',
          'جلسات پیش‌رو',
          'پیش‌نویس AI در انتظار تایید',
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
        headers = ['عنوان مهلت', 'پرونده', 'منبع محاسبه', 'تاریخ سررسید شمسی', 'وضعیت تایید وکیل'];
        rows = deadlines.map((d) => [
          d.title,
          d.matterInternalRef,
          DEADLINE_SOURCE_LABELS_FA[d.sourceType],
          d.dueDateJalali,
          d.isVerified ? 'تاییدشده' : 'در انتظار تایید وکیل',
        ]);
      } else if (activeTab === 'finance') {
        headers = ['نوع صورتحساب', 'تعداد', `جمع مبلغ (${financeReport.currencyUnit})`];
        rows = financeReport.byInvoiceType.map((item) => [
          item.label,
          item.count,
          item.totalAmount,
        ]);
      } else if (activeTab === 'ai') {
        headers = ['شاخص پایش هوش مصنوعی', 'مقدار'];
        rows = [
          ['کل فراخوانی‌های هوش مصنوعی', aiReport.totalInvocations],
          ['فراخوانی‌های دارای تایید رضایت', aiReport.consentVerifiedInvocations],
          ['فراخوانی‌های متکی بر اسناد و دانش موسسه', aiReport.groundedContextInvocations],
          ['کل پیش‌نویس‌های ثبت‌شده', aiReport.totalDrafts],
          ['در انتظار تایید وکیل', aiReport.pendingReviewDrafts],
          ['تاییدشده (آماده نهایی‌سازی)', aiReport.approvedDrafts],
          ['نهایی و قفل‌شده', aiReport.finalizedDrafts],
        ];
      } else if (activeTab === 'audit') {
        headers = ['زمان رخداد', 'شناسه کاربر', 'عملیات', 'نوع منبع', 'نتیجه', 'شرح'];
        rows = filteredAuditLogs.map((log) => [
          log.createdAt ? formatJalaliDateTime(log.createdAt.toDate()) : '—',
          log.actorUid,
          log.action,
          log.resourceType,
          log.outcome,
          log.summary,
        ]);
      }

      downloadCsvFile(`sina_${activeFirm.slug}_${activeTab}`, headers, rows);
      await recordReportExportAudit(activeFirm, user.uid, activeTab, rows.length);
      notify({
        tone: 'success',
        title: 'فایل گزارش CSV آماده و ذخیره شد',
        description: `خروجی ایمن (${toPersianDigits(rows.length)} ردیف) با ثبت رخداد ممیزی دانلود شد.`,
      });
    } catch {
      notify({
        tone: 'error',
        title: 'خطا در تهیه خروجی گزارش',
      });
    } finally {
      setExporting(false);
    }
  };

  const workloadColumns: ColumnDef<LawyerWorkloadRow>[] = [
    {
      key: 'name',
      header: 'نام وکیل / همکار',
      sortValue: (r) => r.displayName,
      render: (r) => (
        <div>
          <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{r.displayName}</p>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{r.roleSummary}</p>
        </div>
      ),
    },
    {
      key: 'activeMatters',
      header: 'پرونده فعال',
      align: 'end',
      numeric: true,
      sortValue: (r) => r.activeMattersCount,
      render: (r) => toPersianDigits(r.activeMattersCount),
    },
    {
      key: 'closedMatters',
      header: 'مختومه',
      align: 'end',
      numeric: true,
      sortValue: (r) => r.closedMattersCount,
      render: (r) => toPersianDigits(r.closedMattersCount),
    },
    {
      key: 'tasks',
      header: 'وظیفه باز (فوری)',
      align: 'end',
      numeric: true,
      sortValue: (r) => r.openTasksCount,
      render: (r) => (
        <span>
          {toPersianDigits(r.openTasksCount)}
          {r.overdueTasksCount > 0 && (
            <span className="text-[#991B1B] dark:text-[#FCA5A5]">
              {' '}
              ({toPersianDigits(r.overdueTasksCount)})
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'deadlines',
      header: 'مهلت باز (تاییدنشده)',
      align: 'end',
      numeric: true,
      sortValue: (r) => r.openDeadlinesCount,
      render: (r) => (
        <span>
          {toPersianDigits(r.openDeadlinesCount)} ({toPersianDigits(r.unverifiedDeadlinesCount)})
        </span>
      ),
    },
    {
      key: 'hearings',
      header: 'جلسات پیش‌رو',
      align: 'end',
      numeric: true,
      sortValue: (r) => r.upcomingHearingsCount,
      render: (r) => toPersianDigits(r.upcomingHearingsCount),
    },
    {
      key: 'drafts',
      header: 'پیش‌نویس در انتظار بررسی',
      align: 'end',
      numeric: true,
      sortValue: (r) => r.pendingAiDraftsCount,
      render: (r) => toPersianDigits(r.pendingAiDraftsCount),
    },
  ];

  const auditColumns: ColumnDef<AuditLogDoc>[] = [
    {
      key: 'time',
      header: 'زمان رخداد',
      render: (log) =>
        log.createdAt ? (
          <span className="text-xs tabular-nums">{formatJalaliDateTime(log.createdAt.toDate())}</span>
        ) : (
          'در حال ثبت'
        ),
    },
    {
      key: 'action',
      header: 'عملیات',
      sortValue: (log) => log.action,
      render: (log) => <span className="font-mono text-xs">{log.action}</span>,
    },
    {
      key: 'resource',
      header: 'نوع منبع',
      render: (log) => <span className="font-mono text-xs">{log.resourceType}</span>,
    },
    {
      key: 'summary',
      header: 'شرح رخداد',
      render: (log) => <span className="text-xs">{log.summary}</span>,
    },
    {
      key: 'outcome',
      header: 'نتیجه',
      render: (log) => (
        <StatusBadge
          tone={log.outcome === 'SUCCESS' ? 'success' : 'danger'}
          label={log.outcome === 'SUCCESS' ? 'موفق' : log.outcome === 'DENIED' ? 'مسدود' : 'ناموفق'}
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

  return (
    <div className="flex flex-col gap-6">
      {/* Header Toolbar */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 pb-0">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              گزارش‌های تحلیلی و ممیزی موسسه «{activeFirm.name}»
            </h2>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              شاخص‌های عملیاتی پرونده‌ها، ظرفیت وکلا، مهلت‌های قانونی، مالی و ممیزی امنیتی متناسب با سطح دسترسی شما
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 print:hidden">
            <select
              aria-label="بازه زمانی گزارش"
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value as ReportTimeframe)}
              className="min-h-[38px] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] px-3 py-1.5 text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] focus:outline-none focus:ring-2 focus:ring-[#8C6623]/35 dark:focus:ring-[#D1AA63]/35"
            >
              {REPORT_TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {REPORT_TIMEFRAME_LABELS_FA[tf]}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="outline"
              icon={<Printer className="h-4 w-4" aria-hidden="true" />}
              onClick={() => window.print()}
            >
              چاپ گزارش
            </Button>
            <Button
              size="sm"
              loading={exporting}
              icon={<Download className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void handleExportCurrentTabCsv()}
            >
              خروجی CSV
            </Button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="تب‌های گزارش‌های موسسه"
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
                  : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
              }`}
            >
              {tabIcons[tab]}
              <span>{REPORT_TAB_LABELS_FA[tab]}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Executive Summary */}
      {activeTab === 'executive' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="کل پرونده‌های در دسترس"
              value={toPersianDigits(matterReport.totalMatters)}
              sublabel={`${toPersianDigits(matterReport.activeMatters)} فعال · ${toPersianDigits(matterReport.closedOrArchivedMatters)} مختومه/بایگانی`}
            />
            <MetricTile
              label="موکلین و اسناد ثبت‌شده"
              value={toPersianDigits(clients.length)}
              sublabel={`${toPersianDigits(documents.length)} سند محرمانه در خزانه`}
            />
            <MetricTile
              label="انطباق وظایف و مهلت‌ها"
              value={`${toPersianDigits(scheduleReport.taskCompletionRatePercent)}٪`}
              sublabel={`${toPersianDigits(scheduleReport.overdueTasks)} وظیفه فوری · ${toPersianDigits(scheduleReport.unverifiedCalculatedDeadlines)} مهلت در انتظار تایید`}
            />
            {canFinanceReport ? (
              <MetricTile
                label="خالص جریان نقدی (وصولی منهای هزینه)"
                value={formatMoney(financeReport.netCashflow, financeReport.currencyUnit)}
                sublabel={`نرخ وصول صورتحساب‌ها: ${toPersianDigits(financeReport.collectionRatePercent)}٪`}
              />
            ) : (
              <MetricTile
                label="پیش‌نویس‌های هوشمند حقوقی"
                value={toPersianDigits(aiReport.totalDrafts)}
                sublabel={`${toPersianDigits(aiReport.finalizedDrafts)} نهایی‌شده پس از تایید وکیل`}
              />
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                توزیع وضعیت چرخه پرونده‌ها
              </h3>
              {matterReport.byStatus.length === 0 ? (
                <EmptyState
                  title="پرونده‌ای در این بازه ثبت نشده است"
                  description="با ثبت اولین پرونده در بخش پرونده‌ها، توزیع وضعیت‌ها اینجا ترسیم می‌شود."
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {matterReport.byStatus.map((item) => (
                    <div key={item.key} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                          {item.label}
                        </span>
                        <span className="font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                          {toPersianDigits(item.count)} ({toPersianDigits(item.percent)}٪)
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
                قیف پذیرش موکل و بررسی تعارض منافع
              </h3>
              <div className="grid grid-cols-2 divide-x divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-sm">
                <div className="p-3.5">
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">کل تقاضاهای پذیرش</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                    {toPersianDigits(inquiries.length)}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">تعارض در انتظار بررسی انسانی</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#991B1B] dark:text-[#FCA5A5]">
                    {toPersianDigits(
                      conflictChecks.filter((c) => c.reviewStatus === 'PENDING_HUMAN_REVIEW').length,
                    )}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">تعارض تاییدشده (مسدود)</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                    {toPersianDigits(
                      conflictChecks.filter((c) => c.reviewStatus === 'CONFIRMED_CONFLICT').length,
                    )}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">مشاوره‌های زمان‌بندی‌شده</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                    {toPersianDigits(consultations.filter((c) => c.status === 'SCHEDULED').length)}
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
            <MetricTile label="کل پرونده‌ها" value={toPersianDigits(matterReport.totalMatters)} />
            <MetricTile
              label="پرونده‌های رسمی دادگستری"
              value={toPersianDigits(matterReport.officialMatters)}
              sublabel={`${toPersianDigits(matterReport.temporaryMatters)} پرونده موقت`}
            />
            <MetricTile
              label="در جریان رسیدگی"
              value={toPersianDigits(matterReport.activeMatters)}
            />
            <MetricTile
              label="نرخ مختومه‌شدن"
              value={`${toPersianDigits(matterReport.completionRatePercent)}٪`}
              sublabel={`${toPersianDigits(matterReport.closedOrArchivedMatters)} مختومه یا بایگانی`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                فراوانی بر اساس موضوع حقوقی
              </h3>
              <DataTable
                columns={[
                  { key: 'label', header: 'دسته حقوقی', render: (r) => r.label },
                  {
                    key: 'count',
                    header: 'تعداد',
                    align: 'end',
                    numeric: true,
                    sortValue: (r) => r.count,
                    render: (r) => toPersianDigits(r.count),
                  },
                  {
                    key: 'pct',
                    header: 'سهم',
                    align: 'end',
                    numeric: true,
                    render: (r) => `${toPersianDigits(r.percent)}٪`,
                  },
                ]}
                rows={matterReport.byCategory}
                rowKey={(r) => r.key}
                emptyTitle="داده‌ای یافت نشد"
              />
            </section>

            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                فراوانی بر اساس اولویت پرونده
              </h3>
              <DataTable
                columns={[
                  { key: 'label', header: 'سطح اولویت', render: (r) => r.label },
                  {
                    key: 'count',
                    header: 'تعداد',
                    align: 'end',
                    numeric: true,
                    sortValue: (r) => r.count,
                    render: (r) => toPersianDigits(r.count),
                  },
                  {
                    key: 'pct',
                    header: 'سهم',
                    align: 'end',
                    numeric: true,
                    render: (r) => `${toPersianDigits(r.percent)}٪`,
                  },
                ]}
                rows={matterReport.byPriority}
                rowKey={(r) => r.key}
                emptyTitle="داده‌ای یافت نشد"
              />
            </section>
          </div>
        </div>
      )}

      {/* Lawyer Workload */}
      {activeTab === 'workload' && (
        <section className="flex flex-col gap-4">
          <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-4 text-xs text-[#475569] dark:text-[#CBD5E1]">
            این گزارش صرفاً شاخص‌های عینی حجم کار، وظایف، مهلت‌ها و جلسات دادگاه را نشان می‌دهد و هیچ‌گونه رتبه‌بندی عمومی یا امتیاز «نرخ موفقیت» محاسبه نمی‌کند.
          </div>
          <DataTable
            columns={workloadColumns}
            rows={workloadRows}
            rowKey={(r) => r.uid}
            emptyTitle="داده‌ای برای بار کاری تیم ثبت نشده است"
          />
        </section>
      )}

      {/* Schedule & Deadlines */}
      {activeTab === 'schedule' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="کل وظایف ثبت‌شده"
              value={toPersianDigits(scheduleReport.totalTasks)}
              sublabel={`${toPersianDigits(scheduleReport.completedTasks)} تکمیل‌شده (${toPersianDigits(scheduleReport.taskCompletionRatePercent)}٪)`}
            />
            <MetricTile
              label="وظایف باز / سررسیدگذشته"
              value={toPersianDigits(scheduleReport.openTasks)}
              sublabel={`${toPersianDigits(scheduleReport.overdueTasks)} وظیفه سررسیدگذشته`}
            />
            <MetricTile
              label="مهلت‌های قانونی باز"
              value={toPersianDigits(scheduleReport.openDeadlines)}
              sublabel={`${toPersianDigits(scheduleReport.unverifiedCalculatedDeadlines)} مورد محاسبه‌شده در انتظار تایید وکیل`}
            />
            <MetricTile
              label="رویدادهای پیش‌رو تقویم"
              value={toPersianDigits(scheduleReport.upcomingEventsCount)}
              sublabel={`${toPersianDigits(scheduleReport.upcomingHearingsCount)} جلسه دادگاه پیش‌رو`}
            />
          </div>

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              فهرست مهلت‌های قانونی باز و وضعیت تایید وکیل
            </h3>
            <DataTable
              columns={[
                { key: 'title', header: 'عنوان مهلت', render: (d) => d.title },
                {
                  key: 'matter',
                  header: 'کد پرونده',
                  render: (d) => <span className="font-mono text-xs">{d.matterInternalRef}</span>,
                },
                {
                  key: 'source',
                  header: 'منبع',
                  render: (d) => DEADLINE_SOURCE_LABELS_FA[d.sourceType],
                },
                {
                  key: 'date',
                  header: 'سررسید شمسی',
                  numeric: true,
                  sortValue: (d) => d.dueDateGregorian,
                  render: (d) => toPersianDigits(d.dueDateJalali),
                },
                {
                  key: 'verified',
                  header: 'وضعیت تایید',
                  render: (d) => (
                    <StatusBadge
                      tone={d.isVerified ? 'success' : 'warning'}
                      label={d.isVerified ? 'تاییدشده توسط وکیل' : 'در انتظار تایید وکیل'}
                    />
                  ),
                },
              ]}
              rows={deadlines.filter((d) => d.status === 'OPEN')}
              rowKey={(d) => d.deadlineId}
              emptyTitle="مهلت قانونی بازی وجود ندارد"
            />
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              وظایف سررسیدگذشته نیازمند اقدام فوری
            </h3>
            <DataTable
              columns={[
                { key: 'title', header: 'عنوان وظیفه', render: (t) => t.title },
                { key: 'assignee', header: 'مسئول', render: (t) => t.assigneeName },
                {
                  key: 'due',
                  header: 'تاریخ سررسید',
                  numeric: true,
                  render: (t) => toPersianDigits(t.dueDateJalali),
                },
              ]}
              rows={tasks.filter((t) =>
                isTaskOverdue(t.dueDateGregorian, t.status, todayGregorian),
              )}
              rowKey={(t) => t.taskId}
              emptyTitle="وظیفه سررسیدگذشته‌ای وجود ندارد"
            />
          </section>
        </div>
      )}

      {/* Finance Analytics */}
      {activeTab === 'finance' && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="جمع صورتحساب‌های صادرشده"
              value={formatMoney(financeReport.totalInvoiced, financeReport.currencyUnit)}
              sublabel={`نرخ وصول: ${toPersianDigits(financeReport.collectionRatePercent)}٪`}
            />
            <MetricTile
              label="کل مبالغ وصول‌شده"
              value={formatMoney(financeReport.totalCollected, financeReport.currencyUnit)}
              sublabel={`استردادشده: ${formatMoney(financeReport.totalRefunded, financeReport.currencyUnit)}`}
            />
            <MetricTile
              label="مانده مطالبات قابل وصول"
              value={formatMoney(financeReport.totalOutstanding, financeReport.currencyUnit)}
              sublabel={`${toPersianDigits(financeReport.overdueInstallmentsCount)} قسط معوق`}
            />
            <MetricTile
              label="خالص جریان نقدی (پس از هزینه‌ها)"
              value={formatMoney(financeReport.netCashflow, financeReport.currencyUnit)}
              sublabel={`کل هزینه‌های پرونده: ${formatMoney(financeReport.totalExpenses, financeReport.currencyUnit)}`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                تفکیک درآمد بر اساس نوع صورتحساب
              </h3>
              <DataTable
                columns={[
                  { key: 'label', header: 'نوع صورتحساب', render: (r) => r.label },
                  {
                    key: 'count',
                    header: 'تعداد',
                    align: 'end',
                    numeric: true,
                    render: (r) => toPersianDigits(r.count),
                  },
                  {
                    key: 'amount',
                    header: 'جمع مبلغ',
                    align: 'end',
                    numeric: true,
                    sortValue: (r) => r.totalAmount,
                    render: (r) => formatMoney(r.totalAmount, financeReport.currencyUnit),
                  },
                ]}
                rows={financeReport.byInvoiceType}
                rowKey={(r) => r.type}
                emptyTitle="صورتحساب صادرشده‌ای در این بازه ثبت نشده است"
              />
            </section>

            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-3 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                تفکیک هزینه‌های پرونده بر اساس دسته‌بندی
              </h3>
              <DataTable
                columns={[
                  { key: 'label', header: 'دسته هزینه', render: (r) => r.label },
                  {
                    key: 'count',
                    header: 'تعداد',
                    align: 'end',
                    numeric: true,
                    render: (r) => toPersianDigits(r.count),
                  },
                  {
                    key: 'amount',
                    header: 'جمع هزینه',
                    align: 'end',
                    numeric: true,
                    sortValue: (r) => r.totalAmount,
                    render: (r) => formatMoney(r.totalAmount, financeReport.currencyUnit),
                  },
                ]}
                rows={financeReport.byExpenseCategory}
                rowKey={(r) => r.category}
                emptyTitle="هزینه‌ای در این بازه ثبت نشده است"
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
              label="کل فراخوانی‌های هوش مصنوعی"
              value={toPersianDigits(aiReport.totalInvocations)}
              sublabel={`${toPersianDigits(aiReport.consentVerifiedInvocations)} با رضایت تاییدشده · ${toPersianDigits(aiReport.groundedContextInvocations)} مستند به دانش موسسه`}
            />
            <MetricTile
              label="پیش‌نویس‌های ثبت‌شده"
              value={toPersianDigits(aiReport.totalDrafts)}
              sublabel={`${toPersianDigits(aiReport.pendingReviewDrafts)} در انتظار بررسی وکیل`}
            />
            <MetricTile
              label="پیش‌نویس‌های نهایی و قفل‌شده"
              value={toPersianDigits(aiReport.finalizedDrafts)}
              sublabel={`${toPersianDigits(aiReport.approvedDrafts)} تاییدشده آماده نهایی‌سازی`}
            />
            <MetricTile
              label="موارد نیازمند اصلاح یا ردشده"
              value={toPersianDigits(aiReport.needsRevisionOrRejectedDrafts)}
              sublabel="ارسال خودکار به مراجع قضایی: غیرفعال"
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
                label="جستجو در گزارش ممیزی (عملیات، منبع، شناسه کاربر یا شرح)"
                placeholder="مثلاً: REPORT_CSV_EXPORTED یا INVITATION..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
              />
            </div>
            <Select
              label="فیلتر نتیجه رخداد"
              value={auditOutcomeFilter}
              onChange={(e) =>
                setAuditOutcomeFilter(e.target.value as 'ALL' | 'SUCCESS' | 'DENIED' | 'FAILURE')
              }
              options={[
                { value: 'ALL', label: 'همه وضعیت‌ها' },
                { value: 'SUCCESS', label: 'فقط موفق' },
                { value: 'DENIED', label: 'مسدودشده (Denied)' },
                { value: 'FAILURE', label: 'ناموفق (Failure)' },
              ]}
            />
          </div>
          <DataTable
            columns={auditColumns}
            rows={filteredAuditLogs}
            rowKey={(l) => l.logId}
            emptyTitle="رخداد ممیزی منطبق با فیلتر یافت نشد"
            emptyDescription="تمامی رخدادهای حساس موسسه به‌صورت غیرقابل ویرایش اینجا نمایش داده می‌شوند."
          />
        </section>
      )}
    </div>
  );
}
