import type { LocaleMode } from '../localization/locale.ts';
import {
  hasPermission,
  ROLE_LABELS_EN,
  ROLE_LABELS_FA,
  type SystemRole,
} from '../auth/roles.ts';
import type { CurrencyUnit } from '../localization/currency.ts';
import {
  EXPENSE_CATEGORY_LABELS_EN,
  EXPENSE_CATEGORY_LABELS_FA,
  INVOICE_TYPE_LABELS_EN,
  INVOICE_TYPE_LABELS_FA,
  summarizeFirmFinance,
  type ExpenseCategory,
  type ExpenseStatus,
  type InstallmentStatus,
  type InvoiceStatus,
  type InvoiceType,
  type PaymentEntryKind,
  type PaymentStatus,
} from '../finance/financeTypes.ts';
import {
  MATTER_CATEGORY_LABELS_EN,
  MATTER_CATEGORY_LABELS_FA,
  MATTER_PRIORITY_LABELS_EN,
  MATTER_PRIORITY_LABELS_FA,
  MATTER_STATUS_LABELS_EN,
  MATTER_STATUS_LABELS_FA,
  type MatterCategory,
  type MatterPriority,
  type MatterStatus,
} from '../matters/matterTypes.ts';
import { isTaskOverdue } from '../schedule/deadlineCalculator.ts';
import type {
  CalendarEventKind,
  CalendarEventStatus,
  DeadlineSourceType,
  DeadlineStatus,
  TaskStatus,
} from '../schedule/scheduleTypes.ts';
import type { AiDraftStatus } from '../ai/draftingTypes.ts';

export const REPORT_TABS = [
  'executive',
  'matters',
  'workload',
  'schedule',
  'finance',
  'ai',
  'audit',
] as const;

export type ReportTabId = (typeof REPORT_TABS)[number];

export const REPORT_TAB_LABELS_FA: Record<ReportTabId, string> = {
  executive: 'شاخص‌های کلان',
  matters: 'پرونده‌ها و پذیرش',
  workload: 'بار کاری وکلا',
  schedule: 'مهلت‌ها و تقویم',
  finance: 'عملکرد مالی',
  ai: 'پایش هوش مصنوعی',
  audit: 'ممیزی امنیتی',
};

export const REPORT_TAB_LABELS_EN: Record<ReportTabId, string> = {
  executive: 'Executive KPIs',
  matters: 'Matters & Intake',
  workload: 'Attorney Workload',
  schedule: 'Deadlines & Calendar',
  finance: 'Financial Performance',
  ai: 'AI Governance',
  audit: 'Security Audit Log',
};

export function getReportTabLabel(tab: ReportTabId, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? REPORT_TAB_LABELS_EN : REPORT_TAB_LABELS_FA)[tab] ?? tab;
}

export const REPORT_TIMEFRAMES = ['ALL', '30D', '90D', '365D'] as const;
export type ReportTimeframe = (typeof REPORT_TIMEFRAMES)[number];

export const REPORT_TIMEFRAME_LABELS_FA: Record<ReportTimeframe, string> = {
  ALL: 'کل دوره',
  '30D': '۳۰ روز اخیر',
  '90D': '۹۰ روز اخیر',
  '365D': 'یک سال اخیر',
};

export const REPORT_TIMEFRAME_LABELS_EN: Record<ReportTimeframe, string> = {
  ALL: 'All Time',
  '30D': 'Last 30 Days',
  '90D': 'Last 90 Days',
  '365D': 'Last 12 Months',
};

export function getReportTimeframeLabel(tf: ReportTimeframe, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? REPORT_TIMEFRAME_LABELS_EN : REPORT_TIMEFRAME_LABELS_FA)[tf] ?? tf;
}

export function getTimeframeCutoffMs(timeframe: ReportTimeframe, nowMs = Date.now()): number | null {
  if (timeframe === 'ALL') return null;
  const days = timeframe === '30D' ? 30 : timeframe === '90D' ? 90 : 365;
  return nowMs - days * 86_400_000;
}

export function isWithinTimeframe(createdAtMs: number | null | undefined, cutoffMs: number | null): boolean {
  if (cutoffMs === null) return true;
  if (typeof createdAtMs !== 'number' || !Number.isFinite(createdAtMs)) return true;
  return createdAtMs >= cutoffMs;
}

