import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { hasPermission, isStaffRoleList } from '../../../shared/auth/roles.ts';
import { localizeErrorMessage, type TranslationKey } from '../../../shared/localization/i18n.ts';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import {
  buildJalaliMonthGrid,
  detectScheduleConflicts,
  getJalaliPartsFromGregorian,
  getJalaliWeekdayHeaders,
  getTodayTehranGregorianYmd,
  isNonWorkingOrHoliday,
  stepJalaliMonthAnchor,
  type ScheduledSlotItem,
} from '../../../shared/schedule/deadlineCalculator.ts';
import {
  CALENDAR_EVENT_KINDS,
  createCalendarEventSchema,
  getCalendarEventKindLabel,
  getCalendarEventStatusLabel,
  type CalendarEventKind,
  type CalendarEventStatus,
} from '../../../shared/schedule/scheduleTypes.ts';
import { getFirstZodErrorMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import type { ConsultationDoc } from '../crm/crmService.ts';
import { useFirmCrm } from '../crm/useFirmCrm.ts';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import {
  createCalendarEvent,
  updateCalendarEventStatus,
  type CalendarEventDoc,
} from './scheduleService.ts';
import { useFirmSchedule } from './useFirmSchedule.ts';

function consultationToTehranSlot(
  c: ConsultationDoc,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): ScheduledSlotItem | null {
  if (c.status === 'CANCELLED' || c.status === 'NO_SHOW') return null;
  const startDate = new Date(c.scheduledAtIso);
  if (Number.isNaN(startDate.getTime())) return null;

  const endDate = new Date(startDate.getTime() + c.durationMinutes * 60_000);
  const gDate = getTodayTehranGregorianYmd(startDate);
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  return {
    id: c.consultationId,
    title: t('schedule.cal.consultPrefix', { name: c.clientName }),
    assignedLawyerUid: c.assignedLawyerUid,
    dateGregorian: gDate,
    startTime: timeFmt.format(startDate),
    endTime: timeFmt.format(endDate),
    kindLabel: t('schedule.cal.consultKindLabel'),
  };
}

function eventStatusTone(status: CalendarEventStatus): StatusTone {
  if (status === 'COMPLETED') return 'success';
  if (status === 'CANCELLED') return 'danger';
  if (status === 'RESCHEDULED') return 'warning';
  return 'info';
}

export function CalendarSection({
  autoOpenCreateSignal,
}: {
  autoOpenCreateSignal?: number;
} = {}) {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { locale, t, formatDigits } = useI18n();
  const { holidays, practiceConfig, consultations } = useFirmCrm();
  const { matters } = useFirmMatters(null, 'staff');
  const { loading, calendarEvents, deadlines, tasks } = useFirmSchedule('staff');
  const { notify } = useToast();

  const todayGregorian = useMemo(() => getTodayTehranGregorianYmd(), []);
  const [monthAnchorGregorian, setMonthAnchorGregorian] = useState(() => todayGregorian);
  const [selectedDayGregorian, setSelectedDayGregorian] = useState(() => todayGregorian);
  const [lawyerFilterUid, setLawyerFilterUid] = useState<string>('ALL');

  // Create Calendar Event Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [evMatterId, setEvMatterId] = useState('');
  const [evKind, setEvKind] = useState<CalendarEventKind>('COURT_HEARING');
  const [evTitle, setEvTitle] = useState('');
  const [evLocation, setEvLocation] = useState('');
  const [evNotes, setEvNotes] = useState('');
  const [evDateGregorian, setEvDateGregorian] = useState(() => todayGregorian);
  const [evStartTime, setEvStartTime] = useState('09:30');
  const [evEndTime, setEvEndTime] = useState('10:30');
  const [evLawyerUid, setEvLawyerUid] = useState('');
  const [evClientVisible, setEvClientVisible] = useState(false);

  const staffMembers = useMemo(
    () => firmMemberships.filter((m) => m.status === 'ACTIVE' && isStaffRoleList(m.roles)),
    [firmMemberships],
  );

  const monthGrid = useMemo(
    () => buildJalaliMonthGrid(monthAnchorGregorian, todayGregorian, locale),
    [monthAnchorGregorian, todayGregorian, locale],
  );

  const weekdayHeaders = useMemo(() => getJalaliWeekdayHeaders(locale), [locale]);

  const consultationSlots = useMemo(() => {
    const slots: ScheduledSlotItem[] = [];
    for (const c of consultations) {
      const slot = consultationToTehranSlot(c, t);
      if (slot) slots.push(slot);
    }
    return slots;
  }, [consultations, t]);

  const allConflictSlots = useMemo<ScheduledSlotItem[]>(() => {
    const eventSlots: ScheduledSlotItem[] = calendarEvents
      .filter((e) => e.status === 'SCHEDULED' || e.status === 'RESCHEDULED')
      .map((e) => ({
        id: e.eventId,
        title: e.title,
        assignedLawyerUid: e.assignedLawyerUid,
        dateGregorian: e.dateGregorian,
        startTime: e.startTime,
        endTime: e.endTime,
        kindLabel: getCalendarEventKindLabel(e.eventKind, locale),
      }));
    return [...eventSlots, ...consultationSlots];
  }, [calendarEvents, consultationSlots, locale]);

  const liveConflicts = useMemo(() => {
    const cleanDate = toLatinDigits(evDateGregorian.trim());
    const cleanStart = toLatinDigits(evStartTime.trim());
    const cleanEnd = toLatinDigits(evEndTime.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return null;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(cleanStart)) return null;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(cleanEnd) || cleanEnd <= cleanStart) return null;

    return detectScheduleConflicts({
      assignedLawyerUid: evLawyerUid || user?.uid || '',
      dateGregorian: cleanDate,
      startTime: cleanStart,
      endTime: cleanEnd,
      existingSlots: allConflictSlots,
      holidays,
      workingDays: practiceConfig?.workingDays,
      locale,
    });
  }, [
    evDateGregorian,
    evStartTime,
    evEndTime,
    evLawyerUid,
    user?.uid,
    allConflictSlots,
    holidays,
    practiceConfig?.workingDays,
    locale,
  ]);

  const { requestDelete, DeleteConfirmModal } = useTrashableDelete();

  useEffect(() => {
    if (
      autoOpenCreateSignal &&
      autoOpenCreateSignal > 0 &&
      user &&
      activeFirm &&
      activeMembership &&
      hasPermission(activeMembership.roles, 'calendar.write')
    ) {
      setEvDateGregorian(selectedDayGregorian);
      setEvLawyerUid(user.uid);
      setEvMatterId(matters[0]?.matterId ?? '');
      setEvKind('COURT_HEARING');
      setEvTitle('');
      setEvLocation('');
      setEvNotes('');
      setEvStartTime('09:30');
      setEvEndTime('10:30');
      setEvClientVisible(false);
      setModalOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenCreateSignal]);

  const canWriteCalendar = hasPermission(activeMembership?.roles ?? [], 'calendar.write');

  const visibleEvents = useMemo(
    () =>
      calendarEvents.filter(
        (ev) => lawyerFilterUid === 'ALL' || ev.assignedLawyerUid === lawyerFilterUid,
      ),
    [calendarEvents, lawyerFilterUid],
  );

  const visibleConsultations = useMemo(
    () =>
      consultationSlots.filter(
        (c) => lawyerFilterUid === 'ALL' || c.assignedLawyerUid === lawyerFilterUid,
      ),
    [consultationSlots, lawyerFilterUid],
  );

  const selectedDayParts = useMemo(
    () => getJalaliPartsFromGregorian(selectedDayGregorian),
    [selectedDayGregorian],
  );

  const selectedDayHoliday = useMemo(
    () => isNonWorkingOrHoliday(selectedDayGregorian, holidays, practiceConfig?.workingDays, locale),
    [selectedDayGregorian, holidays, practiceConfig?.workingDays, locale],
  );

  const dayEvents = useMemo(
    () => visibleEvents.filter((e) => e.dateGregorian === selectedDayGregorian),
    [visibleEvents, selectedDayGregorian],
  );
  const dayConsultations = useMemo(
    () => visibleConsultations.filter((c) => c.dateGregorian === selectedDayGregorian),
    [visibleConsultations, selectedDayGregorian],
  );
  const dayDeadlines = useMemo(
    () => deadlines.filter((d) => d.dueDateGregorian === selectedDayGregorian && d.status === 'OPEN'),
    [deadlines, selectedDayGregorian],
  );
  const dayTasks = useMemo(
    () => tasks.filter((t) => t.dueDateGregorian === selectedDayGregorian && t.status !== 'DONE'),
    [tasks, selectedDayGregorian],
  );

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const handleOpenCreateModal = () => {
    setEvDateGregorian(selectedDayGregorian);
    setEvLawyerUid(user.uid);
    setEvMatterId(matters[0]?.matterId ?? '');
    setEvKind('COURT_HEARING');
    setEvTitle('');
    setEvLocation('');
    setEvNotes('');
    setEvStartTime('09:30');
    setEvEndTime('10:30');
    setEvClientVisible(false);
    setModalOpen(true);
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const assignedMember =
      staffMembers.find((m) => m.uid === (evLawyerUid || user.uid)) ?? activeMembership;

    const parsed = createCalendarEventSchema.safeParse({
      matterId: evMatterId || undefined,
      eventKind: evKind,
      title: evTitle,
      location: evLocation || undefined,
      notes: evNotes || undefined,
      dateGregorian: toLatinDigits(evDateGregorian.trim()),
      startTime: toLatinDigits(evStartTime.trim()),
      endTime: toLatinDigits(evEndTime.trim()),
      assignedLawyerUid: assignedMember.uid,
      assignedLawyerName: assignedMember.memberDisplayName,
      clientVisible: evClientVisible,
    });

    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('schedule.cal.validationErrTitle'),
        description: getFirstZodErrorMessage(parsed.error, locale),
      });
      return;
    }

    setSaving(true);
    try {
      const linkedMatter = matters.find((m) => m.matterId === parsed.data.matterId) ?? null;
      await createCalendarEvent(
        activeFirm,
        firmMemberships,
        user.uid,
        profile?.displayName ?? activeMembership.memberDisplayName,
        activeMembership.roles,
        {
          matter: linkedMatter,
          eventKind: parsed.data.eventKind,
          title: parsed.data.title,
          location: parsed.data.location,
          notes: parsed.data.notes,
          dateGregorian: parsed.data.dateGregorian,
          startTime: parsed.data.startTime,
          endTime: parsed.data.endTime,
          assignedLawyerUid: parsed.data.assignedLawyerUid,
          assignedLawyerName: parsed.data.assignedLawyerName,
          clientVisible: parsed.data.clientVisible,
        },
      );
      setModalOpen(false);
      setSelectedDayGregorian(parsed.data.dateGregorian);
      notify({
        tone: 'success',
        title: t('schedule.cal.createdToast'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('schedule.cal.createErrTitle'),
        description: localizeErrorMessage(err, locale, 'schedule.cal.createErrTitle'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (ev: CalendarEventDoc, nextStatus: CalendarEventStatus) => {
    try {
      await updateCalendarEventStatus(activeFirm, firmMemberships, user.uid, ev, nextStatus);
      notify({
        tone: 'success',
        title: t('schedule.cal.statusChangedToast', {
          status: getCalendarEventStatusLabel(nextStatus, locale),
        }),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('schedule.cal.statusErrTitle'),
        description: localizeErrorMessage(err, locale, 'schedule.cal.statusErrTitle'),
      });
    }
  };

  if (loading) {
    return <LoadingState label={t('schedule.cal.loading')} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-5 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Button
              size="sm"
              variant="outline"
              aria-label={t('schedule.cal.prevMonthAria')}
              onClick={() => setMonthAnchorGregorian((prev) => stepJalaliMonthAnchor(prev, -1))}
              icon={<ChevronRight className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />}
            />
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] min-w-[130px] text-center">
              {monthGrid.monthTitle}
            </h2>
            <Button
              size="sm"
              variant="outline"
              aria-label={t('schedule.cal.nextMonthAria')}
              onClick={() => setMonthAnchorGregorian((prev) => stepJalaliMonthAnchor(prev, 1))}
              icon={<ChevronLeft className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />}
            />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setMonthAnchorGregorian(todayGregorian);
                setSelectedDayGregorian(todayGregorian);
              }}
            >
              {t('schedule.cal.todayBtn')}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 w-full sm:w-48">
              <Select
                label=""
                aria-label={t('schedule.cal.lawyerFilterAria')}
                value={lawyerFilterUid}
                onChange={(e) => setLawyerFilterUid(e.target.value)}
                options={[
                  { value: 'ALL', label: t('schedule.cal.lawyerFilterAll') },
                  ...staffMembers.map((m) => ({
                    value: m.uid,
                    label: m.memberDisplayName,
                  })),
                ]}
                className="min-h-[38px] text-xs"
              />
            </div>
            {canWriteCalendar && (
              <Button
                size="sm"
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={handleOpenCreateModal}
              >
                {t('schedule.cal.addEventBtn')}
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Monthly Jalali Grid */}
          <div className="xl:col-span-2 overflow-x-auto min-w-0">
            <div className="min-w-[560px]">
              <div className="grid grid-cols-7 gap-1 mb-2">
                {weekdayHeaders.map((dayName, idx) => (
                  <div
                    key={dayName}
                    className={`py-2 text-center text-xs font-semibold rounded-sm ${
                      idx === 6
                        ? 'text-[#991B1B] dark:text-[#FCA5A5] bg-[#FDF2F2] dark:bg-[#281214]'
                        : 'text-[#475569] dark:text-[#CBD5E1] bg-[#F7F4EC] dark:bg-[#0D1420]'
                    }`}
                  >
                    {dayName}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: monthGrid.leadingEmptyCells }).map((_, idx) => (
                  <div key={`empty-${idx}`} className="min-h-[86px] rounded-md bg-[#F7F4EC]/70 dark:bg-[#0D1420]/50" />
                ))}

                {monthGrid.cells.map((cell) => {
                  const holidayInfo = isNonWorkingOrHoliday(
                    cell.gregorianDate,
                    holidays,
                    practiceConfig?.workingDays,
                    locale,
                  );
                  const cEvents = visibleEvents.filter((e) => e.dateGregorian === cell.gregorianDate);
                  const cConsults = visibleConsultations.filter(
                    (c) => c.dateGregorian === cell.gregorianDate,
                  );
                  const cDeadlines = deadlines.filter(
                    (d) => d.dueDateGregorian === cell.gregorianDate && d.status === 'OPEN',
                  );
                  const cTasks = tasks.filter(
                    (tk) => tk.dueDateGregorian === cell.gregorianDate && tk.status !== 'DONE',
                  );

                  const isSelected = selectedDayGregorian === cell.gregorianDate;
                  const totalItems = cEvents.length + cConsults.length + cDeadlines.length + cTasks.length;

                  return (
                    <button
                      key={cell.gregorianDate}
                      type="button"
                      onClick={() => setSelectedDayGregorian(cell.gregorianDate)}
                      className={`min-h-[86px] p-2 rounded-md border text-start flex flex-col justify-between transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#8C6623] dark:border-[#D1AA63] bg-[#FAF3E4] dark:bg-[#241B0D] ring-1 ring-[#8C6623]/40 dark:ring-[#D1AA63]/40'
                          : holidayInfo.isHoliday
                            ? 'border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2]/60 dark:bg-[#281214]/40 hover:bg-[#FDF2F2]'
                            : 'border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#0D1420] hover:bg-[#F7F4EC] dark:hover:bg-[#162032]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <span
                          className={`text-xs font-mono font-semibold px-1.5 py-0.5 rounded-sm ${
                            cell.isToday
                              ? 'bg-[#0F172A] text-[#FDFCF9] dark:bg-[#D1AA63] dark:text-[#090E17]'
                              : holidayInfo.isHoliday
                                ? 'text-[#991B1B] dark:text-[#FCA5A5]'
                                : 'text-[#0F172A] dark:text-[#F4EFE6]'
                          }`}
                        >
                          {formatDigits(cell.jalaliDay)}
                        </span>
                        {totalItems > 0 && (
                          <span className="text-[10px] font-mono text-[#64748B] dark:text-[#94A3B8]">
                            {t('schedule.cal.cellItemsCount', { count: totalItems })}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col gap-0.5 w-full mt-1">
                        {cDeadlines.slice(0, 1).map((d) => (
                          <span
                            key={d.deadlineId}
                            className="truncate text-[10px] px-1 py-0.5 rounded-sm bg-[#FDF2F2] text-[#991B1B] dark:bg-[#281214] dark:text-[#FCA5A5]"
                          >
                            {t('schedule.cal.deadlinePrefix', { title: d.title })}
                          </span>
                        ))}
                        {cEvents.slice(0, 2).map((ev) => (
                          <span
                            key={ev.eventId}
                            className="truncate text-[10px] px-1 py-0.5 rounded-sm bg-[#EEF2F7] text-[#1E3A5F] dark:bg-[#131E31] dark:text-[#93B4E8]"
                          >
                            {formatDigits(ev.startTime)} {ev.title}
                          </span>
                        ))}
                        {cConsults.slice(0, 1).map((c) => (
                          <span
                            key={c.id}
                            className="truncate text-[10px] px-1 py-0.5 rounded-sm bg-[#ECF7F2] text-[#14533C] dark:bg-[#0D261D] dark:text-[#6EE7B7]"
                          >
                            {formatDigits(c.startTime)} {c.title}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Day Inspector Panel */}
          <div className="min-w-0 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('schedule.cal.dayTitle', { date: formatDigits(selectedDayParts.jalaliYmd) })}
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  {locale === 'en' ? selectedDayParts.monthNameEn : selectedDayParts.monthNameFa}{' '}
                  {formatDigits(selectedDayParts.year)}
                </p>
              </div>
              <CalendarIcon className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
            </div>

            {selectedDayHoliday.isHoliday && (
              <div className="rounded-md border border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2] dark:bg-[#281214] p-3 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                {selectedDayHoliday.reasons.join(' · ')}
              </div>
            )}

            {dayEvents.length === 0 &&
            dayConsultations.length === 0 &&
            dayDeadlines.length === 0 &&
            dayTasks.length === 0 ? (
              <EmptyState
                title={t('schedule.cal.dayEmptyTitle')}
                description={t('schedule.cal.dayEmptyDesc')}
              />
            ) : (
              <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {dayDeadlines.map((d) => (
                  <div
                    key={d.deadlineId}
                    className="p-3.5 flex flex-col gap-1 bg-[#FAF3E4]/60 dark:bg-[#241B0D]/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                        {t('schedule.cal.legalDeadlinePrefix', { title: d.title })}
                      </span>
                      <StatusBadge
                        tone={d.isVerified ? 'success' : 'warning'}
                        label={d.isVerified ? t('overview.verifiedBadge') : t('overview.needsVerificationBadge')}
                      />
                    </div>
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {t('schedule.cal.matterPrefix', { ref: d.matterInternalRef })}
                    </span>
                  </div>
                ))}

                {dayEvents.map((ev) => (
                  <div key={ev.eventId} className="p-3.5 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                          {ev.title}
                        </span>
                        <TestDataBadge id={ev.eventId} />
                      </div>
                      <StatusBadge
                        tone={eventStatusTone(ev.status)}
                        label={getCalendarEventStatusLabel(ev.status, locale)}
                      />
                    </div>
                    <p className="text-[11px] text-[#475569] dark:text-[#CBD5E1] inline-flex items-center gap-1.5">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      {t('schedule.cal.timeRange', {
                        start: formatDigits(ev.startTime),
                        end: formatDigits(ev.endTime),
                      })}{' '}
                      · {getCalendarEventKindLabel(ev.eventKind, locale)}
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] inline-flex flex-wrap items-center gap-1.5">
                      <UserCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                      {t('schedule.cal.lawyerPrefix', { name: ev.assignedLawyerName })}
                      {ev.location ? (
                        <span className="inline-flex items-center gap-1 ms-2">
                          <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                          {ev.location}
                        </span>
                      ) : null}
                    </p>
                    {canWriteCalendar && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {ev.status === 'SCHEDULED' && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleStatusChange(ev, 'COMPLETED')}
                            >
                              {t('schedule.cal.markDoneBtn')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleStatusChange(ev, 'CANCELLED')}
                            >
                              {t('schedule.cal.cancelBtn')}
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('schedule.cal.deleteEventAria', { title: ev.title })}
                          icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />}
                          onClick={() =>
                            requestDelete({
                              resourceType: 'CALENDAR_EVENT',
                              collectionPath: `firms/${activeFirm.firmId}/calendarEvents`,
                              docId: ev.eventId,
                              title: ev.title,
                              subtitle: ev.matterInternalRef,
                              record: ev as unknown as Record<string, unknown>,
                            })
                          }
                        >
                          {t('common.delete')}
                        </Button>
                      </div>
                    )}
                  </div>
                ))}

                {dayConsultations.map((c) => (
                  <div key={c.id} className="p-3.5 flex flex-col gap-1">
                    <span className="text-xs font-semibold text-[#14533C] dark:text-[#6EE7B7]">
                      {c.title}
                    </span>
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {t('schedule.cal.consultTimeMeta', {
                        start: formatDigits(c.startTime),
                        end: formatDigits(c.endTime),
                      })}
                    </span>
                  </div>
                ))}

                {dayTasks.map((task) => (
                  <div key={task.taskId} className="p-3.5 flex flex-col gap-0.5">
                    <span className="text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                      {t('schedule.cal.taskPrefix', { title: task.title })}
                    </span>
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {t('schedule.cal.assigneePrefix', { name: task.assigneeName })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Create Event Modal */}
      <Dialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        size="lg"
        title={t('schedule.cal.dialogTitle')}
        description={t('schedule.cal.dialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-calendar-event-form" loading={saving}>
              {t('schedule.cal.submitBtn')}
            </Button>
          </>
        }
      >
        <form id="create-calendar-event-form" onSubmit={handleCreateEvent} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('schedule.cal.fieldKind')}
              value={evKind}
              onChange={(e) => setEvKind(e.target.value as CalendarEventKind)}
              options={CALENDAR_EVENT_KINDS.map((k) => ({
                value: k,
                label: getCalendarEventKindLabel(k, locale),
              }))}
            />
            <Select
              label={t('schedule.cal.fieldLawyer')}
              value={evLawyerUid}
              onChange={(e) => setEvLawyerUid(e.target.value)}
              options={staffMembers.map((m) => ({
                value: m.uid,
                label: m.memberDisplayName,
              }))}
            />
          </div>

          <Input
            label={t('schedule.cal.fieldTitle')}
            required
            placeholder={t('schedule.cal.fieldTitlePlaceholder')}
            value={evTitle}
            onChange={(e) => setEvTitle(e.target.value)}
          />

          <Select
            label={t('schedule.cal.fieldMatterOptional')}
            value={evMatterId}
            onChange={(e) => setEvMatterId(e.target.value)}
            options={[
              { value: '', label: t('schedule.cal.fieldMatterNone') },
              ...matters.map((m) => ({
                value: m.matterId,
                label: `${m.internalRef} — ${m.title}`,
              })),
            ]}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label={t('schedule.cal.fieldDateGreg')}
              type="date"
              required
              dir="ltr"
              className="text-end font-mono"
              value={evDateGregorian}
              onChange={(e) => setEvDateGregorian(e.target.value)}
              hint={
                /^\d{4}-\d{2}-\d{2}$/.test(toLatinDigits(evDateGregorian))
                  ? t('schedule.cal.jalaliHint', {
                      date: formatDigits(getJalaliPartsFromGregorian(toLatinDigits(evDateGregorian)).jalaliYmd),
                    })
                  : undefined
              }
            />
            <Input
              label={t('schedule.cal.fieldStartTime')}
              required
              dir="ltr"
              className="text-end font-mono"
              placeholder="09:30"
              value={evStartTime}
              onChange={(e) => setEvStartTime(e.target.value)}
            />
            <Input
              label={t('schedule.cal.fieldEndTime')}
              required
              dir="ltr"
              className="text-end font-mono"
              placeholder="10:30"
              value={evEndTime}
              onChange={(e) => setEvEndTime(e.target.value)}
            />
          </div>

          {liveConflicts?.hasConflicts && (
            <div className="rounded-md border border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2] dark:bg-[#281214] p-3.5 flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('schedule.cal.conflictAlertTitle')}</span>
              </div>
              {liveConflicts.holidayWarnings.map((w) => (
                <p key={w} className="text-xs text-[#7F1D1D] dark:text-[#FECACA]">
                  • {w}
                </p>
              ))}
              {liveConflicts.overlappingItems.map((slot) => (
                <p key={slot.id} className="text-xs text-[#7F1D1D] dark:text-[#FECACA]">
                  •{' '}
                  {t('schedule.cal.conflictItem', {
                    title: slot.title,
                    kind: slot.kindLabel,
                    start: formatDigits(slot.startTime),
                    end: formatDigits(slot.endTime),
                  })}
                </p>
              ))}
            </div>
          )}

          <Input
            label={t('schedule.cal.fieldLocation')}
            placeholder={t('schedule.cal.fieldLocationPlaceholder')}
            value={evLocation}
            onChange={(e) => setEvLocation(e.target.value)}
          />

          <Textarea
            label={t('schedule.cal.fieldNotes')}
            value={evNotes}
            onChange={(e) => setEvNotes(e.target.value)}
          />

          <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={evClientVisible}
              onChange={(e) => setEvClientVisible(e.target.checked)}
              className="rounded border-[#DFD9CB] dark:border-[#222E42] accent-[#8C6623] dark:accent-[#D1AA63]"
            />
            <span>{t('schedule.cal.fieldClientVisible')}</span>
          </label>
        </form>
      </Dialog>
      {DeleteConfirmModal}
    </div>
  );
}
