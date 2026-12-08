import { describe, expect, it } from 'vitest';
import {
  buildCalendarActivityMap,
  computeDashboardMetrics,
} from '../src/shared/dashboard/dashboardMetrics.ts';
import { findDuplicateClientMatch } from '../src/shared/crm/crmTypes.ts';
import { getJalaliPartsFromGregorian } from '../src/shared/schedule/deadlineCalculator.ts';

describe('dashboardMetrics & CRM duplicate detection', () => {
  it('computes live matter, client, task, deadline, financial, and admin oversight KPIs accurately', () => {
    const today = '2026-12-07';
    const todayJalali = getJalaliPartsFromGregorian(today).jalaliYmd;

    const summary = computeDashboardMetrics({
      todayGregorian: today,
      matters: [
        {
          matterId: 'm1',
          status: 'ACTIVE',
          priority: 'URGENT',
          leadLawyerUid: 'u1',
          leadLawyerName: 'سارا احمدی',
        },
        {
          matterId: 'm2',
          status: 'IN_PROGRESS',
          priority: 'HIGH',
          leadLawyerUid: 'u1',
          leadLawyerName: 'سارا احمدی',
        },
        {
          matterId: 'm3',
          status: 'CLOSED',
          priority: 'NORMAL',
          leadLawyerUid: 'u2',
          leadLawyerName: 'امیر کریمی',
        },
      ],
      clients: [
        {
          clientId: 'c1',
          fullName: 'رضا محمدی',
          category: 'حقوقی',
          lifecycleStage: 'ACTIVE_CLIENT',
          followUpDateJalali: todayJalali,
        },
        {
          clientId: 'c2',
          fullName: 'شرکت پارس',
          category: 'تجاری',
          lifecycleStage: 'ENGAGEMENT_PENDING',
          followUpDateJalali: '1499/01/01',
        },
        {
          clientId: 'c3',
          fullName: 'زهرا حسینی',
          category: 'خانواده',
          lifecycleStage: 'ARCHIVED',
          followUpDateJalali: todayJalali,
        },
      ],
      tasks: [
        {
          taskId: 't1',
          title: 'تنظیم دادخواست',
          status: 'TODO',
          priority: 'URGENT',
          dueDateGregorian: '2026-12-05',
          dueDateJalali: '1405/09/14',
          assigneeUid: 'u1',
          assigneeName: 'سارا احمدی',
        },
        {
          taskId: 't2',
          title: 'تماس با موکل',
          status: 'IN_PROGRESS',
          priority: 'NORMAL',
          dueDateGregorian: today,
          dueDateJalali: todayJalali,
          assigneeUid: 'u2',
          assigneeName: 'امیر کریمی',
        },
        {
          taskId: 't3',
          title: 'ثبت لایحه',
          status: 'DONE',
          priority: 'NORMAL',
          dueDateGregorian: '2026-12-01',
          dueDateJalali: '1405/09/10',
          assigneeUid: 'u1',
          assigneeName: 'سارا احمدی',
        },
      ],
      deadlines: [
        {
          deadlineId: 'd1',
          title: 'مهلت تجدیدنظر',
          status: 'OPEN',
          isVerified: false,
          dueDateGregorian: '2026-12-10',
          dueDateJalali: '1405/09/19',
          matterInternalRef: 'SIN-101',
          sourceType: 'CALCULATED',
        },
        {
          deadlineId: 'd2',
          title: 'مهلت پاسخ',
          status: 'MET',
          isVerified: true,
          dueDateGregorian: '2026-12-02',
          dueDateJalali: '1405/09/11',
          matterInternalRef: 'SIN-102',
          sourceType: 'COURT_SPECIFIED',
        },
      ],
      calendarEvents: [
        {
          eventId: 'e1',
          title: 'جلسه رسیدگی',
          eventKind: 'COURT_HEARING',
          status: 'SCHEDULED',
          dateGregorian: today,
          dateJalali: todayJalali,
          startTime: '10:00',
          assignedLawyerName: 'سارا احمدی',
        },
        {
          eventId: 'e2',
          title: 'جلسه لغوشده',
          eventKind: 'MEETING',
          status: 'CANCELLED',
          dateGregorian: today,
          dateJalali: todayJalali,
          startTime: '12:00',
          assignedLawyerName: 'امیر کریمی',
        },
      ],
      invoices: [
        {
          invoiceId: 'inv1',
          invoiceNumber: 'INV-1',
          status: 'PARTIALLY_PAID',
          totalAmount: 10_000_000,
          paidAmount: 4_000_000,
          refundedAmount: 500_000,
          clientName: 'رضا محمدی',
          dueDateGregorian: '2026-12-01',
          dueDateJalali: '1405/09/10',
        },
        {
          invoiceId: 'inv2',
          invoiceNumber: 'INV-2',
          status: 'DRAFT',
          totalAmount: 5_000_000,
          paidAmount: 0,
          refundedAmount: 0,
          clientName: 'شرکت پارس',
          dueDateGregorian: '2026-12-20',
          dueDateJalali: '1405/09/29',
        },
      ],
      expenses: [{ expenseId: 'exp1', amount: 750_000 }],
      memberships: [
        { uid: 'u1', memberDisplayName: 'سارا احمدی', roles: ['LAWYER'], status: 'ACTIVE' },
        { uid: 'u2', memberDisplayName: 'امیر کریمی', roles: ['LEGAL_ASSISTANT'], status: 'ACTIVE' },
        { uid: 'c_portal', memberDisplayName: 'موکل پورتال', roles: ['CLIENT'], status: 'ACTIVE' },
      ],
      conflictChecks: [
        { checkId: 'chk1', reviewStatus: 'PENDING_HUMAN_REVIEW' },
        { checkId: 'chk2', reviewStatus: 'CLEARED' },
      ],
      aiDrafts: [
        { draftId: 'dr1', status: 'PENDING_LAWYER_REVIEW' },
        { draftId: 'dr2', status: 'FINALIZED' },
      ],
    });

    expect(summary.matters).toEqual({
      total: 3,
      active: 2,
      urgentOrHigh: 2,
      closedOrArchived: 1,
    });
    expect(summary.clients.total).toBe(3);
    expect(summary.clients.active).toBe(1);
    expect(summary.clients.onboardingOrPending).toBe(1);
    expect(summary.clients.followUps).toHaveLength(2);
    expect(summary.clients.followUps[0]?.isDueTodayOrPast).toBe(true);
    expect(summary.clients.followUps[1]?.isDueTodayOrPast).toBe(false);

    expect(summary.tasks).toEqual({
      totalOpen: 2,
      todayCount: 1,
      overdueCount: 1,
      doneCount: 1,
    });
    expect(summary.deadlines).toEqual({
      openCount: 1,
      unverifiedOpenCount: 1,
    });
    expect(summary.calendar).toEqual({
      todayEventsCount: 1,
      upcomingCount: 1,
    });
    expect(summary.finance).toEqual({
      totalInvoiced: 10_000_000,
      totalCollected: 3_500_000,
      openReceivables: 6_500_000,
      totalExpenses: 750_000,
      overdueInvoicesCount: 1,
    });
    expect(summary.adminOversight.pendingConflictsCount).toBe(1);
    expect(summary.adminOversight.unverifiedDeadlinesCount).toBe(1);
    expect(summary.adminOversight.pendingAiDraftsCount).toBe(1);
    expect(summary.adminOversight.activeStaffCount).toBe(2);
    expect(summary.adminOversight.lawyerWorkload[0]).toEqual({
      uid: 'u1',
      displayName: 'سارا احمدی',
      activeMattersCount: 2,
      openTasksCount: 1,
      overdueTasksCount: 1,
    });
  });

  it('aggregates calendar activity markers while excluding cancelled and done items', () => {
    const map = buildCalendarActivityMap({
      calendarEvents: [
        {
          eventId: 'e1',
          title: 'جلسه اول',
          eventKind: 'COURT_HEARING',
          status: 'SCHEDULED',
          dateGregorian: '2026-12-07',
          dateJalali: '1405/09/16',
          startTime: '09:00',
          assignedLawyerName: 'وکیل',
        },
        {
          eventId: 'e2',
          title: 'جلسه لغوشده',
          eventKind: 'MEETING',
          status: 'CANCELLED',
          dateGregorian: '2026-12-07',
          dateJalali: '1405/09/16',
          startTime: '11:00',
          assignedLawyerName: 'وکیل',
        },
      ],
      deadlines: [
        {
          deadlineId: 'd1',
          title: 'مهلت',
          status: 'OPEN',
          isVerified: false,
          dueDateGregorian: '2026-12-07',
          dueDateJalali: '1405/09/16',
          matterInternalRef: 'M-1',
          sourceType: 'CALCULATED',
        },
      ],
      tasks: [
        {
          taskId: 't1',
          title: 'تکمیل‌شده',
          status: 'DONE',
          priority: 'NORMAL',
          dueDateGregorian: '2026-12-07',
          dueDateJalali: '1405/09/16',
          assigneeUid: 'u1',
          assigneeName: 'وکیل',
        },
        {
          taskId: 't2',
          title: 'وظیفه باز',
          status: 'TODO',
          priority: 'HIGH',
          dueDateGregorian: '2026-12-08',
          dueDateJalali: '1405/09/17',
          assigneeUid: 'u1',
          assigneeName: 'وکیل',
        },
      ],
    });

    expect(map.get('2026-12-07')).toEqual({
      eventsCount: 1,
      deadlinesCount: 1,
      tasksCount: 0,
      hasOverdueOrDeadline: true,
    });
    expect(map.get('2026-12-08')).toEqual({
      eventsCount: 0,
      deadlinesCount: 0,
      tasksCount: 1,
      hasOverdueOrDeadline: false,
    });
  });

  it('detects duplicate client records by Persian or Latin nationalId/mobile and honors excludeClientId', () => {
    const existing = [
      {
        clientId: 'cli_1',
        fullName: 'علیرضا کریمی',
        nationalId: '0079421792',
        mobile: '09123456789',
      },
    ];

    const nidMatch = findDuplicateClientMatch(existing, {
      nationalId: '۰۰۷۹۴۲۱۷۹۲',
      mobile: '09120000000',
    });
    expect(nidMatch?.field).toBe('nationalId');
    expect(nidMatch?.client.clientId).toBe('cli_1');

    const mobMatch = findDuplicateClientMatch(existing, {
      mobile: '۰۹۱۲۳۴۵۶۷۸۹',
    });
    expect(mobMatch?.field).toBe('mobile');

    const selfEdit = findDuplicateClientMatch(existing, {
      nationalId: '0079421792',
      mobile: '09123456789',
      excludeClientId: 'cli_1',
    });
    expect(selfEdit).toBeNull();
  });
});
