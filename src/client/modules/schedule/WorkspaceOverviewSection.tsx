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
import { hasPermission, ROLE_LABELS_FA } from '../../../shared/auth/roles.ts';
import {
  buildCalendarActivityMap,
  computeDashboardMetrics,
} from '../../../shared/dashboard/dashboardMetrics.ts';
import { formatMoney } from '../../../shared/localization/currency.ts';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  formatJalaliWeekday,
  toPersianDigits,
} from '../../../shared/localization/jalali.ts';
import { MATTER_STATUS_LABELS_FA } from '../../../shared/matters/matterTypes.ts';
import {
  JALALI_WEEKDAY_HEADERS_FA,
  buildJalaliMonthGrid,
  getJalaliPartsFromGregorian,
  getTodayTehranGregorianYmd,
  isTaskOverdue,
  stepJalaliMonthAnchor,
} from '../../../shared/schedule/deadlineCalculator.ts';
import {
  CALENDAR_EVENT_KIND_LABELS_FA,
  DEADLINE_SOURCE_LABELS_FA,
  TASK_PRIORITY_LABELS_FA,
} from '../../../shared/schedule/scheduleTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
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
  const { loadingMatters, matters, error: mattersError } = useFirmMatters(null, 'staff');
  const {
    loading: loadingSchedule,
    tasks,
    deadlines,
    calendarEvents,
    error: scheduleError,
  } = useFirmSchedule('staff');
  const { clients, conflictChecks, consultations, error: crmError } = useFirmCrm();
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
    ],
  );

  const monthGrid = useMemo(
    () => buildJalaliMonthGrid(monthAnchorGregorian, todayGregorian),
    [monthAnchorGregorian, todayGregorian],
  );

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
    return <LoadingState label="در حال آماده‌سازی میز کار و شاخص‌های زنده موسسه..." />;
  }

  const todayJalaliDisplay = `${formatJalaliWeekday(new Date())}، ${formatJalaliDate(new Date())}`;
  const roleNames = roles.map((r) => ROLE_LABELS_FA[r] ?? r).join(' · ');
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
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
              <span>{todayJalaliDisplay}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#8C6623] dark:text-[#D1AA63] font-medium">
                {activeFirm?.name ?? 'موسسه حقوقی'}
              </span>
              {roleNames && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{roleNames}</span>
                </>
              )}
            </div>
            <h2 className="text-xl font-bold text-[#0F172A] dark:text-[#F4EFE6] mt-1.5">
              خوش آمدید، {profile?.displayName ?? activeMembership?.memberDisplayName ?? 'همکار گرامی'}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              نمای یکپارچه پرونده‌ها، مهلت‌های قانونی و وضعیت امور موسسه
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
                موکل جدید
              </Button>
            )}
            {canCreateMatter && (
              <Button
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => triggerQuick('matter', 'matters')}
              >
                تشکیل پرونده
              </Button>
            )}
            {canCreateEvent && (
              <Button
                size="sm"
                variant="outline"
                icon={<Calendar className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => triggerQuick('event', 'calendar')}
              >
                ثبت جلسه
              </Button>
            )}
            {canCreateTask && (
              <Button
                size="sm"
                variant="outline"
                icon={<CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => triggerQuick('task', 'tasks')}
              >
                ثبت وظیفه
              </Button>
            )}
          </div>
        </div>

        {/* Critical Alerts Strip */}
        {hasAnyCriticalAlert && (
          <div className="mt-5 pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] inline-flex items-center gap-1.5">
              <BellRing className="h-3.5 w-3.5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              نیازمند توجه:
            </span>
            {metrics.tasks.overdueCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('tasks')}
                className="px-2.5 py-1 rounded-sm border border-[#F5C6C6] dark:border-[#7F1D1D] text-xs font-medium bg-[#FDF2F2] text-[#991B1B] dark:bg-[#281214] dark:text-[#FCA5A5] hover:opacity-85 cursor-pointer"
              >
                {toPersianDigits(metrics.tasks.overdueCount)} وظیفه معوق
              </button>
            )}
            {metrics.deadlines.unverifiedOpenCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('tasks')}
                className="px-2.5 py-1 rounded-sm border border-[#E6D5B0] dark:border-[#6E5322] text-xs font-medium bg-[#FAF3E4] text-[#7D5A1D] dark:bg-[#241B0D] dark:text-[#E5C17A] hover:opacity-85 cursor-pointer"
              >
                {toPersianDigits(metrics.deadlines.unverifiedOpenCount)} مهلت در انتظار تایید
              </button>
            )}
            {metrics.adminOversight.pendingConflictsCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('intake')}
                className="px-2.5 py-1 rounded-sm border border-[#C7D2E5] dark:border-[#2B3E5E] text-xs font-medium bg-[#EEF2F7] text-[#1E3A5F] dark:bg-[#131E31] dark:text-[#93B4E8] hover:opacity-85 cursor-pointer"
              >
                {toPersianDigits(metrics.adminOversight.pendingConflictsCount)} پایش تعارض منافع
              </button>
            )}
            {canReadFinance && metrics.finance.overdueInvoicesCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('finance')}
                className="px-2.5 py-1 rounded-sm border border-[#F5C6C6] dark:border-[#7F1D1D] text-xs font-medium bg-[#FDF2F2] text-[#991B1B] dark:bg-[#281214] dark:text-[#FCA5A5] hover:opacity-85 cursor-pointer"
              >
                {toPersianDigits(metrics.finance.overdueInvoicesCount)} صورتحساب سررسیدگذشته
              </button>
            )}
            {unreadNotifications > 0 && (
              <button
                type="button"
                onClick={() => onOpenSection('communication')}
                className="px-2.5 py-1 rounded-sm border border-[#BFE0D0] dark:border-[#1E543D] text-xs font-medium bg-[#ECF7F2] text-[#14533C] dark:bg-[#0D261D] dark:text-[#6EE7B7] hover:opacity-85 cursor-pointer"
              >
                {toPersianDigits(unreadNotifications)} اعلان جدید
              </button>
            )}
          </div>
        )}
      </section>

      {/* Serene Horizontal Hairline KPI Strip */}
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42]">
        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>پرونده‌های فعال</span>
            <Briefcase className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
              {toPersianDigits(metrics.matters.active)}
              <span className="text-xs font-normal text-[#64748B] dark:text-[#94A3B8] ms-1.5">
                از {toPersianDigits(metrics.matters.total)}
              </span>
            </p>
            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1 tabular-nums">
              {toPersianDigits(metrics.matters.urgentOrHigh)} فوری ·{' '}
              {toPersianDigits(metrics.matters.closedOrArchived)} مختومه
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenSection('matters')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
          >
            <span>مدیریت پرونده‌ها</span>
            <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>موکلین و پذیرش</span>
            <Users className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
              {toPersianDigits(metrics.clients.total)}
              <span className="text-xs font-normal text-[#14533C] dark:text-[#6EE7B7] ms-1.5">
                ({toPersianDigits(metrics.clients.active)} رسمی)
              </span>
            </p>
            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1 tabular-nums">
              {toPersianDigits(metrics.clients.onboardingOrPending)} در پذیرش ·{' '}
              {toPersianDigits(metrics.clients.followUps.length)} پیگیری
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenSection('clients')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
          >
            <span>پرونده موکلین</span>
            <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>وظایف و مهلت‌ها</span>
            <Scale className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          </div>
          <div>
            <p className="text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
              {toPersianDigits(metrics.tasks.totalOpen)}
              {metrics.tasks.overdueCount > 0 && (
                <span className="text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5] ms-1.5">
                  ({toPersianDigits(metrics.tasks.overdueCount)} معوق)
                </span>
              )}
            </p>
            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1 tabular-nums">
              {toPersianDigits(metrics.tasks.todayCount)} امروز ·{' '}
              {toPersianDigits(metrics.deadlines.openCount)} مهلت باز
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenSection('tasks')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
          >
            <span>وظایف و مهلت‌ها</span>
            <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {canReadFinance ? (
          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
              <span>خلاصه مالی موسسه</span>
              <CreditCard className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
            </div>
            <div>
              <p className="text-lg font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] truncate">
                {formatMoney(metrics.finance.totalCollected, currencyUnit)}
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1 tabular-nums">
                مطالبات باز: {formatMoney(metrics.finance.openReceivables, currencyUnit)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('finance')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
            >
              <span>صورتحساب و دفترکل</span>
              <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
              <span>جلسات و مشاوره‌ها</span>
              <Calendar className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
            </div>
            <div>
              <p className="text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                {toPersianDigits(metrics.calendar.upcomingCount)}
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1 tabular-nums">
                {toPersianDigits(metrics.calendar.todayEventsCount)} امروز ·{' '}
                {toPersianDigits(scheduledConsultationsCount)} مشاوره
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenSection('calendar')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer self-start"
            >
              <span>تقویم جلالی</span>
              <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Interactive Jalali Mini-Calendar + Day Agenda & Upcoming Hearings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <span>تقویم ماهانه جلالی</span>
            </h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="ماه قبل"
                onClick={() => setMonthAnchorGregorian((prev) => stepJalaliMonthAnchor(prev, -1))}
                className="p-1.5 rounded-md border border-[#DFD9CB] dark:border-[#222E42] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F7F4EC] dark:hover:bg-[#162032] cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6] px-2 min-w-[100px] text-center">
                {monthGrid.monthTitleFa}
              </span>
              <button
                type="button"
                aria-label="ماه بعد"
                onClick={() => setMonthAnchorGregorian((prev) => stepJalaliMonthAnchor(prev, 1))}
                className="p-1.5 rounded-md border border-[#DFD9CB] dark:border-[#222E42] text-[#475569] dark:text-[#CBD5E1] hover:bg-[#F7F4EC] dark:hover:bg-[#162032] cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {JALALI_WEEKDAY_HEADERS_FA.map((dayName) => (
              <div
                key={dayName}
                className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8] py-1 truncate"
              >
                {dayName.slice(0, 2)}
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
                  <span>{toPersianDigits(cell.jalaliDay)}</span>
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
                برنامه روز {toPersianDigits(selectedDayParts.jalaliYmd)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setMonthAnchorGregorian(todayGregorian);
                  setSelectedDayGregorian(todayGregorian);
                }}
                className="text-[11px] font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
              >
                امروز
              </button>
            </div>
            {selectedDayEvents.length === 0 &&
            selectedDayDeadlines.length === 0 &&
            selectedDayTasks.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-1">
                برای این روز جلسه، مهلت یا وظیفه‌ای ثبت نشده است.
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
                      {toPersianDigits(ev.startTime)}
                    </span>
                  </div>
                ))}
                {selectedDayDeadlines.map((dl) => (
                  <div
                    key={dl.deadlineId}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <span className="truncate font-medium text-[#991B1B] dark:text-[#FCA5A5]">
                      مهلت: {dl.title}
                    </span>
                    <span className="font-mono text-[11px] text-[#991B1B] dark:text-[#FCA5A5] shrink-0">
                      {dl.matterInternalRef}
                    </span>
                  </div>
                ))}
                {selectedDayTasks.map((t) => (
                  <div
                    key={t.taskId}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <span className="truncate text-[#334155] dark:text-[#CBD5E1]">
                      وظیفه: {t.title}
                    </span>
                    <StatusBadge tone="neutral" label={TASK_PRIORITY_LABELS_FA[t.priority]} />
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
                <span>جلسات دادگاه و رویدادهای پیش‌رو</span>
              </h3>
              <Button size="sm" variant="ghost" onClick={() => onOpenSection('calendar')}>
                تقویم کامل
              </Button>
            </div>
            {upcomingEvents.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-2">
                جلسه یا رویداد آینده‌ای در تقویم موسسه ثبت نشده است.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {upcomingEvents.map((ev) => (
                  <div key={ev.eventId} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                        {ev.title}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 truncate">
                        {CALENDAR_EVENT_KIND_LABELS_FA[ev.eventKind]} · {ev.assignedLawyerName}
                        {ev.matterInternalRef ? ` · ${ev.matterInternalRef}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[#334155] dark:text-[#CBD5E1] shrink-0">
                      {toPersianDigits(ev.dateJalali)} · {toPersianDigits(ev.startTime)}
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
                <span>مهلت‌های قانونی باز</span>
              </h3>
              <Button size="sm" variant="ghost" onClick={() => onOpenSection('tasks')}>
                بررسی مهلت‌ها
              </Button>
            </div>
            {upcomingDeadlines.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-2">
                مهلت قانونی بازی برای پرونده‌ها ثبت نشده است.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {upcomingDeadlines.map((d) => (
                  <div key={d.deadlineId} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                        {d.title}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">
                        {d.matterInternalRef} · {DEADLINE_SOURCE_LABELS_FA[d.sourceType]}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                        {toPersianDigits(d.dueDateJalali)}
                      </span>
                      <StatusBadge
                        tone={d.isVerified ? 'success' : 'warning'}
                        label={d.isVerified ? 'تاییدشده' : 'نیازمند تایید'}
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
              <span>وظایف امروز و معوق</span>
            </h3>
            <Button size="sm" variant="ghost" onClick={() => onOpenSection('tasks')}>
              همه وظایف
            </Button>
          </div>
          {overdueTasks.length === 0 && todayTasks.length === 0 ? (
            <EmptyState
              title="وظیفه فوری امروز یا معوقه وجود ندارد"
              description="تمام وظایف پیگیری زمان‌بندی‌شده انجام شده یا در روزهای آینده قرار دارند."
            />
          ) : (
            <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
              {overdueTasks.map((t) => (
                <div
                  key={t.taskId}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#991B1B] dark:text-[#FCA5A5] truncate">
                      {t.title}
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5 truncate">
                      {t.assigneeName} · سررسید: {toPersianDigits(t.dueDateJalali)}
                    </p>
                  </div>
                  <StatusBadge tone="danger" label="معوق" />
                </div>
              ))}
              {todayTasks.map((t) => (
                <div
                  key={t.taskId}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                      {t.title}
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5 truncate">
                      {t.assigneeName} · امروز
                    </p>
                  </div>
                  <StatusBadge tone="info" label={TASK_PRIORITY_LABELS_FA[t.priority]} />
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
              <span>یادآور پیگیری موکلین</span>
            </h3>
            <Button size="sm" variant="ghost" onClick={() => onOpenSection('clients')}>
              فهرست موکلین
            </Button>
          </div>
          {metrics.clients.followUps.length === 0 ? (
            <EmptyState
              title="تاریخ پیگیری تنظیم نشده است"
              description="با تعیین «تاریخ پیگیری بعدی» در پرونده موکلین، یادآورها اینجا نمایش داده می‌شوند."
            />
          ) : (
            <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
              {metrics.clients.followUps.slice(0, 6).map((item) => (
                <div key={item.clientId} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                      {item.fullName}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate">
                      {item.category}
                    </p>
                  </div>
                  <StatusBadge
                    tone={item.isDueTodayOrPast ? 'warning' : 'neutral'}
                    label={toPersianDigits(item.followUpDateJalali)}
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
              <span>آخرین فعالیت‌های موسسه</span>
            </h3>
            <Button size="sm" variant="ghost" onClick={() => onOpenSection('reports')}>
              گزارش‌ها
            </Button>
          </div>
          {recentLogs.length === 0 ? (
            <EmptyState
              title="رویدادی در ممیزی ثبت نشده است"
              description="با ثبت موکل، پرونده، سند یا رویداد، گزارش فعالیت‌ها به‌صورت خودکار ثبت می‌شود."
            />
          ) : (
            <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
              {recentLogs.map((log) => (
                <div key={log.logId} className="py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] leading-relaxed">
                      {log.summary}
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5 font-mono">
                      {log.createdAt ? formatJalaliDateTime(log.createdAt.toDate()) : 'اکنون'}
                    </p>
                  </div>
                  <StatusBadge
                    tone={log.outcome === 'SUCCESS' ? 'success' : 'danger'}
                    label={log.outcome === 'SUCCESS' ? 'ثبت شد' : 'مسدود'}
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
                مدیریت و نظارت موسسه
              </p>
              <h3 className="text-base font-bold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-2 mt-0.5">
                <ShieldCheck className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <span>پنل نظارت مدیر موسسه</span>
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => onOpenSection('team')}>
                مدیریت تیم ({toPersianDigits(metrics.adminOversight.activeStaffCount)})
              </Button>
              <Button size="sm" variant="outline" onClick={() => onOpenSection('settings')}>
                تنظیمات و داده‌های آزمایشی
              </Button>
            </div>
          </div>

          <div
            className={`rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] grid grid-cols-1 sm:grid-cols-2 ${
              canReadFinance ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
            } divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42]`}
          >
            <button
              type="button"
              onClick={() => onOpenSection('intake')}
              className="text-start p-4 hover:bg-[#FDFCF9] dark:hover:bg-[#162032] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
                <span>پایش تعارض در انتظار</span>
                <ShieldAlert className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                {toPersianDigits(metrics.adminOversight.pendingConflictsCount)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenSection('tasks')}
              className="text-start p-4 hover:bg-[#FDFCF9] dark:hover:bg-[#162032] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
                <span>مهلت‌های تاییدنشده</span>
                <Scale className="h-4 w-4 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                {toPersianDigits(metrics.adminOversight.unverifiedDeadlinesCount)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenSection('ai-assistant')}
              className="text-start p-4 hover:bg-[#FDFCF9] dark:hover:bg-[#162032] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
                <span>پیش‌نویس هوشمند باز</span>
                <CheckSquare className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
                {toPersianDigits(metrics.adminOversight.pendingAiDraftsCount)}
              </p>
            </button>

            {canReadFinance && (
              <button
                type="button"
                onClick={() => onOpenSection('finance')}
                className="text-start p-4 hover:bg-[#FDFCF9] dark:hover:bg-[#162032] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <span>هزینه‌ها و مطالبات باز</span>
                  <CreditCard className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                </div>
                <p className="mt-1.5 text-sm font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6] truncate">
                  {formatMoney(metrics.finance.openReceivables, currencyUnit)}
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5 tabular-nums">
                  کل هزینه: {formatMoney(metrics.finance.totalExpenses, currencyUnit)}
                </p>
              </button>
            )}
          </div>

          {/* Staff Caseload Distribution */}
          <div>
            <h4 className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-3">
              توزیع بار کاری پرونده‌ها و وظایف در میان همکاران
            </h4>
            {metrics.adminOversight.lawyerWorkload.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                همکار فعالی در فهرست اعضای موسسه ثبت نشده است.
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
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5 tabular-nums">
                        {toPersianDigits(member.activeMattersCount)} پرونده فعال ·{' '}
                        {toPersianDigits(member.openTasksCount)} وظیفه باز
                      </p>
                    </div>
                    {member.overdueTasksCount > 0 ? (
                      <StatusBadge
                        tone="danger"
                        label={`${toPersianDigits(member.overdueTasksCount)} معوق`}
                      />
                    ) : (
                      <StatusBadge tone="success" label="متعادل" />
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
    return <LoadingState label="در حال دریافت خلاصه پورتال موکل..." />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42]">
        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>پرونده‌های مجاز من</span>
            <FolderKanban className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
            {toPersianDigits(matters.length)}
          </p>
          <button
            type="button"
            onClick={() => onOpenSection('portal-matters')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
          >
            <span>مشاهده پرونده‌ها</span>
            <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>جلسات پیش‌رو</span>
            <Calendar className="h-4 w-4 text-[#1E3A5F] dark:text-[#93B4E8]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
            {toPersianDigits(upcomingEvents.length)}
          </p>
          <button
            type="button"
            onClick={() => onOpenSection('portal-appointments')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
          >
            <span>مشاهده جلسات</span>
            <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>موعدهای باز</span>
            <Clock className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
            {toPersianDigits(openDeadlines.length)}
          </p>
          <button
            type="button"
            onClick={() => onOpenSection('portal-appointments')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
          >
            <span>جزئیات موعدها</span>
            <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>صورتحساب‌های باز</span>
            <CreditCard className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A] dark:text-[#F4EFE6]">
            {toPersianDigits(openInvoicesCount)}
          </p>
          <button
            type="button"
            onClick={() => onOpenSection('portal-invoices')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#8C6623] dark:text-[#D1AA63] hover:underline cursor-pointer"
          >
            <span>مشاهده و پرداخت</span>
            <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
        <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] pb-4 mb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
          آخرین وضعیت پرونده‌های شما
        </h2>
        {matters.length === 0 ? (
          <EmptyState
            title="پرونده فعالی برای حساب شما متصل نشده است"
            description="پس از تایید وکیل مسئول و فعال‌سازی نمایش در پورتال موکل، اطلاعات پرونده اینجا ظاهر می‌شود."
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
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    کد: <span className="font-mono">{m.internalRef}</span> · وکیل مسئول: {m.leadLawyerName}
                  </p>
                </div>
                <StatusBadge tone="info" label={MATTER_STATUS_LABELS_FA[m.status]} />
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
