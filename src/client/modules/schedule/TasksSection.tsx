import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  Plus,
  Repeat,
  Scale,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { hasPermission, isStaffRoleList } from '../../../shared/auth/roles.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import {
  calculateStatutoryDeadlinePreview,
  getJalaliPartsFromGregorian,
  getTodayTehranGregorianYmd,
  isTaskOverdue,
} from '../../../shared/schedule/deadlineCalculator.ts';
import {
  DEADLINE_SOURCE_TYPES,
  TASK_PRIORITIES,
  TASK_RECURRENCES,
  TASK_STATUSES,
  createDeadlineSchema,
  createTaskSchema,
  getDeadlineSourceLabel,
  getDeadlineStatusLabel,
  getTaskPriorityLabel,
  getTaskRecurrenceLabel,
  getTaskStatusLabel,
  type DeadlineSourceType,
  type DeadlineStatus,
  type TaskPriority,
  type TaskRecurrence,
  type TaskStatus,
} from '../../../shared/schedule/scheduleTypes.ts';
import { getFirstZodErrorMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import { useFirmCrm } from '../crm/useFirmCrm.ts';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import {
  createLegalDeadline,
  createMatterTask,
  escalateOverdueTask,
  updateLegalDeadlineStatus,
  updateMatterTaskStatus,
  verifyLegalDeadline,
  type LegalDeadlineDoc,
  type MatterTaskDoc,
} from './scheduleService.ts';
import { useFirmSchedule } from './useFirmSchedule.ts';

function taskPriorityTone(priority: TaskPriority): StatusTone {
  if (priority === 'URGENT') return 'danger';
  if (priority === 'HIGH') return 'warning';
  if (priority === 'NORMAL') return 'info';
  return 'neutral';
}

function taskStatusTone(status: TaskStatus): StatusTone {
  if (status === 'DONE') return 'success';
  if (status === 'IN_PROGRESS') return 'info';
  if (status === 'WAITING') return 'warning';
  if (status === 'CANCELLED') return 'neutral';
  return 'neutral';
}

function deadlineSourceTone(sourceType: DeadlineSourceType): StatusTone {
  if (sourceType === 'COURT_SPECIFIED') return 'danger';
  if (sourceType === 'CALCULATED') return 'warning';
  if (sourceType === 'INTERNAL_REMINDER') return 'info';
  return 'neutral';
}

function deadlineStatusTone(status: DeadlineStatus): StatusTone {
  if (status === 'MET') return 'success';
  if (status === 'MISSED') return 'danger';
  if (status === 'CANCELLED') return 'neutral';
  return 'info';
}

export function TasksSection({
  autoOpenCreateTaskSignal,
}: {
  autoOpenCreateTaskSignal?: number;
} = {}) {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { locale, t, formatDigits } = useI18n();
  const { holidays, practiceConfig } = useFirmCrm();
  const { matters } = useFirmMatters(null, 'staff');
  const { loading, tasks, deadlines } = useFirmSchedule('staff');
  const { notify } = useToast();

  const [activeTab, setActiveTab] = useState<'tasks' | 'deadlines'>('tasks');
  const [taskStatusFilter, setTaskStatusFilter] = useState<'ALL' | 'OVERDUE' | TaskStatus>('ALL');
  const [deadlineFilter, setDeadlineFilter] = useState<'ALL' | 'UNVERIFIED' | DeadlineStatus>('ALL');

  // New Task Dialog
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [savingTask, setSavingTask] = useState(false);
  const [taskMatterId, setTaskMatterId] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('NORMAL');
  const [taskRecurrence, setTaskRecurrence] = useState<TaskRecurrence>('NONE');
  const [taskDueGregorian, setTaskDueGregorian] = useState(() => getTodayTehranGregorianYmd());
  const [taskDueTime, setTaskDueTime] = useState('');
  const [taskAssigneeUid, setTaskAssigneeUid] = useState('');

  // New Deadline Dialog
  const [deadlineModalOpen, setDeadlineModalOpen] = useState(false);
  const [savingDeadline, setSavingDeadline] = useState(false);
  const [dlMatterId, setDlMatterId] = useState('');
  const [dlSourceType, setDlSourceType] = useState<DeadlineSourceType>('CALCULATED');
  const [dlTitle, setDlTitle] = useState('');
  const [dlBaseGregorian, setDlBaseGregorian] = useState(() => getTodayTehranGregorianYmd());
  const [dlStatutoryDays, setDlStatutoryDays] = useState('20');
  const [dlRuleDesc, setDlRuleDesc] = useState(() => t('schedule.dl.defaultRuleDesc'));
  const [dlRuleDescEdited, setDlRuleDescEdited] = useState(false);
  const [dlManualDueGregorian, setDlManualDueGregorian] = useState(() => getTodayTehranGregorianYmd());
  const [dlNotes, setDlNotes] = useState('');
  const [dlClientVisible, setDlClientVisible] = useState(false);

  useEffect(() => {
    if (!dlRuleDescEdited) {
      setDlRuleDesc(t('schedule.dl.defaultRuleDesc'));
    }
  }, [locale, dlRuleDescEdited, t]);

  const staffMembers = useMemo(
    () => firmMemberships.filter((m) => m.status === 'ACTIVE' && isStaffRoleList(m.roles)),
    [firmMemberships],
  );

  const todayGregorian = useMemo(() => getTodayTehranGregorianYmd(), []);
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete();

  useEffect(() => {
    if (
      autoOpenCreateTaskSignal &&
      autoOpenCreateTaskSignal > 0 &&
      user &&
      activeFirm &&
      activeMembership &&
      hasPermission(activeMembership.roles, 'tasks.write')
    ) {
      setActiveTab('tasks');
      setTaskAssigneeUid(user.uid);
      setTaskDueGregorian(todayGregorian);
      setTaskTitle('');
      setTaskDescription('');
      setTaskMatterId(matters[0]?.matterId ?? '');
      setTaskPriority('NORMAL');
      setTaskRecurrence('NONE');
      setTaskDueTime('');
      setTaskModalOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenCreateTaskSignal]);

  const roles = activeMembership?.roles ?? [];
  const canWriteTasks = hasPermission(roles, 'tasks.write');
  const canWriteSchedule =
    hasPermission(roles, 'calendar.write') || hasPermission(roles, 'matter.write');
  const canVerifyDeadlines = hasPermission(roles, 'deadlines.verify');

  const overdueTasks = useMemo(
    () => tasks.filter((item) => isTaskOverdue(item.dueDateGregorian, item.status, todayGregorian)),
    [tasks, todayGregorian],
  );

  const filteredTasks = useMemo(() => {
    return tasks.filter((item) => {
      if (taskStatusFilter === 'OVERDUE') {
        return isTaskOverdue(item.dueDateGregorian, item.status, todayGregorian);
      }
      if (taskStatusFilter !== 'ALL' && item.status !== taskStatusFilter) return false;
      return true;
    });
  }, [tasks, taskStatusFilter, todayGregorian]);

  const unverifiedCalculatedCount = useMemo(
    () => deadlines.filter((d) => !d.isVerified && d.status === 'OPEN').length,
    [deadlines],
  );

  const filteredDeadlines = useMemo(() => {
    return deadlines.filter((d) => {
      if (deadlineFilter === 'UNVERIFIED') return !d.isVerified;
      if (deadlineFilter !== 'ALL' && d.status !== deadlineFilter) return false;
      return true;
    });
  }, [deadlines, deadlineFilter]);

  const liveDeadlinePreview = useMemo(() => {
    const cleanBase = toLatinDigits(dlBaseGregorian.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanBase)) return null;
    const days = Number(toLatinDigits(dlStatutoryDays || '0'));
    if (!Number.isFinite(days) || days < 0 || days > 3650) return null;

    return calculateStatutoryDeadlinePreview({
      baseDateGregorian: cleanBase,
      statutoryDays: Math.floor(days),
      holidays,
      workingDays: practiceConfig?.workingDays,
      locale,
    });
  }, [dlBaseGregorian, dlStatutoryDays, holidays, practiceConfig?.workingDays, locale]);

  const taskDueJalaliPreview = useMemo(() => {
    const clean = toLatinDigits(taskDueGregorian.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return t('schedule.tasks.invalidDate');
    return formatDigits(getJalaliPartsFromGregorian(clean).jalaliYmd);
  }, [taskDueGregorian, formatDigits, t]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const handleOpenCreateTask = () => {
    setTaskAssigneeUid(user.uid);
    setTaskDueGregorian(todayGregorian);
    setTaskTitle('');
    setTaskDescription('');
    setTaskMatterId(matters[0]?.matterId ?? '');
    setTaskPriority('NORMAL');
    setTaskRecurrence('NONE');
    setTaskDueTime('');
    setTaskModalOpen(true);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const assignee =
      staffMembers.find((m) => m.uid === (taskAssigneeUid || user.uid)) ?? activeMembership;

    const parsed = createTaskSchema.safeParse({
      matterId: taskMatterId || undefined,
      title: taskTitle,
      description: taskDescription || undefined,
      priority: taskPriority,
      recurrence: taskRecurrence,
      dueDateGregorian: toLatinDigits(taskDueGregorian.trim()),
      dueTime: taskDueTime.trim() ? toLatinDigits(taskDueTime.trim()) : undefined,
      assigneeUid: assignee.uid,
      assigneeName: assignee.memberDisplayName,
    });

    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('schedule.tasks.validationErr'),
        description: getFirstZodErrorMessage(parsed.error, locale),
      });
      return;
    }

    setSavingTask(true);
    try {
      const linkedMatter = matters.find((m) => m.matterId === parsed.data.matterId) ?? null;
      await createMatterTask(activeFirm, firmMemberships, user.uid, {
        matter: linkedMatter,
        title: parsed.data.title,
        description: parsed.data.description,
        priority: parsed.data.priority,
        recurrence: parsed.data.recurrence,
        dueDateGregorian: parsed.data.dueDateGregorian,
        dueTime: parsed.data.dueTime,
        assigneeUid: parsed.data.assigneeUid,
        assigneeName: parsed.data.assigneeName,
      });
      setTaskModalOpen(false);
      notify({
        tone: 'success',
        title: t('schedule.tasks.createdToast'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('schedule.tasks.createErrTitle'),
        description: localizeErrorMessage(err, locale, 'schedule.tasks.createErrTitle'),
      });
    } finally {
      setSavingTask(false);
    }
  };

  const handleToggleTaskDone = async (task: MatterTaskDoc) => {
    const nextStatus: TaskStatus = task.status === 'DONE' ? 'TODO' : 'DONE';
    try {
      const { nextRecurrenceTaskId } = await updateMatterTaskStatus(
        activeFirm,
        firmMemberships,
        user.uid,
        task,
        nextStatus,
      );
      notify({
        tone: 'success',
        title:
          nextStatus === 'DONE'
            ? nextRecurrenceTaskId
              ? t('schedule.tasks.doneRecurringToast')
              : t('schedule.tasks.doneToast')
            : t('schedule.tasks.reopenedToast'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('schedule.tasks.updateErrTitle'),
        description: localizeErrorMessage(err, locale, 'schedule.tasks.updateErrTitle'),
      });
    }
  };

  const handleEscalateTask = async (task: MatterTaskDoc) => {
    try {
      await escalateOverdueTask(activeFirm, firmMemberships, user.uid, task);
      notify({
        tone: 'warning',
        title: t('schedule.tasks.escalatedToast'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('schedule.tasks.escalateErrTitle'),
        description: localizeErrorMessage(err, locale, 'schedule.tasks.escalateErrTitle'),
      });
    }
  };

  const handleOpenCreateDeadline = () => {
    setDlMatterId(matters[0]?.matterId ?? '');
    setDlSourceType('CALCULATED');
    setDlTitle('');
    setDlBaseGregorian(todayGregorian);
    setDlStatutoryDays('20');
    setDlRuleDescEdited(false);
    setDlRuleDesc(t('schedule.dl.defaultRuleDesc'));
    setDlManualDueGregorian(todayGregorian);
    setDlNotes('');
    setDlClientVisible(false);
    setDeadlineModalOpen(true);
  };

  const handleCreateDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    const matter = matters.find((m) => m.matterId === dlMatterId);
    if (!matter) {
      notify({
        tone: 'error',
        title: t('schedule.dl.selectMatterErr'),
      });
      return;
    }

    const useCalculatedDue = dlSourceType === 'CALCULATED' && liveDeadlinePreview;
    const dueGregorian = useCalculatedDue
      ? liveDeadlinePreview.dueDateGregorian
      : toLatinDigits(dlManualDueGregorian.trim());

    const daysNum = Number(toLatinDigits(dlStatutoryDays || '0'));
    const parsed = createDeadlineSchema.safeParse({
      matterId: matter.matterId,
      sourceType: dlSourceType,
      title: dlTitle,
      notes: dlNotes || undefined,
      baseDateGregorian: toLatinDigits(dlBaseGregorian.trim()),
      statutoryDays: Number.isFinite(daysNum) ? Math.floor(daysNum) : 0,
      ruleDescription: dlRuleDesc || undefined,
      dueDateGregorian: dueGregorian,
      clientVisible: dlClientVisible,
    });

    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('schedule.dl.validationErr'),
        description: getFirstZodErrorMessage(parsed.error, locale),
      });
      return;
    }

    setSavingDeadline(true);
    try {
      await createLegalDeadline(
        activeFirm,
        firmMemberships,
        user.uid,
        profile?.displayName ?? activeMembership.memberDisplayName,
        activeMembership.roles,
        {
          matter,
          sourceType: parsed.data.sourceType,
          title: parsed.data.title,
          notes: parsed.data.notes,
          baseDateGregorian: parsed.data.baseDateGregorian,
          statutoryDays: parsed.data.statutoryDays,
          ruleDescription: parsed.data.ruleDescription,
          holidayAdjusted: Boolean(useCalculatedDue && liveDeadlinePreview.holidayAdjusted),
          adjustedHolidaysNote: useCalculatedDue
            ? liveDeadlinePreview.adjustedHolidaysNote
            : undefined,
          dueDateGregorian: parsed.data.dueDateGregorian,
          clientVisible: parsed.data.clientVisible,
        },
      );
      setDeadlineModalOpen(false);
      notify({
        tone: 'success',
        title: t('schedule.dl.createdToast'),
        description:
          parsed.data.sourceType === 'CALCULATED'
            ? t('schedule.dl.createdCalcDesc')
            : undefined,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('schedule.dl.createErrTitle'),
        description: localizeErrorMessage(err, locale, 'schedule.dl.createErrTitle'),
      });
    } finally {
      setSavingDeadline(false);
    }
  };

  const handleVerifyDeadline = async (deadline: LegalDeadlineDoc) => {
    try {
      await verifyLegalDeadline(
        activeFirm,
        firmMemberships,
        user.uid,
        profile?.displayName ?? activeMembership.memberDisplayName,
        activeMembership.roles,
        deadline,
      );
      notify({
        tone: 'success',
        title: t('schedule.dl.verifiedToast'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('schedule.dl.verifyErrTitle'),
        description: localizeErrorMessage(err, locale, 'schedule.dl.verifyErrTitle'),
      });
    }
  };

  const handleDeadlineStatus = async (deadline: LegalDeadlineDoc, status: DeadlineStatus) => {
    try {
      await updateLegalDeadlineStatus(activeFirm, firmMemberships, user.uid, deadline, status);
      notify({
        tone: 'success',
        title: t('schedule.dl.statusChangedToast', {
          status: getDeadlineStatusLabel(status, locale),
        }),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('schedule.dl.statusErrTitle'),
        description: localizeErrorMessage(err, locale, 'schedule.dl.statusErrTitle'),
      });
    }
  };

  const taskColumns: ColumnDef<MatterTaskDoc>[] = [
    {
      key: 'title',
      header: t('schedule.tasks.colTitle'),
      sortValue: (row) => row.title,
      render: (row) => {
        const overdue = isTaskOverdue(row.dueDateGregorian, row.status, todayGregorian);
        return (
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`font-medium ${
                  row.status === 'DONE'
                    ? 'line-through text-[#64748B] dark:text-[#94A3B8]'
                    : 'text-[#0F172A] dark:text-[#F4EFE6]'
                }`}
              >
                {row.title}
              </span>
              <TestDataBadge id={row.taskId} />
              {row.recurrence !== 'NONE' && (
                <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-sm border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-[#475569] dark:text-[#CBD5E1]">
                  <Repeat className="h-3 w-3" aria-hidden="true" />
                  {getTaskRecurrenceLabel(row.recurrence, locale)}
                </span>
              )}
              {overdue && <StatusBadge tone="danger" label={t('schedule.tasks.overdueTag')} />}
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {row.matterInternalRef
                ? `${row.matterInternalRef} — ${row.matterTitle}`
                : t('schedule.tasks.generalTaskLabel')}
            </p>
          </div>
        );
      },
    },
    {
      key: 'due',
      header: t('schedule.tasks.colDue'),
      numeric: true,
      sortValue: (row) => row.dueDateGregorian,
      render: (row) => (
        <span className="font-mono text-xs text-[#0F172A] dark:text-[#F4EFE6]">
          {formatDigits(row.dueDateJalali)}
          {row.dueTime ? ` · ${formatDigits(row.dueTime)}` : ''}
        </span>
      ),
    },
    {
      key: 'assignee',
      header: t('schedule.tasks.colAssignee'),
      sortValue: (row) => row.assigneeName,
      render: (row) => <span className="text-xs">{row.assigneeName}</span>,
    },
    {
      key: 'priority',
      header: t('schedule.tasks.colPriority'),
      render: (row) => (
        <StatusBadge
          tone={taskPriorityTone(row.priority)}
          label={getTaskPriorityLabel(row.priority, locale)}
        />
      ),
    },
    {
      key: 'status',
      header: t('schedule.tasks.colStatus'),
      render: (row) => (
        <StatusBadge
          tone={taskStatusTone(row.status)}
          label={getTaskStatusLabel(row.status, locale)}
        />
      ),
    },
    {
      key: 'actions',
      header: t('schedule.tasks.colActions'),
      align: 'end',
      render: (row) => {
        const overdue = isTaskOverdue(row.dueDateGregorian, row.status, todayGregorian);
        return (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {canWriteTasks && row.status !== 'CANCELLED' && (
              <Button
                size="sm"
                variant={row.status === 'DONE' ? 'ghost' : 'outline'}
                onClick={() => void handleToggleTaskDone(row)}
              >
                {row.status === 'DONE' ? t('schedule.tasks.reopenBtn') : t('schedule.tasks.markDoneBtn')}
              </Button>
            )}
            {canWriteTasks && overdue && !row.overdueEscalated && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => void handleEscalateTask(row)}
              >
                {t('schedule.tasks.escalateBtn')}
              </Button>
            )}
            {canWriteTasks && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('schedule.tasks.deleteTaskAria', { title: row.title })}
                icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />}
                onClick={() =>
                  requestDelete({
                    resourceType: 'TASK',
                    collectionPath: `firms/${activeFirm.firmId}/tasks`,
                    docId: row.taskId,
                    title: row.title,
                    subtitle: row.matterInternalRef,
                    record: row as unknown as Record<string, unknown>,
                  })
                }
              >
                {t('common.delete')}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const deadlineColumns: ColumnDef<LegalDeadlineDoc>[] = [
    {
      key: 'title',
      header: t('schedule.dl.colTitle'),
      sortValue: (row) => row.title,
      render: (row) => (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{row.title}</span>
            <TestDataBadge id={row.deadlineId} />
            <StatusBadge
              tone={deadlineSourceTone(row.sourceType)}
              label={getDeadlineSourceLabel(row.sourceType, locale)}
            />
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            {row.matterInternalRef} — {row.matterTitle}
          </p>
          {row.holidayAdjusted && row.adjustedHolidaysNote && (
            <p className="text-[11px] text-[#8C6623] dark:text-[#D1AA63]">
              {row.adjustedHolidaysNote}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'due',
      header: t('schedule.dl.colDue'),
      numeric: true,
      sortValue: (row) => row.dueDateGregorian,
      render: (row) => (
        <div className="flex flex-col gap-0.5 text-xs font-mono">
          <span className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            {formatDigits(row.dueDateJalali)}
          </span>
          <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {t('schedule.dl.baseDaysMeta', {
              date: formatDigits(row.baseDateJalali),
              days: row.statutoryDays,
            })}
          </span>
        </div>
      ),
    },
    {
      key: 'verification',
      header: t('schedule.dl.colVerification'),
      render: (row) =>
        row.isVerified ? (
          <div className="flex flex-col gap-0.5">
            <StatusBadge tone="success" label={t('schedule.dl.verifiedByCounsel')} />
            {row.verifiedByName && (
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {row.verifiedByName}
              </span>
            )}
          </div>
        ) : (
          <StatusBadge tone="warning" label={t('schedule.dl.awaitingCounsel')} />
        ),
    },
    {
      key: 'status',
      header: t('schedule.dl.colStatus'),
      render: (row) => (
        <StatusBadge
          tone={deadlineStatusTone(row.status)}
          label={getDeadlineStatusLabel(row.status, locale)}
        />
      ),
    },
    {
      key: 'actions',
      header: t('schedule.dl.colActions'),
      align: 'end',
      render: (row) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {!row.isVerified && canVerifyDeadlines && (
            <Button
              size="sm"
              variant="secondary"
              icon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void handleVerifyDeadline(row)}
            >
              {t('schedule.dl.verifyBtn')}
            </Button>
          )}
          {row.status === 'OPEN' && canWriteSchedule && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleDeadlineStatus(row, 'MET')}
            >
              {t('schedule.dl.markMetBtn')}
            </Button>
          )}
          {canWriteSchedule && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('schedule.dl.deleteDlAria', { title: row.title })}
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />}
              onClick={() =>
                requestDelete({
                  resourceType: 'DEADLINE',
                  collectionPath: `firms/${activeFirm.firmId}/deadlines`,
                  docId: row.deadlineId,
                  title: row.title,
                  subtitle: row.matterInternalRef,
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

  return (
    <div className="flex flex-col gap-6">
      {overdueTasks.length > 0 && (
        <div className="rounded-lg border border-[#F5C6C6] dark:border-[#7F1D1D] bg-[#FDF2F2] dark:bg-[#281214] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <AlertTriangle className="h-5 w-5 text-[#991B1B] dark:text-[#FCA5A5] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                {t('schedule.tasks.overdueBannerTitle', { count: overdueTasks.length })}
              </p>
              <p className="text-xs text-[#7F1D1D] dark:text-[#FECACA] mt-0.5">
                {t('schedule.tasks.overdueBannerDesc')}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              setActiveTab('tasks');
              setTaskStatusFilter('OVERDUE');
            }}
          >
            {t('schedule.tasks.showOverdueBtn')}
          </Button>
        </div>
      )}

      {unverifiedCalculatedCount > 0 && (
        <div className="rounded-lg border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Scale className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#7D5A1D] dark:text-[#E5C17A]">
                {t('schedule.tasks.unverifiedBannerTitle', { count: unverifiedCalculatedCount })}
              </p>
              <p className="text-xs text-[#6B5A3E] dark:text-[#C5B391] mt-0.5">
                {t('schedule.tasks.unverifiedBannerDesc')}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setActiveTab('deadlines');
              setDeadlineFilter('UNVERIFIED');
            }}
          >
            {t('schedule.tasks.showUnverifiedBtn')}
          </Button>
        </div>
      )}

      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 mb-5 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <div className="flex flex-wrap items-center gap-6" role="tablist" aria-label={t('schedule.tasks.tabsAria')}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tasks'}
              onClick={() => setActiveTab('tasks')}
              className={`pb-2 text-xs font-medium border-b-2 -mb-[13px] transition-colors cursor-pointer ${
                activeTab === 'tasks'
                  ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                  : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
              }`}
            >
              {t('schedule.tasks.tabTasks', { count: tasks.length })}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'deadlines'}
              onClick={() => setActiveTab('deadlines')}
              className={`pb-2 text-xs font-medium border-b-2 -mb-[13px] transition-colors cursor-pointer ${
                activeTab === 'deadlines'
                  ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                  : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
              }`}
            >
              {t('schedule.tasks.tabDeadlines', { count: deadlines.length })}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'tasks' ? (
              <>
                <div className="min-w-0 w-full sm:w-44">
                  <Select
                    label=""
                    aria-label={t('schedule.tasks.taskFilterAria')}
                    value={taskStatusFilter}
                    onChange={(e) => setTaskStatusFilter(e.target.value as 'ALL' | 'OVERDUE' | TaskStatus)}
                    options={[
                      { value: 'ALL', label: t('schedule.tasks.taskFilterAll') },
                      { value: 'OVERDUE', label: t('schedule.tasks.taskFilterOverdue') },
                      ...TASK_STATUSES.map((s) => ({ value: s, label: getTaskStatusLabel(s, locale) })),
                    ]}
                    className="min-h-[38px] text-xs"
                  />
                </div>
                {canWriteTasks && (
                  <Button
                    size="sm"
                    icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                    onClick={handleOpenCreateTask}
                  >
                    {t('schedule.tasks.createTaskBtn')}
                  </Button>
                )}
              </>
            ) : (
              <>
                <div className="min-w-0 w-full sm:w-44">
                  <Select
                    label=""
                    aria-label={t('schedule.tasks.dlFilterAria')}
                    value={deadlineFilter}
                    onChange={(e) => setDeadlineFilter(e.target.value as 'ALL' | 'UNVERIFIED' | DeadlineStatus)}
                    options={[
                      { value: 'ALL', label: t('schedule.tasks.dlFilterAll') },
                      { value: 'UNVERIFIED', label: t('schedule.tasks.dlFilterUnverified') },
                      { value: 'OPEN', label: t('schedule.tasks.dlFilterOpen') },
                      { value: 'MET', label: t('schedule.tasks.dlFilterMet') },
                      { value: 'MISSED', label: t('schedule.tasks.dlFilterMissed') },
                    ]}
                    className="min-h-[38px] text-xs"
                  />
                </div>
                {canWriteSchedule && (
                  <Button
                    size="sm"
                    icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
                    onClick={handleOpenCreateDeadline}
                  >
                    {t('schedule.tasks.createDlBtn')}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        {activeTab === 'tasks' ? (
          <DataTable
            columns={taskColumns}
            rows={filteredTasks}
            rowKey={(r) => r.taskId}
            loading={loading}
            emptyTitle={t('schedule.tasks.emptyTasksTitle')}
            emptyDescription={t('schedule.tasks.emptyTasksDesc')}
          />
        ) : (
          <DataTable
            columns={deadlineColumns}
            rows={filteredDeadlines}
            rowKey={(r) => r.deadlineId}
            loading={loading}
            emptyTitle={t('schedule.tasks.emptyDlTitle')}
            emptyDescription={t('schedule.tasks.emptyDlDesc')}
          />
        )}
      </section>

      {/* Create Task Dialog */}
      <Dialog
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        size="lg"
        title={t('schedule.tasks.dialogTitle')}
        description={t('schedule.tasks.dialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setTaskModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-task-form" loading={savingTask}>
              {t('schedule.tasks.submitBtn')}
            </Button>
          </>
        }
      >
        <form id="create-task-form" onSubmit={handleCreateTask} className="flex flex-col gap-4">
          <Input
            label={t('schedule.tasks.fieldTitle')}
            required
            placeholder={t('schedule.tasks.fieldTitlePlaceholder')}
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('schedule.tasks.fieldMatterOptional')}
              value={taskMatterId}
              onChange={(e) => setTaskMatterId(e.target.value)}
              options={[
                { value: '', label: t('schedule.tasks.fieldMatterNone') },
                ...matters.map((m) => ({
                  value: m.matterId,
                  label: `${m.internalRef} — ${m.title}`,
                })),
              ]}
            />
            <Select
              label={t('schedule.tasks.fieldAssignee')}
              value={taskAssigneeUid}
              onChange={(e) => setTaskAssigneeUid(e.target.value)}
              options={staffMembers.map((m) => ({
                value: m.uid,
                label: m.memberDisplayName,
              }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('schedule.tasks.fieldPriority')}
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
              options={TASK_PRIORITIES.map((p) => ({ value: p, label: getTaskPriorityLabel(p, locale) }))}
            />
            <Select
              label={t('schedule.tasks.fieldRecurrence')}
              value={taskRecurrence}
              onChange={(e) => setTaskRecurrence(e.target.value as TaskRecurrence)}
              options={TASK_RECURRENCES.map((r) => ({ value: r, label: getTaskRecurrenceLabel(r, locale) }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('schedule.tasks.fieldDueGreg')}
              type="date"
              required
              dir="ltr"
              className="text-end font-mono"
              value={taskDueGregorian}
              onChange={(e) => setTaskDueGregorian(e.target.value)}
              hint={t('schedule.tasks.dueJalaliHint', { date: taskDueJalaliPreview })}
            />
            <Input
              label={t('schedule.tasks.fieldDueTime')}
              placeholder="09:30"
              dir="ltr"
              className="text-end font-mono"
              value={taskDueTime}
              onChange={(e) => setTaskDueTime(e.target.value)}
            />
          </div>

          <Textarea
            label={t('schedule.tasks.fieldNotes')}
            placeholder={t('schedule.tasks.fieldNotesPlaceholder')}
            value={taskDescription}
            onChange={(e) => setTaskDescription(e.target.value)}
          />
        </form>
      </Dialog>

      {/* Create & Calculate Deadline Dialog */}
      <Dialog
        open={deadlineModalOpen}
        onClose={() => setDeadlineModalOpen(false)}
        size="lg"
        title={t('schedule.dl.dialogTitle')}
        description={t('schedule.dl.dialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeadlineModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-deadline-form" loading={savingDeadline}>
              {t('schedule.dl.submitBtn')}
            </Button>
          </>
        }
      >
        <form id="create-deadline-form" onSubmit={handleCreateDeadline} className="flex flex-col gap-4">
          <Select
            label={t('schedule.dl.fieldMatter')}
            required
            value={dlMatterId}
            onChange={(e) => setDlMatterId(e.target.value)}
            options={matters.map((m) => ({
              value: m.matterId,
              label: `${m.internalRef} — ${m.title}`,
            }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('schedule.dl.fieldSource')}
              value={dlSourceType}
              onChange={(e) => setDlSourceType(e.target.value as DeadlineSourceType)}
              options={DEADLINE_SOURCE_TYPES.map((s) => ({
                value: s,
                label: getDeadlineSourceLabel(s, locale),
              }))}
            />
            <Input
              label={t('schedule.dl.fieldTitle')}
              required
              placeholder={t('schedule.dl.fieldTitlePlaceholder')}
              value={dlTitle}
              onChange={(e) => setDlTitle(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('schedule.dl.fieldBaseDate')}
              type="date"
              required
              dir="ltr"
              className="text-end font-mono"
              value={dlBaseGregorian}
              onChange={(e) => setDlBaseGregorian(e.target.value)}
              hint={
                liveDeadlinePreview
                  ? t('schedule.dl.baseJalaliHint', { date: formatDigits(liveDeadlinePreview.baseDateJalali) })
                  : undefined
              }
            />
            <Input
              label={t('schedule.dl.fieldDays')}
              type="number"
              min={0}
              max={3650}
              required
              dir="ltr"
              className="text-end font-mono"
              value={dlStatutoryDays}
              onChange={(e) => setDlStatutoryDays(e.target.value)}
            />
          </div>

          {dlSourceType !== 'CALCULATED' && (
            <Input
              label={t('schedule.dl.fieldManualDue')}
              type="date"
              required
              dir="ltr"
              className="text-end font-mono"
              value={dlManualDueGregorian}
              onChange={(e) => setDlManualDueGregorian(e.target.value)}
            />
          )}

          {dlSourceType === 'CALCULATED' && liveDeadlinePreview && (
            <div className="rounded-md border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] p-3.5 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#7D5A1D] dark:text-[#E5C17A] inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  {t('schedule.dl.previewLabel')}{' '}
                  <strong className="font-mono">{formatDigits(liveDeadlinePreview.dueDateJalali)}</strong>
                </span>
                <StatusBadge
                  tone={liveDeadlinePreview.holidayAdjusted ? 'warning' : 'info'}
                  label={
                    liveDeadlinePreview.holidayAdjusted
                      ? t('schedule.dl.previewHolidayBadge')
                      : t('schedule.dl.previewWorkingBadge')
                  }
                />
              </div>
              <p className="text-xs text-[#334155] dark:text-[#CBD5E1]">
                {liveDeadlinePreview.adjustedHolidaysNote}
              </p>
              <p className="text-[11px] font-medium text-[#7D5A1D] dark:text-[#E5C17A]">
                {liveDeadlinePreview.verificationNotice}
              </p>
            </div>
          )}

          <Input
            label={t('schedule.dl.fieldRule')}
            placeholder={t('schedule.dl.fieldRulePlaceholder')}
            value={dlRuleDesc}
            onChange={(e) => {
              setDlRuleDescEdited(true);
              setDlRuleDesc(e.target.value);
            }}
          />

          <Textarea
            label={t('schedule.dl.fieldNotes')}
            placeholder={t('schedule.dl.fieldNotesPlaceholder')}
            value={dlNotes}
            onChange={(e) => setDlNotes(e.target.value)}
          />

          <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={dlClientVisible}
              onChange={(e) => setDlClientVisible(e.target.checked)}
              className="rounded border-[#DFD9CB] dark:border-[#222E42] accent-[#8C6623] dark:accent-[#D1AA63]"
            />
            <span>{t('schedule.dl.fieldClientVisible')}</span>
          </label>
        </form>
      </Dialog>
      {DeleteConfirmModal}
    </div>
  );
}
