import { isStaffRoleList, type SystemRole } from '../auth/roles.ts';
import { getJalaliPartsFromGregorian, isTaskOverdue } from '../schedule/deadlineCalculator.ts';

export interface DashboardMatterInput {
  matterId: string;
  status: string;
  priority: string;
  leadLawyerUid: string;
  leadLawyerName: string;
}

export interface DashboardClientInput {
  clientId: string;
  fullName: string;
  category: string;
  lifecycleStage: string;
  followUpDateJalali?: string;
}

export interface DashboardTaskInput {
  taskId: string;
  title: string;
  status: string;
  priority: string;
  dueDateGregorian: string;
  dueDateJalali: string;
  assigneeUid: string;
  assigneeName: string;
}

export interface DashboardDeadlineInput {
  deadlineId: string;
  title: string;
  status: string;
  isVerified: boolean;
  dueDateGregorian: string;
  dueDateJalali: string;
  matterInternalRef: string;
  sourceType: string;
}

export interface DashboardCalendarEventInput {
  eventId: string;
  title: string;
  eventKind: string;
  status: string;
  dateGregorian: string;
  dateJalali: string;
  startTime: string;
  assignedLawyerName: string;
}

export interface DashboardInvoiceInput {
  invoiceId: string;
  invoiceNumber: string;
  status: string;
  totalAmount: number;
  paidAmount: number;
  refundedAmount: number;
  clientName: string;
  dueDateGregorian: string;
  dueDateJalali: string;
}

export interface DashboardExpenseInput {
  expenseId: string;
  amount: number;
}

export interface DashboardStaffInput {
  uid: string;
  memberDisplayName: string;
  roles: readonly SystemRole[];
  status: 'ACTIVE' | 'SUSPENDED';
}

export interface DashboardConflictInput {
  checkId: string;
  reviewStatus: string;
}

export interface DashboardAiDraftInput {
  draftId: string;
  status: string;
}

export interface DashboardInquiryInput {
  inquiryId: string;
  status: string;
}

export interface DashboardConsultationInput {
  consultationId: string;
  status: string;
  scheduledAtIso: string;
}

export interface LawyerWorkloadSummary {
  uid: string;
  displayName: string;
  activeMattersCount: number;
  openTasksCount: number;
  overdueTasksCount: number;
}

export interface ClientFollowUpReminder {
  clientId: string;
  fullName: string;
  category: string;
  lifecycleStage: string;
  followUpDateJalali: string;
  isDueTodayOrPast: boolean;
}

export interface DashboardWorkQueuesSummary {
  newInquiriesCount: number;
  pendingConflictsCount: number;
  upcomingConsultationsCount: number;
  unassignedMattersCount: number;
  unassignedTasksCount: number;
  upcomingDeadlinesCount: number;
  overdueTasksCount: number;
  pendingApprovalsCount: number;
  onboardingInProgressCount: number;
}

export interface DashboardMetricsSummary {
  matters: {
    total: number;
    active: number;
    urgentOrHigh: number;
    closedOrArchived: number;
  };
  clients: {
    total: number;
    active: number;
    onboardingOrPending: number;
    followUps: ClientFollowUpReminder[];
  };
  tasks: {
    totalOpen: number;
    todayCount: number;
    overdueCount: number;
    doneCount: number;
  };
  deadlines: {
    openCount: number;
    unverifiedOpenCount: number;
  };
  calendar: {
    todayEventsCount: number;
    upcomingCount: number;
  };
  finance: {
    totalInvoiced: number;
    totalCollected: number;
    openReceivables: number;
    totalExpenses: number;
    overdueInvoicesCount: number;
  };
  adminOversight: {
    pendingConflictsCount: number;
    unverifiedDeadlinesCount: number;
    pendingAiDraftsCount: number;
    activeStaffCount: number;
    lawyerWorkload: LawyerWorkloadSummary[];
  };
  workQueues: DashboardWorkQueuesSummary;
}

export interface DayActivitySummary {
  eventsCount: number;
  deadlinesCount: number;
  tasksCount: number;
  hasOverdueOrDeadline: boolean;
}

