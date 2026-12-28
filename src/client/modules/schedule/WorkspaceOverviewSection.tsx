import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpLeft,
  BellRing,
  Briefcase,
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  FolderKanban,
  Plus,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { getRoleLabel, hasPermission } from '../../../shared/auth/roles.ts';
import {
  buildCalendarActivityMap,
  computeDashboardMetrics,
} from '../../../shared/dashboard/dashboardMetrics.ts';
import { getMatterStatusLabel } from '../../../shared/matters/matterTypes.ts';
import {
  buildJalaliMonthGrid,
  getJalaliPartsFromGregorian,
  getJalaliWeekdayHeaders,
  getTodayTehranGregorianYmd,
  isTaskOverdue,
  stepJalaliMonthAnchor,
} from '../../../shared/schedule/deadlineCalculator.ts';
import {
  getCalendarEventKindLabel,
  getDeadlineSourceLabel,
  getTaskPriorityLabel,
} from '../../../shared/schedule/scheduleTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { useFirmDrafts } from '../ai/useFirmDrafts.ts';
import { useFirmCrm } from '../crm/useFirmCrm.ts';
import { useFirmFinance } from '../finance/useFirmFinance.ts';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import { useFirmNotifications } from '../messaging/useFirmMessaging.ts';
import { useFirmSchedule } from './useFirmSchedule.ts';

export type DashboardQuickAction = 'client' | 'matter' | 'event' | 'task';

interface OverviewNavigationProps {
  onOpenSection: (sectionId: string) => void;
  onQuickAction?: (action: DashboardQuickAction) => void;
}