export function getAllowedReportTabs(roles: readonly string[]): ReportTabId[] {
  const canFirm = hasPermission(roles, 'reports.firm.read');
  const canTeam = hasPermission(roles, 'reports.team.read');
  const canOwn = hasPermission(roles, 'reports.own.read');
  const canFinance = hasPermission(roles, 'reports.finance.read');
  const canSchedule = hasPermission(roles, 'reports.schedule.read');
  const canAudit = hasPermission(roles, 'firm.audit.read');
  const canAi = hasPermission(roles, 'ai.assistant.use');

  const tabs: ReportTabId[] = [];
  if (canFirm || canTeam || (canOwn && canFinance)) {
    tabs.push('executive');
  }
  if (canFirm || canTeam || canOwn) {
    tabs.push('matters', 'workload');
  }
  if (canFirm || canTeam || canOwn || canSchedule) {
    tabs.push('schedule');
  }
  if (canFirm || canFinance) {
    tabs.push('finance');
  }
  if (canFirm || (canAi && (canTeam || canOwn))) {
    tabs.push('ai');
  }
  if (canAudit) {
    tabs.push('audit');
  }
  return tabs;
}

export interface ReportMatterInput {
  matterId: string;
  category: MatterCategory;
  status: MatterStatus;
  priority: MatterPriority;
  isTemporary: boolean;
  leadLawyerUid: string;
  assignedLawyerUids?: string[];
  createdAtMs?: number | null;
}

export interface CategoryBreakdownItem<K extends string = string> {
  key: K;
  label: string;
  count: number;
  percent: number;
}

export interface MatterAnalyticsReport {
  totalMatters: number;
  activeMatters: number;
  temporaryMatters: number;
  officialMatters: number;
  closedOrArchivedMatters: number;
  completionRatePercent: number;
  byStatus: CategoryBreakdownItem<MatterStatus>[];
  byCategory: CategoryBreakdownItem<MatterCategory>[];
  byPriority: CategoryBreakdownItem<MatterPriority>[];
}