export function computeDashboardMetrics(params: {
  todayGregorian: string;
  matters: readonly DashboardMatterInput[];
  clients: readonly DashboardClientInput[];
  tasks: readonly DashboardTaskInput[];
  deadlines: readonly DashboardDeadlineInput[];
  calendarEvents: readonly DashboardCalendarEventInput[];
  invoices: readonly DashboardInvoiceInput[];
  expenses: readonly DashboardExpenseInput[];
  memberships: readonly DashboardStaffInput[];
  conflictChecks: readonly DashboardConflictInput[];
  aiDrafts: readonly DashboardAiDraftInput[];
  inquiries?: readonly DashboardInquiryInput[];
  consultations?: readonly DashboardConsultationInput[];
}): DashboardMetricsSummary {
  const {
    todayGregorian,
    matters,
    clients,
    tasks,
    deadlines,
    calendarEvents,
    invoices,
    expenses,
    memberships,
    conflictChecks,
    aiDrafts,
    inquiries = [],
    consultations = [],
  } = params;

  const todayJalali = getJalaliPartsFromGregorian(todayGregorian).jalaliYmd;

  // Matters
  const activeMatters = matters.filter(
    (m) => m.status !== 'CLOSED' && m.status !== 'ARCHIVED',
  );
  const closedOrArchivedMatters = matters.length - activeMatters.length;
  const urgentOrHighMatters = activeMatters.filter(
    (m) => m.priority === 'URGENT' || m.priority === 'HIGH',
  ).length;

  // Clients & follow-up reminders
  const activeClients = clients.filter((c) => c.lifecycleStage === 'ACTIVE_CLIENT').length;
  const onboardingOrPending = clients.filter(
    (c) =>
      c.lifecycleStage !== 'ACTIVE_CLIENT' &&
      c.lifecycleStage !== 'ARCHIVED' &&
      c.lifecycleStage !== 'DECLINED' &&
      c.lifecycleStage !== 'CLOSED',
  ).length;

  const followUps: ClientFollowUpReminder[] = clients
    .filter(
      (c) =>
        typeof c.followUpDateJalali === 'string' &&
        c.followUpDateJalali.trim().length > 0 &&
        c.lifecycleStage !== 'ARCHIVED' &&
        c.lifecycleStage !== 'DECLINED',
    )
    .map((c) => {
      const fDate = (c.followUpDateJalali ?? '').trim();
      return {
        clientId: c.clientId,
        fullName: c.fullName,
        category: c.category,
        lifecycleStage: c.lifecycleStage,
        followUpDateJalali: fDate,
        isDueTodayOrPast: fDate <= todayJalali,
      };
    })
    .sort((a, b) => a.followUpDateJalali.localeCompare(b.followUpDateJalali));

  // Tasks
  const openTasks = tasks.filter((t) => t.status !== 'DONE' && t.status !== 'CANCELLED');
  const todayTasksCount = openTasks.filter((t) => t.dueDateGregorian === todayGregorian).length;
  const overdueTasksCount = openTasks.filter((t) =>
    isTaskOverdue(t.dueDateGregorian, t.status, todayGregorian),
  ).length;
  const doneTasksCount = tasks.filter((t) => t.status === 'DONE').length;

  // Deadlines
  const openDeadlines = deadlines.filter((d) => d.status === 'OPEN');
  const unverifiedOpenCount = openDeadlines.filter((d) => !d.isVerified).length;

  // Calendar events
  const scheduledEvents = calendarEvents.filter(
    (e) => e.status === 'SCHEDULED' || e.status === 'RESCHEDULED',
  );
  const todayEventsCount = scheduledEvents.filter(
    (e) => e.dateGregorian === todayGregorian,
  ).length;
  const upcomingEventsCount = scheduledEvents.filter(
    (e) => e.dateGregorian >= todayGregorian,
  ).length;

  // Finance (integer math in firm's locked currency)
  const billableInvoices = invoices.filter(
    (inv) => inv.status !== 'VOID' && inv.status !== 'DRAFT',
  );
  const totalInvoiced = billableInvoices.reduce((acc, inv) => acc + (inv.totalAmount || 0), 0);
  const totalCollected = billableInvoices.reduce(
    (acc, inv) => acc + Math.max(0, (inv.paidAmount || 0) - (inv.refundedAmount || 0)),
    0,
  );
  const openReceivables = billableInvoices.reduce((acc, inv) => {
    const netPaid = Math.max(0, (inv.paidAmount || 0) - (inv.refundedAmount || 0));
    return acc + Math.max(0, (inv.totalAmount || 0) - netPaid);
  }, 0);
  const totalExpenses = expenses.reduce((acc, exp) => acc + (exp.amount || 0), 0);
  const overdueInvoicesCount = billableInvoices.filter((inv) => {
    const netPaid = Math.max(0, (inv.paidAmount || 0) - (inv.refundedAmount || 0));
    const hasBalance = (inv.totalAmount || 0) - netPaid > 0;
    return (
      inv.status === 'OVERDUE' ||
      (hasBalance && Boolean(inv.dueDateGregorian) && inv.dueDateGregorian < todayGregorian)
    );
  }).length;

  // Admin oversight & lawyer workload
  const activeStaff = memberships.filter(
    (m) => m.status === 'ACTIVE' && isStaffRoleList(m.roles),
  );
  const lawyerWorkload: LawyerWorkloadSummary[] = activeStaff
    .map((staff) => {
      const staffActiveMatters = activeMatters.filter(
        (m) => m.leadLawyerUid === staff.uid,
      ).length;
      const staffOpenTasks = openTasks.filter((t) => t.assigneeUid === staff.uid);
      const staffOverdueTasks = staffOpenTasks.filter((t) =>
        isTaskOverdue(t.dueDateGregorian, t.status, todayGregorian),
      ).length;
      return {
        uid: staff.uid,
        displayName: staff.memberDisplayName,
        activeMattersCount: staffActiveMatters,
        openTasksCount: staffOpenTasks.length,
        overdueTasksCount: staffOverdueTasks,
      };
    })
    .sort(
      (a, b) =>
        b.activeMattersCount + b.openTasksCount - (a.activeMattersCount + a.openTasksCount),
    );

  const pendingConflictsCount = conflictChecks.filter(
    (c) => c.reviewStatus === 'PENDING_HUMAN_REVIEW',
  ).length;
  const pendingAiDraftsCount = aiDrafts.filter(
    (d) => d.status === 'PENDING_LAWYER_REVIEW' || d.status === 'NEEDS_REVISION',
  ).length;

  const newInquiriesCount = inquiries.filter((i) => i.status === 'NEW').length;
  const upcomingConsultationsCount = consultations.filter(
    (c) => c.status === 'SCHEDULED' && c.scheduledAtIso.slice(0, 10) >= todayGregorian,
  ).length;
  const unassignedMattersCount = activeMatters.filter(
    (m) => !m.leadLawyerUid || !m.leadLawyerUid.trim(),
  ).length;
  const unassignedTasksCount = openTasks.filter(
    (t) => !t.assigneeUid || !t.assigneeUid.trim(),
  ).length;
  const upcomingDeadlinesCount = openDeadlines.filter(
    (d) => d.dueDateGregorian >= todayGregorian,
  ).length;
  const pendingApprovalsCount =
    pendingConflictsCount + unverifiedOpenCount + pendingAiDraftsCount;

  return {
    matters: {
      total: matters.length,
      active: activeMatters.length,
      urgentOrHigh: urgentOrHighMatters,
      closedOrArchived: closedOrArchivedMatters,
    },
    clients: {
      total: clients.length,
      active: activeClients,
      onboardingOrPending,
      followUps,
    },
    tasks: {
      totalOpen: openTasks.length,
      todayCount: todayTasksCount,
      overdueCount: overdueTasksCount,
      doneCount: doneTasksCount,
    },
    deadlines: {
      openCount: openDeadlines.length,
      unverifiedOpenCount,
    },
    calendar: {
      todayEventsCount,
      upcomingCount: upcomingEventsCount,
    },
    finance: {
      totalInvoiced,
      totalCollected,
      openReceivables,
      totalExpenses,
      overdueInvoicesCount,
    },
    adminOversight: {
      pendingConflictsCount,
      unverifiedDeadlinesCount: unverifiedOpenCount,
      pendingAiDraftsCount,
      activeStaffCount: activeStaff.length,
      lawyerWorkload,
    },
    workQueues: {
      newInquiriesCount,
      pendingConflictsCount,
      upcomingConsultationsCount,
      unassignedMattersCount,
      unassignedTasksCount,
      upcomingDeadlinesCount,
      overdueTasksCount,
      pendingApprovalsCount,
      onboardingInProgressCount: onboardingOrPending,
    },
  };
}