function StaffWorkspaceOverview({ onOpenSection, onQuickAction }: OverviewNavigationProps) {
  const { profile, activeFirm, activeMembership, firmMemberships, firmAuditLogs } = useAuth();
  const { locale, t, formatMoney, formatDate, formatDateTime, formatWeekday, formatDigits } =
    useI18n();
  const { loadingMatters, matters, error: mattersError } = useFirmMatters(null, 'staff');
  const {
    loading: loadingSchedule,
    tasks,
    deadlines,
    calendarEvents,
    error: scheduleError,
  } = useFirmSchedule('staff');
  const { clients, inquiries, conflictChecks, consultations, error: crmError } = useFirmCrm();
  const { invoices, expenses } = useFirmFinance('staff');
  const { drafts } = useFirmDrafts(null);
  const { unreadCount: unreadNotifications } = useFirmNotifications();

  const todayGregorian = useMemo(() => getTodayTehranGregorianYmd(), []);
  const [monthAnchorGregorian, setMonthAnchorGregorian] = useState(() => todayGregorian);
  const [selectedDayGregorian, setSelectedDayGregorian] = useState(() => todayGregorian);

  const roles = activeMembership?.roles ?? [];
  const isAdminOrOwner = roles.some((r) => r === 'FIRM_OWNER' || r === 'FIRM_ADMIN');
  const canReadFinance = hasPermission(roles, 'finance.read');
  const canCreateClient = hasPermission(roles, 'crm.clients.write');
  const canCreateMatter = hasPermission(roles, 'matter.write');
  const canCreateEvent = hasPermission(roles, 'calendar.write');
  const canCreateTask = hasPermission(roles, 'tasks.write');

  const currencyUnit = activeFirm?.currencyUnit ?? 'IRT';

  const metrics = useMemo(
    () =>
      computeDashboardMetrics({
        todayGregorian,
        matters,
        clients,
        tasks,
        deadlines,
        calendarEvents,
        invoices,
        expenses,
        memberships: firmMemberships,
        conflictChecks,
        aiDrafts: drafts,
        inquiries,
        consultations,
      }),
    [
      todayGregorian,
      matters,
      clients,
      tasks,
      deadlines,
      calendarEvents,
      invoices,
      expenses,
      firmMemberships,
      conflictChecks,
      drafts,
      inquiries,
      consultations,
    ],
  );

  const monthGrid = useMemo(
    () => buildJalaliMonthGrid(monthAnchorGregorian, todayGregorian, locale),
    [monthAnchorGregorian, todayGregorian, locale],
  );

  const weekdayHeaders = useMemo(() => getJalaliWeekdayHeaders(locale), [locale]);

  const activityMap = useMemo(
    () =>
      buildCalendarActivityMap({
        calendarEvents,
        deadlines,
        tasks,
      }),
    [calendarEvents, deadlines, tasks],
  );

  const selectedDayParts = useMemo(
    () => getJalaliPartsFromGregorian(selectedDayGregorian),
    [selectedDayGregorian],
  );

  const selectedDayEvents = useMemo(
    () =>
      calendarEvents
        .filter((e) => e.dateGregorian === selectedDayGregorian && e.status !== 'CANCELLED')
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [calendarEvents, selectedDayGregorian],
  );

  const selectedDayDeadlines = useMemo(
    () =>
      deadlines.filter((d) => d.dueDateGregorian === selectedDayGregorian && d.status === 'OPEN'),
    [deadlines, selectedDayGregorian],
  );

  const selectedDayTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.dueDateGregorian === selectedDayGregorian &&
          t.status !== 'DONE' &&
          t.status !== 'CANCELLED',
      ),
    [tasks, selectedDayGregorian],
  );

  const overdueTasks = useMemo(
    () =>
      tasks
        .filter((t) => isTaskOverdue(t.dueDateGregorian, t.status, todayGregorian))
        .slice(0, 4),
    [tasks, todayGregorian],
  );

  const todayTasks = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            t.dueDateGregorian === todayGregorian &&
            t.status !== 'DONE' &&
            t.status !== 'CANCELLED',
        )
        .slice(0, 4),
    [tasks, todayGregorian],
  );

  const upcomingDeadlines = useMemo(
    () =>
      deadlines
        .filter((d) => d.status === 'OPEN')
        .sort((a, b) => a.dueDateGregorian.localeCompare(b.dueDateGregorian))
        .slice(0, 5),
    [deadlines],
  );

  const upcomingEvents = useMemo(
    () =>
      calendarEvents
        .filter(
          (e) =>
            (e.status === 'SCHEDULED' || e.status === 'RESCHEDULED') &&
            e.dateGregorian >= todayGregorian,
        )
        .sort((a, b) =>
          `${a.dateGregorian}_${a.startTime}`.localeCompare(`${b.dateGregorian}_${b.startTime}`),
        )
        .slice(0, 5),
    [calendarEvents, todayGregorian],
  );

  const scheduledConsultationsCount = useMemo(
    () => consultations.filter((c) => c.status === 'SCHEDULED').length,
    [consultations],
  );

  const recentLogs = useMemo(() => firmAuditLogs.slice(0, 6), [firmAuditLogs]);

  const listenerWarning = mattersError || scheduleError || crmError;

  const triggerQuick = (action: DashboardQuickAction, fallbackSection: string) => {
    if (onQuickAction) {
      onQuickAction(action);
    } else {
      onOpenSection(fallbackSection);
    }
  };

  if (loadingMatters && loadingSchedule) {
    return <LoadingState label={t('overview.loadingStaff')} />;
  }

  const sep = t('common.listSeparator');
  const todayJalaliDisplay = `${formatWeekday(new Date())}${sep}${formatDate(new Date())}`;
  const roleNames = roles.map((r) => getRoleLabel(r, locale)).join(' · ');
  const hasAnyCriticalAlert =
    metrics.tasks.overdueCount > 0 ||
    metrics.deadlines.unverifiedOpenCount > 0 ||
    metrics.adminOversight.pendingConflictsCount > 0 ||
    unreadNotifications > 0 ||
    (canReadFinance && metrics.finance.overdueInvoicesCount > 0);

  return (
    <div className="flex flex-col gap-6">
      {listenerWarning && (
        <div
          role="status"
          className="rounded-lg border border-[#F5C6C6] dark:border-[#632623] bg-[#FDF2F2] dark:bg-[#2B1212] px-4 py-3 text-xs text-[#991B1B] dark:text-[#FCA5A5] flex items-center gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{listenerWarning}</span>
        </div>
      )}

      {/* Executive Welcome Header & Quick Actions */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#526071] dark:text-[#9AA8BA]">
              <span>{todayJalaliDisplay}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#8C6623] dark:text-[#D1AA63] font-medium">
                {activeFirm?.name ?? t('overview.firmFallback')}
              </span>
              {roleNames && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{roleNames}</span>
                </>
              )}
            </div>
            <h2 className="text-xl font-bold text-[#0F172A] dark:text-[#F4EFE6] mt-1.5">
              {t('overview.welcomeTitle', {
                name:
                  profile?.displayName ??
                  activeMembership?.memberDisplayName ??
                  t('overview.colleagueFallback'),
              })}
            </h2>
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
              {t('overview.subtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canCreateClient && (
              <Button
                size="sm"
                variant="outline"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => triggerQuick('client', 'clients')}
              >
                {t('overview.quickNewClient')}
              </Button>
            )}
            {canCreateMatter && (
              <Button
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => triggerQuick('matter', 'matters')}
              >
                {t('overview.quickNewMatter')}
              </Button>
            )}
            {canCreateEvent && (
              <Button
                size="sm"
                variant="outline"
                icon={<Calendar className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => triggerQuick('event', 'calendar')}
              >
                {t('overview.quickNewEvent')}
              </Button>
            )}
            {canCreateTask && (
              <Button
                size="sm"
                variant="outline"
                icon={<CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => triggerQuick('task', 'tasks')}
              >
                {t('overview.quickNewTask')}
              </Button>
            )}
          </div>
        </div>

        {/* Critical Alerts Strip */}
        {hasAnyCriticalAlert && (
          <div className="mt-5 pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-[#526071] dark:text-[#9AA8BA] inline-flex items-center gap-1.5">
              <BellRing className="h-3.5 w-3.5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              {t('overview.attentionLabel')}
            </span>
            {metrics.tasks.overdueCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('tasks')}
                className="px-2.5 py-1 rounded-sm border border-[#F5C6C6] dark:border-[#7F1D1D] text-xs font-medium bg-[#FDF2F2] text-[#991B1B] dark:bg-[#281214] dark:text-[#FCA5A5] hover:opacity-85 cursor-pointer"
              >
                {t(
                  metrics.tasks.overdueCount === 1
                    ? 'overview.alertOverdueTasksOne'
                    : 'overview.alertOverdueTasks',
                  { count: metrics.tasks.overdueCount },
                )}
              </button>
            )}
            {metrics.deadlines.unverifiedOpenCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('tasks')}
                className="px-2.5 py-1 rounded-sm border border-[#E6D5B0] dark:border-[#6E5322] text-xs font-medium bg-[#FAF3E4] text-[#7D5A1D] dark:bg-[#241B0D] dark:text-[#E5C17A] hover:opacity-85 cursor-pointer"
              >
                {t(
                  metrics.deadlines.unverifiedOpenCount === 1
                    ? 'overview.alertUnverifiedDeadlinesOne'
                    : 'overview.alertUnverifiedDeadlines',
                  { count: metrics.deadlines.unverifiedOpenCount },
                )}
              </button>
            )}
            {metrics.adminOversight.pendingConflictsCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('intake')}
                className="px-2.5 py-1 rounded-sm border border-[#C7D2E5] dark:border-[#2B3E5E] text-xs font-medium bg-[#EEF2F7] text-[#1E3A5F] dark:bg-[#131E31] dark:text-[#93B4E8] hover:opacity-85 cursor-pointer"
              >
                {t(
                  metrics.adminOversight.pendingConflictsCount === 1
                    ? 'overview.alertPendingConflictsOne'
                    : 'overview.alertPendingConflicts',
                  { count: metrics.adminOversight.pendingConflictsCount },
                )}
              </button>
            )}
            {canReadFinance && metrics.finance.overdueInvoicesCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('finance')}
                className="px-2.5 py-1 rounded-sm border border-[#F5C6C6] dark:border-[#7F1D1D] text-xs font-medium bg-[#FDF2F2] text-[#991B1B] dark:bg-[#281214] dark:text-[#FCA5A5] hover:opacity-85 cursor-pointer"
              >
                {t(
                  metrics.finance.overdueInvoicesCount === 1
                    ? 'overview.alertOverdueInvoicesOne'
                    : 'overview.alertOverdueInvoices',
                  { count: metrics.finance.overdueInvoicesCount },
                )}
              </button>
            )}
            {unreadNotifications > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('communication')}
                className="px-2.5 py-1 rounded-sm border border-[#BFE0D0] dark:border-[#1E543D] text-xs font-medium bg-[#ECF7F2] text-[#14533C] dark:bg-[#0D261D] dark:text-[#6EE7B7] hover:opacity-85 cursor-pointer"
              >
                {t(
                  unreadNotifications === 1
                    ? 'overview.alertUnreadNotifsOne'
                    : 'overview.alertUnreadNotifs',
                  { count: unreadNotifications },
                )}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Serene Horizontal Hairline KPI Strip */}
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42]">
        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
            <span>{t('overview.kpiActiveMatters')}</span>
            <Briefcase className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
              {formatDigits(metrics.matters.active)}
              <span className="text-xs font-normal text-[#526071] dark:text-[#9AA8BA] ms-1.5">
                {t('overview.kpiOfTotal', { total: metrics.matters.total })}
              </span>
            </p>
            <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-1 tabular-nums">
              {t('overview.kpiMattersFoot', {
                urgent: metrics.matters.urgentOrHigh,
                closed: metrics.matters.closedOrArchived,
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenSection('matters')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
          >
            <span>{t('overview.kpiManageMatters')}</span>
            <ArrowUpLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-90" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
            <span>{t('overview.kpiClientsTitle')}</span>
            <Users className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
              {formatDigits(metrics.clients.total)}
              <span className="text-xs font-normal text-[#14533C] dark:text-[#6EE7B7] ms-1.5">
                {t('overview.kpiClientsFormal', { count: metrics.clients.active })}
              </span>
            </p>
            <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-1 tabular-nums">
              {t('overview.kpiClientsFoot', {
                onboarding: metrics.clients.onboardingOrPending,
                followUps: metrics.clients.followUps.length,
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenSection('clients')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
          >
            <span>{t('overview.kpiClientFiles')}</span>
            <ArrowUpLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-90" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
            <span>{t('overview.kpiTasksTitle')}</span>
            <Scale className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
              {formatDigits(metrics.tasks.totalOpen)}
              {metrics.tasks.overdueCount > 0 && (
                <span className="text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5] ms-1.5">
                  {t('overview.kpiOverdueInline', { count: metrics.tasks.overdueCount })}
                </span>
              )}
            </p>
            <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-1 tabular-nums">
              {t('overview.kpiTasksFoot', {
                today: metrics.tasks.todayCount,
                deadlines: metrics.deadlines.openCount,
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenSection('tasks')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
          >
            <span>{t('overview.kpiTasksTitle')}</span>
            <ArrowUpLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-90" aria-hidden="true" />
          </button>
        </div>

        {canReadFinance ? (
          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
              <span>{t('overview.kpiFinanceTitle')}</span>
              <CreditCard className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
            </div>
            <div>
              <p className="text-lg font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] truncate">
                {formatMoney(metrics.finance.totalCollected, currencyUnit)}
              </p>
              <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-1 tabular-nums">
                {t('overview.kpiOpenReceivables', {
                  amount: formatMoney(metrics.finance.openReceivables, currencyUnit),
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('finance')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
            >
              <span>{t('overview.kpiFinanceLink')}</span>
              <ArrowUpLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-90" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
              <span>{t('overview.kpiScheduleTitle')}</span>
              <Calendar className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
            </div>
            <div>
              <p className="text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                {formatDigits(metrics.calendar.upcomingCount)}
              </p>
              <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-1 tabular-nums">
                {t('overview.kpiScheduleFoot', {
                  today: metrics.calendar.todayEventsCount,
                  consults: scheduledConsultationsCount,
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('calendar')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
            >
              <span>{t('overview.kpiCalendarLink')}</span>
              <ArrowUpLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-90" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Block 08: Live Operational Work Queues Strip */}
      <section
        aria-label={t('overview.queuesTitle')}
        className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] overflow-hidden"
      >
        <div className="px-5 py-3 border-b border-[#DFD9CB] dark:border-[#222E42] flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            {t('overview.queuesTitle')}
          </h3>
          <button
            type="button"
            onClick={() => onOpenSection('intake')}
            className="text-[11px] font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
          >
            {t('overview.queueNewInquiries')}
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42]">
          <button
            type="button"
            onClick={() => onOpenSection('intake')}
            className="p-4 text-start hover:bg-[#F7F4EC] dark:hover:bg-[#162032] transition-colors cursor-pointer"
          >
            <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] truncate">
              {t('overview.queueNewInquiries')}
            </p>
            <p className="text-lg font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] mt-1">
              {formatDigits(metrics.workQueues.newInquiriesCount)}
            </p>
          </button>
          <button
            type="button"
            onClick={() => onOpenSection('intake')}
            className="p-4 text-start hover:bg-[#F7F4EC] dark:hover:bg-[#162032] transition-colors cursor-pointer"
          >
            <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] truncate">
              {t('overview.queuePendingConflicts')}
            </p>
            <p className="text-lg font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] mt-1">
              {formatDigits(metrics.workQueues.pendingConflictsCount)}
            </p>
          </button>
          <button
            type="button"
            onClick={() => onOpenSection('intake')}
            className="p-4 text-start hover:bg-[#F7F4EC] dark:hover:bg-[#162032] transition-colors cursor-pointer"
          >
            <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] truncate">
              {t('overview.queueUpcomingConsults')}
            </p>
            <p className="text-lg font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] mt-1">
              {formatDigits(metrics.workQueues.upcomingConsultationsCount)}
            </p>
          </button>
          <button
            type="button"
            onClick={() => onOpenSection('tasks')}
            className="p-4 text-start hover:bg-[#F7F4EC] dark:hover:bg-[#162032] transition-colors cursor-pointer"
          >
            <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] truncate">
              {t('overview.queuePendingApprovals')}
            </p>
            <p className="text-lg font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] mt-1">
              {formatDigits(metrics.workQueues.pendingApprovalsCount)}
            </p>
          </button>
          <button
            type="button"
            onClick={() => onOpenSection('clients')}
            className="p-4 text-start hover:bg-[#F7F4EC] dark:hover:bg-[#162032] transition-colors cursor-pointer"
          >
            <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] truncate">
              {t('overview.queueOnboarding')}
            </p>
            <p className="text-lg font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] mt-1">
              {formatDigits(metrics.workQueues.onboardingInProgressCount)}
            </p>
          </button>
          <button
            type="button"
            onClick={() => onOpenSection('tasks')}
            className="p-4 text-start hover:bg-[#F7F4EC] dark:hover:bg-[#162032] transition-colors cursor-pointer"
          >
            <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] truncate">
              {t('overview.queueUnassigned')}
            </p>
            <p className="text-lg font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] mt-1">
              {formatDigits(
                metrics.workQueues.unassignedMattersCount +
                  metrics.workQueues.unassignedTasksCount,
              )}
            </p>
          </button>
        </div>
      </section>

      {/* Interactive Jalali Mini-Calendar + Day Agenda & Upcoming Hearings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <span>{t('overview.miniCalTitle')}</span>
            </h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={t('overview.prevMonthAria')}
                onClick={() => setMonthAnchorGregorian((prev) => stepJalaliMonthAnchor(prev, -1))}
                className="p-1.5 rounded-md border border-[#DFD9CB] dark:border-[#222E42] text-[#414E61] dark:text-[#CBD5E1] hover:bg-[#F7F4EC] dark:hover:bg-[#162032] cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />
              </button>
              <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6] px-2 min-w-[100px] text-center">
                {monthGrid.monthTitle}
              </span>
              <button
                type="button"
                aria-label={t('overview.nextMonthAria')}
                onClick={() => setMonthAnchorGregorian((prev) => stepJalaliMonthAnchor(prev, 1))}
                className="p-1.5 rounded-md border border-[#DFD9CB] dark:border-[#222E42] text-[#414E61] dark:text-[#CBD5E1] hover:bg-[#F7F4EC] dark:hover:bg-[#162032] cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {weekdayHeaders.map((dayName) => (
              <div
                key={dayName}
                className="text-[10px] font-medium text-[#526071] dark:text-[#9AA8BA] py-1 truncate"
              >
                {locale === 'en' ? dayName : dayName.slice(0, 2)}
              </div>
            ))}
            {Array.from({ length: monthGrid.leadingEmptyCells }).map((_, idx) => (
              <div key={`empty-${idx}`} />
            ))}
            {monthGrid.cells.map((cell) => {
              const act = activityMap.get(cell.gregorianDate);
              const isSelected = cell.gregorianDate === selectedDayGregorian;
              const hasAny =
                Boolean(act) &&
                (act!.eventsCount > 0 || act!.deadlinesCount > 0 || act!.tasksCount > 0);
              return (
                <button
                  key={cell.gregorianDate}
                  type="button"
                  onClick={() => setSelectedDayGregorian(cell.gregorianDate)}
                  className={`relative h-9 rounded-md text-xs tabular-nums flex flex-col items-center justify-center transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#0F172A] text-[#FDFCF9] dark:bg-[#EFEAE0] dark:text-[#090E17] font-semibold'
                      : cell.isToday
                        ? 'border border-[#8C6623] dark:border-[#D1AA63] text-[#0F172A] dark:text-[#D1AA63] font-semibold'
                        : 'text-[#334155] dark:text-[#CBD5E1] hover:bg-[#EFEAE0] dark:hover:bg-[#162032]'
                  }`}
                >
                  <span>{formatDigits(cell.jalaliDay)}</span>
                  {hasAny && (
                    <span className="flex items-center gap-0.5 mt-0.5">
                      {act!.eventsCount > 0 && (
                        <span
                          className={`h-0.5 w-2 rounded-[1px] ${
                            isSelected ? 'bg-[#FDFCF9] dark:bg-[#090E17]' : 'bg-[#14533C] dark:bg-[#6EE7B7]'
                          }`}
                        />
                      )}
                      {act!.deadlinesCount > 0 && (
                        <span
                          className={`h-0.5 w-2 rounded-[1px] ${
                            isSelected ? 'bg-[#FCA5A5] dark:bg-[#991B1B]' : 'bg-[#991B1B] dark:bg-[#F87171]'
                          }`}
                        />
                      )}
                      {act!.tasksCount > 0 && act!.eventsCount === 0 && act!.deadlinesCount === 0 && (
                        <span
                          className={`h-0.5 w-2 rounded-[1px] ${
                            isSelected ? 'bg-[#FDFCF9]/80 dark:bg-[#090E17]' : 'bg-[#8C6623] dark:bg-[#D1AA63]'
                          }`}
                        />
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('overview.dayAgendaTitle', { date: formatDigits(selectedDayParts.jalaliYmd) })}
              </span>
              <button
                type="button"
                onClick={() => {
                  setMonthAnchorGregorian(todayGregorian);
                  setSelectedDayGregorian(todayGregorian);
                }}
                className="text-[11px] font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
              >
                {t('overview.todayBtn')}
              </button>
            </div>
            {selectedDayEvents.length === 0 &&
            selectedDayDeadlines.length === 0 &&
            selectedDayTasks.length === 0 ? (
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA] py-1">
                {t('overview.dayAgendaEmpty')}
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42] text-xs">
                {selectedDayEvents.map((ev) => (
                  <div
                    key={ev.eventId}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <span className="truncate font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                      {ev.title}
                    </span>
                    <span className="font-mono text-[11px] text-[#14533C] dark:text-[#6EE7B7] shrink-0">
                      {formatDigits(ev.startTime)}
                    </span>
                  </div>
                ))}
                {selectedDayDeadlines.map((dl) => (
                  <div
                    key={dl.deadlineId}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <span className="truncate font-medium text-[#991B1B] dark:text-[#FCA5A5]">
                      {t('overview.deadlinePrefix', { title: dl.title })}
                    </span>
                    <span className="font-mono text-[11px] text-[#991B1B] dark:text-[#FCA5A5] shrink-0">
                      {dl.matterInternalRef}
                    </span>
                  </div>
                ))}
                {selectedDayTasks.map((task) => (
                  <div
                    key={task.taskId}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <span className="truncate text-[#334155] dark:text-[#CBD5E1]">
                      {t('overview.taskPrefix', { title: task.title })}
                    </span>
                    <StatusBadge tone="neutral" label={getTaskPriorityLabel(task.priority, locale)} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Upcoming Hearings & Deadlines */}
        <section className="lg:col-span-7 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-5">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <span>{t('overview.upcomingEventsTitle')}</span>
              </h3>
              <Button size="sm" variant="ghost" onClick={() => onOpenSection('calendar')}>
                {t('overview.fullCalendarBtn')}
              </Button>
            </div>
            {upcomingEvents.length === 0 ? (
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA] py-2">
                {t('overview.upcomingEventsEmpty')}
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {upcomingEvents.map((ev) => (
                  <div key={ev.eventId} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                        {ev.title}
                      </p>
                      <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-0.5 truncate">
                        {getCalendarEventKindLabel(ev.eventKind, locale)} · {ev.assignedLawyerName}
                        {ev.matterInternalRef ? ` · ${ev.matterInternalRef}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[#334155] dark:text-[#CBD5E1] shrink-0">
                      {formatDigits(ev.dateJalali)} · {formatDigits(ev.startTime)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-2">
                <Scale className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <span>{t('overview.openDeadlinesTitle')}</span>
              </h3>
              <Button size="sm" variant="ghost" onClick={() => onOpenSection('tasks')}>
                {t('overview.reviewDeadlinesBtn')}
              </Button>
            </div>
            {upcomingDeadlines.length === 0 ? (
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA] py-2">
                {t('overview.openDeadlinesEmpty')}
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {upcomingDeadlines.map((d) => (
                  <div key={d.deadlineId} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                        {d.title}
                      </p>
                      <p className="text-xs text-[#526071] dark:text-[#9AA8BA] truncate">
                        {d.matterInternalRef} · {getDeadlineSourceLabel(d.sourceType, locale)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                        {formatDigits(d.dueDateJalali)}
                      </span>
                      <StatusBadge
                        tone={d.isVerified ? 'success' : 'warning'}
                        label={
                          d.isVerified
                            ? t('overview.verifiedBadge')
                            : t('overview.needsVerificationBadge')
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Tasks + Client Follow-ups + Recent Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Daily & Overdue Tasks */}
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <span>{t('overview.dailyTasksTitle')}</span>
            </h3>
            <Button size="sm" variant="ghost" onClick={() => onOpenSection('tasks')}>
              {t('overview.allTasksBtn')}
            </Button>
          </div>
          {overdueTasks.length === 0 && todayTasks.length === 0 ? (
            <EmptyState
              title={t('overview.dailyTasksEmptyTitle')}
              description={t('overview.dailyTasksEmptyDesc')}
            />
          ) : (
            <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
              {overdueTasks.map((item) => (
                <div
                  key={item.taskId}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#991B1B] dark:text-[#FCA5A5] truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-0.5 truncate">
                      {t('overview.taskOverdueMeta', {
                        name: item.assigneeName,
                        date: formatDigits(item.dueDateJalali),
                      })}
                    </p>
                  </div>
                  <StatusBadge tone="danger" label={t('overview.overdueBadge')} />
                </div>
              ))}
              {todayTasks.map((item) => (
                <div
                  key={item.taskId}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-0.5 truncate">
                      {t('overview.taskTodayMeta', { name: item.assigneeName })}
                    </p>
                  </div>
                  <StatusBadge tone="info" label={getTaskPriorityLabel(item.priority, locale)} />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Client Follow-Up Reminders */}
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
              <span>{t('overview.followUpsTitle')}</span>
            </h3>
            <Button size="sm" variant="ghost" onClick={() => onOpenSection('clients')}>
              {t('overview.clientListBtn')}
            </Button>
          </div>
          {metrics.clients.followUps.length === 0 ? (
            <EmptyState
              title={t('overview.followUpsEmptyTitle')}
              description={t('overview.followUpsEmptyDesc')}
            />
          ) : (
            <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
              {metrics.clients.followUps.slice(0, 6).map((item) => (
                <div key={item.clientId} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                      {item.fullName}
                    </p>
                    <p className="text-xs text-[#526071] dark:text-[#9AA8BA] truncate">
                      {item.category}
                    </p>
                  </div>
                  <StatusBadge
                    tone={item.isDueTodayOrPast ? 'warning' : 'neutral'}
                    label={formatDigits(item.followUpDateJalali)}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Firm Activities */}
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <span>{t('overview.recentActivityTitle')}</span>
            </h3>
            <Button size="sm" variant="ghost" onClick={() => onOpenSection('reports')}>
              {t('overview.reportsBtn')}
            </Button>
          </div>
          {recentLogs.length === 0 ? (
            <EmptyState
              title={t('overview.recentActivityEmptyTitle')}
              description={t('overview.recentActivityEmptyDesc')}
            />
          ) : (
            <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
              {recentLogs.map((log) => (
                <div key={log.logId} className="py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] leading-relaxed">
                      {log.summary}
                    </p>
                    <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-0.5 font-mono">
                      {log.createdAt ? formatDateTime(log.createdAt.toDate()) : t('overview.justNow')}
                    </p>
                  </div>
                  <StatusBadge
                    tone={log.outcome === 'SUCCESS' ? 'success' : 'danger'}
                    label={
                      log.outcome === 'SUCCESS'
                        ? t('overview.outcomeSuccess')
                        : t('overview.outcomeBlocked')
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Permission-Gated Admin & Owner Oversight Panel */}
      {isAdminOrOwner && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <div>
              <p className="text-[11px] font-medium text-[#8C6623] dark:text-[#D1AA63]">
                {t('overview.oversightEyebrow')}
              </p>
              <h3 className="text-base font-bold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-2 mt-0.5">
                <ShieldCheck className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <span>{t('overview.oversightTitle')}</span>
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => onOpenSection('team')}>
                {t('overview.manageTeamBtn', { count: metrics.adminOversight.activeStaffCount })}
              </Button>
              <Button size="sm" variant="outline" onClick={() => onOpenSection('settings')}>
                {t('overview.settingsTestDataBtn')}
              </Button>
            </div>
          </div>

          <div
            className={`rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] grid grid-cols-1 sm:grid-cols-2 ${
              canReadFinance ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
            } divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42]`}
          >
            <button
              type="button"
              onClick={() => onOpenSection('intake')}
              className="text-start p-4 hover:bg-[#FDFCF9] dark:hover:bg-[#162032] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
                <span>{t('overview.pendingConflictsCard')}</span>
                <ShieldAlert className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                {formatDigits(metrics.adminOversight.pendingConflictsCount)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenSection('tasks')}
              className="text-start p-4 hover:bg-[#FDFCF9] dark:hover:bg-[#162032] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
                <span>{t('overview.unverifiedDeadlinesCard')}</span>
                <Scale className="h-4 w-4 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                {formatDigits(metrics.adminOversight.unverifiedDeadlinesCount)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenSection('ai-assistant')}
              className="text-start p-4 hover:bg-[#FDFCF9] dark:hover:bg-[#162032] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
                <span>{t('overview.openAiDraftsCard')}</span>
                <CheckSquare className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                {formatDigits(metrics.adminOversight.pendingAiDraftsCount)}
              </p>
            </button>

            {canReadFinance && (
              <button
                type="button"
                onClick={() => onOpenSection('finance')}
                className="text-start p-4 hover:bg-[#FDFCF9] dark:hover:bg-[#162032] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
                  <span>{t('overview.openReceivablesCard')}</span>
                  <CreditCard className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                </div>
                <p className="mt-1.5 text-sm font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] truncate">
                  {formatMoney(metrics.finance.openReceivables, currencyUnit)}
                </p>
                <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-0.5 tabular-nums">
                  {t('overview.totalExpensesInline', {
                    amount: formatMoney(metrics.finance.totalExpenses, currencyUnit),
                  })}
                </p>
              </button>
            )}
          </div>

          {/* Staff Caseload Distribution */}
          <div>
            <h4 className="text-xs font-medium text-[#526071] dark:text-[#9AA8BA] mb-3">
              {t('overview.workloadHeading')}
            </h4>
            {metrics.adminOversight.lawyerWorkload.length === 0 ? (
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                {t('overview.workloadEmpty')}
              </p>
            ) : (
              <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] border-t border-[#DFD9CB] dark:border-[#222E42]">
                {metrics.adminOversight.lawyerWorkload.map((member) => (
                  <div
                    key={member.uid}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6] truncate">
                        {member.displayName}
                      </p>
                      <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA] mt-0.5 tabular-nums">
                        {t('overview.workloadMeta', {
                          matters: member.activeMattersCount,
                          tasks: member.openTasksCount,
                        })}
                      </p>
                    </div>
                    {member.overdueTasksCount > 0 ? (
                      <StatusBadge
                        tone="danger"
                        label={t('overview.workloadOverdueBadge', { count: member.overdueTasksCount })}
                      />
                    ) : (
                      <StatusBadge tone="success" label={t('overview.workloadBalancedBadge')} />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function PortalWorkspaceOverview({ onOpenSection }: OverviewNavigationProps) {
  const { locale, t, formatDigits } = useI18n();
  const { loadingMatters, matters } = useFirmMatters(null, 'portal');
  const { loading: loadingSchedule, deadlines, calendarEvents } = useFirmSchedule('portal');
  const { invoices } = useFirmFinance('portal');
  const todayGregorian = useMemo(() => getTodayTehranGregorianYmd(), []);

  const upcomingEvents = useMemo(
    () =>
      calendarEvents.filter(
        (e) => e.status === 'SCHEDULED' && e.dateGregorian >= todayGregorian,
      ),
    [calendarEvents, todayGregorian],
  );
  const openDeadlines = useMemo(
    () => deadlines.filter((d) => d.status === 'OPEN'),
    [deadlines],
  );
  const openInvoicesCount = useMemo(
    () =>
      invoices.filter(
        (inv) => inv.status === 'ISSUED' || inv.status === 'PARTIALLY_PAID' || inv.status === 'OVERDUE',
      ).length,
    [invoices],
  );

  if (loadingMatters && loadingSchedule) {
    return <LoadingState label={t('overview.portal.loading')} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42]">
        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
            <span>{t('overview.portal.kpiMatters')}</span>
            <FolderKanban className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
            {formatDigits(matters.length)}
          </p>
          <button
            type="button"
            onClick={() => onOpenSection('portal-matters')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
          >
            <span>{t('overview.portal.viewMatters')}</span>
            <ArrowUpLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-90" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
            <span>{t('overview.portal.kpiUpcoming')}</span>
            <Calendar className="h-4 w-4 text-[#1E3A5F] dark:text-[#93B4E8]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
            {formatDigits(upcomingEvents.length)}
          </p>
          <button
            type="button"
            onClick={() => onOpenSection('portal-appointments')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
          >
            <span>{t('overview.portal.viewMeetings')}</span>
            <ArrowUpLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-90" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
            <span>{t('overview.portal.kpiDeadlines')}</span>
            <Clock className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
            {formatDigits(openDeadlines.length)}
          </p>
          <button
            type="button"
            onClick={() => onOpenSection('portal-appointments')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
          >
            <span>{t('overview.portal.viewDeadlines')}</span>
            <ArrowUpLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-90" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#526071] dark:text-[#9AA8BA]">
            <span>{t('overview.portal.kpiInvoices')}</span>
            <CreditCard className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
            {formatDigits(openInvoicesCount)}
          </p>
          <button
            type="button"
            onClick={() => onOpenSection('portal-invoices')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
          >
            <span>{t('overview.portal.viewInvoices')}</span>
            <ArrowUpLeft className="h-3.5 w-3.5 rtl:rotate-0 ltr:rotate-90" aria-hidden="true" />
          </button>
        </div>
      </div>

      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
        <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-4 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
          {t('overview.portal.mattersCardTitle')}
        </h2>
        {matters.length === 0 ? (
          <EmptyState
            title={t('overview.portal.mattersEmptyTitle')}
            description={t('overview.portal.mattersEmptyDesc')}
          />
        ) : (
          <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
            {matters.map((m) => (
              <div key={m.matterId} className="py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">{m.title}</p>
                    <TestDataBadge id={m.matterId} />
                  </div>
                  <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-0.5">
                    {t('overview.portal.matterMeta', {
                      ref: m.internalRef,
                      lawyer: m.leadLawyerName,
                    })}
                  </p>
                </div>
                <StatusBadge tone="info" label={getMatterStatusLabel(m.status, locale)} />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function WorkspaceOverviewSection({
  mode,
  onOpenSection,
  onQuickAction,
}: {
  mode: 'workspace' | 'portal';
  onOpenSection: (sectionId: string) => void;
  onQuickAction?: (action: DashboardQuickAction) => void;
}) {
  if (mode === 'portal') {
    return <PortalWorkspaceOverview onOpenSection={onOpenSection} />;
  }
  return <StaffWorkspaceOverview onOpenSection={onOpenSection} onQuickAction={onQuickAction} />;
}