export function buildMatterAnalyticsReport(
  matters: ReadonlyArray<ReportMatterInput>,
  timeframe: ReportTimeframe = 'ALL',
  nowMs = Date.now(),
  locale: LocaleMode = 'fa',
): MatterAnalyticsReport {
  const cutoff = getTimeframeCutoffMs(timeframe, nowMs);
  const filtered = matters.filter((m) => isWithinTimeframe(m.createdAtMs, cutoff));
  const total = filtered.length;

  let active = 0;
  let temporary = 0;
  let closedOrArchived = 0;

  const statusCounts = new Map<MatterStatus, number>();
  const categoryCounts = new Map<MatterCategory, number>();
  const priorityCounts = new Map<MatterPriority, number>();

  for (const m of filtered) {
    if (m.status === 'CLOSED' || m.status === 'ARCHIVED') {
      closedOrArchived += 1;
    } else {
      active += 1;
    }
    if (m.isTemporary) {
      temporary += 1;
    }
    statusCounts.set(m.status, (statusCounts.get(m.status) ?? 0) + 1);
    categoryCounts.set(m.category, (categoryCounts.get(m.category) ?? 0) + 1);
    priorityCounts.set(m.priority, (priorityCounts.get(m.priority) ?? 0) + 1);
  }

  const toBreakdown = <K extends string>(
    map: Map<K, number>,
    labels: Record<K, string>,
  ): CategoryBreakdownItem<K>[] =>
    Array.from(map.entries())
      .map(([key, count]) => ({
        key,
        label: labels[key] ?? key,
        count,
        percent: total > 0 ? Math.round((count / total) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

  const isEn = locale === 'en';
  return {
    totalMatters: total,
    activeMatters: active,
    temporaryMatters: temporary,
    officialMatters: total - temporary,
    closedOrArchivedMatters: closedOrArchived,
    completionRatePercent: total > 0 ? Math.round((closedOrArchived / total) * 100) : 0,
    byStatus: toBreakdown(statusCounts, isEn ? MATTER_STATUS_LABELS_EN : MATTER_STATUS_LABELS_FA),
    byCategory: toBreakdown(categoryCounts, isEn ? MATTER_CATEGORY_LABELS_EN : MATTER_CATEGORY_LABELS_FA),
    byPriority: toBreakdown(priorityCounts, isEn ? MATTER_PRIORITY_LABELS_EN : MATTER_PRIORITY_LABELS_FA),
  };
}

export interface ReportMembershipInput {
  uid: string;
  memberDisplayName: string;
  roles: SystemRole[];
  status: 'ACTIVE' | 'SUSPENDED';
}

export interface ReportTaskInput {
  taskId: string;
  assigneeUid: string;
  status: TaskStatus;
  dueDateGregorian: string;
  createdAtMs?: number | null;
}

export interface ReportDeadlineInput {
  deadlineId: string;
  responsibleUid: string;
  sourceType: DeadlineSourceType;
  status: DeadlineStatus;
  isVerified: boolean;
  dueDateGregorian: string;
  createdAtMs?: number | null;
}

export interface ReportCalendarEventInput {
  eventId: string;
  assignedLawyerUid: string;
  eventKind: CalendarEventKind;
  status: CalendarEventStatus;
  dateGregorian: string;
}

export interface ReportDraftInput {
  draftId: string;
  createdByUid: string;
  status: AiDraftStatus;
  createdAtMs?: number | null;
}

export interface LawyerWorkloadRow {
  uid: string;
  displayName: string;
  roleSummary: string;
  activeMattersCount: number;
  closedMattersCount: number;
  openTasksCount: number;
  overdueTasksCount: number;
  openDeadlinesCount: number;
  unverifiedDeadlinesCount: number;
  upcomingHearingsCount: number;
  pendingAiDraftsCount: number;
}

export function buildLawyerWorkloadReport(params: {
  memberships: ReadonlyArray<ReportMembershipInput>;
  matters: ReadonlyArray<ReportMatterInput>;
  tasks: ReadonlyArray<ReportTaskInput>;
  deadlines: ReadonlyArray<ReportDeadlineInput>;
  calendarEvents: ReadonlyArray<ReportCalendarEventInput>;
  drafts: ReadonlyArray<ReportDraftInput>;
  todayGregorian: string;
  includeAllTeam: boolean;
  currentUid: string;
  currentDisplayName?: string;
  currentRoles?: readonly SystemRole[];
  locale?: LocaleMode;
}): LawyerWorkloadRow[] {
  const isEn = (params.locale ?? 'fa') === 'en';
  const staffCandidates = params.memberships.filter(
    (m) =>
      m.status === 'ACTIVE' &&
      m.roles.some((r) => r !== 'CLIENT') &&
      (params.includeAllTeam || m.uid === params.currentUid),
  );

  const memberMap = new Map<string, ReportMembershipInput>();
  for (const m of staffCandidates) {
    memberMap.set(m.uid, m);
  }
  if (memberMap.size === 0 && params.currentUid) {
    memberMap.set(params.currentUid, {
      uid: params.currentUid,
      memberDisplayName: params.currentDisplayName ?? (isEn ? 'Active Member' : 'عضو فعال'),
      roles: [...(params.currentRoles ?? ['LAWYER'])],
      status: 'ACTIVE',
    });
  }

  return Array.from(memberMap.values())
    .map((member) => {
      const uid = member.uid;
      const memberMatters = params.matters.filter(
        (m) => m.leadLawyerUid === uid || (m.assignedLawyerUids ?? []).includes(uid),
      );
      const activeMattersCount = memberMatters.filter(
        (m) => m.status !== 'CLOSED' && m.status !== 'ARCHIVED',
      ).length;
      const closedMattersCount = memberMatters.filter(
        (m) => m.status === 'CLOSED' || m.status === 'ARCHIVED',
      ).length;

      const memberTasks = params.tasks.filter((t) => t.assigneeUid === uid);
      const openTasksCount = memberTasks.filter(
        (t) => t.status !== 'DONE' && t.status !== 'CANCELLED',
      ).length;
      const overdueTasksCount = memberTasks.filter((t) =>
        isTaskOverdue(t.dueDateGregorian, t.status, params.todayGregorian),
      ).length;

      const memberDeadlines = params.deadlines.filter((d) => d.responsibleUid === uid);
      const openDeadlinesCount = memberDeadlines.filter((d) => d.status === 'OPEN').length;
      const unverifiedDeadlinesCount = memberDeadlines.filter(
        (d) => d.status === 'OPEN' && !d.isVerified,
      ).length;

      const upcomingHearingsCount = params.calendarEvents.filter(
        (ev) =>
          ev.assignedLawyerUid === uid &&
          ev.status === 'SCHEDULED' &&
          ev.eventKind === 'COURT_HEARING' &&
          ev.dateGregorian >= params.todayGregorian,
      ).length;

      const pendingAiDraftsCount = params.drafts.filter(
        (d) => d.createdByUid === uid && d.status === 'PENDING_LAWYER_REVIEW',
      ).length;

      return {
        uid,
        displayName: member.memberDisplayName,
        roleSummary: member.roles
          .map((r) => (isEn ? ROLE_LABELS_EN[r] : ROLE_LABELS_FA[r]) ?? r)
          .join(isEn ? ', ' : '، '),
        activeMattersCount,
        closedMattersCount,
        openTasksCount,
        overdueTasksCount,
        openDeadlinesCount,
        unverifiedDeadlinesCount,
        upcomingHearingsCount,
        pendingAiDraftsCount,
      };
    })
    .sort((a, b) => b.activeMattersCount - a.activeMattersCount);
}

export interface ScheduleComplianceReport {
  totalTasks: number;
  openTasks: number;
  completedTasks: number;
  overdueTasks: number;
  taskCompletionRatePercent: number;
  openDeadlines: number;
  unverifiedCalculatedDeadlines: number;
  upcomingEventsCount: number;
  upcomingHearingsCount: number;
}

export function buildScheduleComplianceReport(params: {
  tasks: ReadonlyArray<ReportTaskInput>;
  deadlines: ReadonlyArray<ReportDeadlineInput>;
  calendarEvents: ReadonlyArray<ReportCalendarEventInput>;
  todayGregorian: string;
}): ScheduleComplianceReport {
  const totalTasks = params.tasks.length;
  const completedTasks = params.tasks.filter((t) => t.status === 'DONE').length;
  const openTasks = params.tasks.filter(
    (t) => t.status !== 'DONE' && t.status !== 'CANCELLED',
  ).length;
  const overdueTasks = params.tasks.filter((t) =>
    isTaskOverdue(t.dueDateGregorian, t.status, params.todayGregorian),
  ).length;
  const openDeadlines = params.deadlines.filter((d) => d.status === 'OPEN').length;
  const unverifiedCalculatedDeadlines = params.deadlines.filter(
    (d) => d.status === 'OPEN' && d.sourceType === 'CALCULATED' && !d.isVerified,
  ).length;
  const upcomingEvents = params.calendarEvents.filter(
    (e) => e.status === 'SCHEDULED' && e.dateGregorian >= params.todayGregorian,
  );
  const upcomingHearingsCount = upcomingEvents.filter(
    (e) => e.eventKind === 'COURT_HEARING',
  ).length;

  return {
    totalTasks,
    openTasks,
    completedTasks,
    overdueTasks,
    taskCompletionRatePercent: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
    openDeadlines,
    unverifiedCalculatedDeadlines,
    upcomingEventsCount: upcomingEvents.length,
    upcomingHearingsCount,
  };
}

export interface ReportInvoiceInput {
  invoiceId: string;
  invoiceType: InvoiceType;
  status: InvoiceStatus;
  totalAmount: number;
  paidAmount: number;
  refundedAmount: number;
  createdAtMs?: number | null;
}

export interface ReportExpenseInput {
  expenseId: string;
  category: ExpenseCategory;
  status: ExpenseStatus;
  amount: number;
  createdAtMs?: number | null;
}

export interface ReportPaymentInput {
  paymentId: string;
  entryKind: PaymentEntryKind;
  status: PaymentStatus;
  amount: number;
  createdAtMs?: number | null;
}

export interface FinanceAnalyticsReport {
  currencyUnit: CurrencyUnit;
  totalInvoiced: number;
  totalCollected: number;
  totalRefunded: number;
  totalOutstanding: number;
  totalExpenses: number;
  netCashflow: number;
  collectionRatePercent: number;
  overdueInstallmentsCount: number;
  byInvoiceType: Array<{ type: InvoiceType; label: string; count: number; totalAmount: number }>;
  byExpenseCategory: Array<{ category: ExpenseCategory; label: string; count: number; totalAmount: number }>;
}

export function buildFinanceAnalyticsReport(params: {
  currencyUnit: CurrencyUnit;
  invoices: ReadonlyArray<ReportInvoiceInput>;
  expenses: ReadonlyArray<ReportExpenseInput>;
  installments: ReadonlyArray<{ status: InstallmentStatus }>;
  timeframe?: ReportTimeframe;
  nowMs?: number;
  locale?: LocaleMode;
}): FinanceAnalyticsReport {
  const isEn = (params.locale ?? 'fa') === 'en';
  const cutoff = getTimeframeCutoffMs(params.timeframe ?? 'ALL', params.nowMs ?? Date.now());
  const invoices = params.invoices.filter((inv) => isWithinTimeframe(inv.createdAtMs, cutoff));
  const expenses = params.expenses.filter((exp) => isWithinTimeframe(exp.createdAtMs, cutoff));

  const summary = summarizeFirmFinance({
    invoices,
    expenses,
    installments: params.installments,
  });

  const typeMap = new Map<InvoiceType, { count: number; totalAmount: number }>();
  for (const inv of invoices) {
    if (inv.status === 'DRAFT' || inv.status === 'VOID') continue;
    const prev = typeMap.get(inv.invoiceType) ?? { count: 0, totalAmount: 0 };
    typeMap.set(inv.invoiceType, {
      count: prev.count + 1,
      totalAmount: prev.totalAmount + inv.totalAmount,
    });
  }

  const expenseMap = new Map<ExpenseCategory, { count: number; totalAmount: number }>();
  for (const exp of expenses) {
    if (exp.status === 'VOID') continue;
    const prev = expenseMap.get(exp.category) ?? { count: 0, totalAmount: 0 };
    expenseMap.set(exp.category, {
      count: prev.count + 1,
      totalAmount: prev.totalAmount + exp.amount,
    });
  }

  const netCashflow = summary.totalCollected - summary.totalRefunded - summary.totalExpenses;
  const collectionRatePercent =
    summary.totalInvoiced > 0
      ? Math.min(100, Math.round((summary.totalCollected / summary.totalInvoiced) * 100))
      : 0;

  return {
    currencyUnit: params.currencyUnit,
    ...summary,
    netCashflow,
    collectionRatePercent,
    byInvoiceType: Array.from(typeMap.entries())
      .map(([type, stats]) => ({
        type,
        label: (isEn ? INVOICE_TYPE_LABELS_EN[type] : INVOICE_TYPE_LABELS_FA[type]) ?? type,
        ...stats,
      }))
      .sort((a, b) => b.totalAmount - a.totalAmount),
    byExpenseCategory: Array.from(expenseMap.entries())
      .map(([category, stats]) => ({
        category,
        label: (isEn ? EXPENSE_CATEGORY_LABELS_EN[category] : EXPENSE_CATEGORY_LABELS_FA[category]) ?? category,
        ...stats,
      }))
      .sort((a, b) => b.totalAmount - a.totalAmount),
  };
}

export interface ReportAiUsageInput {
  logId: string;
  consentAcknowledged: boolean;
  contextItemCount: number;
  createdAtMs?: number | null;
}

export interface AiGovernanceReport {
  totalInvocations: number;
  consentVerifiedInvocations: number;
  groundedContextInvocations: number;
  totalDrafts: number;
  pendingReviewDrafts: number;
  approvedDrafts: number;
  finalizedDrafts: number;
  needsRevisionOrRejectedDrafts: number;
  zeroAutonomousFilingsEnforced: true;
}

export function buildAiGovernanceReport(params: {
  usageLogs: ReadonlyArray<ReportAiUsageInput>;
  drafts: ReadonlyArray<ReportDraftInput>;
  timeframe?: ReportTimeframe;
  nowMs?: number;
}): AiGovernanceReport {
  const cutoff = getTimeframeCutoffMs(params.timeframe ?? 'ALL', params.nowMs ?? Date.now());
  const logs = params.usageLogs.filter((l) => isWithinTimeframe(l.createdAtMs, cutoff));
  const drafts = params.drafts.filter((d) => isWithinTimeframe(d.createdAtMs, cutoff));

  return {
    totalInvocations: logs.length,
    consentVerifiedInvocations: logs.filter((l) => l.consentAcknowledged).length,
    groundedContextInvocations: logs.filter((l) => l.contextItemCount > 0).length,
    totalDrafts: drafts.length,
    pendingReviewDrafts: drafts.filter((d) => d.status === 'PENDING_LAWYER_REVIEW').length,
    approvedDrafts: drafts.filter((d) => d.status === 'APPROVED').length,
    finalizedDrafts: drafts.filter((d) => d.status === 'FINALIZED').length,
    needsRevisionOrRejectedDrafts: drafts.filter(
      (d) => d.status === 'NEEDS_REVISION' || d.status === 'REJECTED',
    ).length,
    zeroAutonomousFilingsEnforced: true,
  };
}

const FORMULA_INJECTION_REGEX = /^[\s]*[=+\-@\t\r]/;

export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_INJECTION_REGEX.test(text)) {
    text = `'${text}`;
  }
  if (text.includes('"') || text.includes(',') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsvDocument(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null | undefined>>,
): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}