export function buildCalendarActivityMap(params: {
  calendarEvents: readonly DashboardCalendarEventInput[];
  deadlines: readonly DashboardDeadlineInput[];
  tasks: readonly DashboardTaskInput[];
}): Map<string, DayActivitySummary> {
  const map = new Map<string, DayActivitySummary>();

  const ensure = (dateKey: string): DayActivitySummary => {
    const existing = map.get(dateKey);
    if (existing) return existing;
    const created: DayActivitySummary = {
      eventsCount: 0,
      deadlinesCount: 0,
      tasksCount: 0,
      hasOverdueOrDeadline: false,
    };
    map.set(dateKey, created);
    return created;
  };

  for (const ev of params.calendarEvents) {
    if (ev.status === 'CANCELLED') continue;
    const entry = ensure(ev.dateGregorian);
    entry.eventsCount += 1;
  }

  for (const dl of params.deadlines) {
    if (dl.status !== 'OPEN') continue;
    const entry = ensure(dl.dueDateGregorian);
    entry.deadlinesCount += 1;
    entry.hasOverdueOrDeadline = true;
  }

  for (const t of params.tasks) {
    if (t.status === 'DONE' || t.status === 'CANCELLED') continue;
    const entry = ensure(t.dueDateGregorian);
    entry.tasksCount += 1;
  }

  return map;
}
