import { describe, expect, it } from 'vitest';
import {
  buildAiGovernanceReport,
  buildCsvDocument,
  buildFinanceAnalyticsReport,
  buildLawyerWorkloadReport,
  buildMatterAnalyticsReport,
  buildScheduleComplianceReport,
  getAllowedReportTabs,
  sanitizeCsvCell,
} from '../src/shared/reports/reportTypes.ts';

describe('Phase 12 role-scoped report tab gating', () => {
  it('enforces exact PERMISSION_MATRIX report tab scopes per role', () => {
    expect(getAllowedReportTabs(['FIRM_OWNER'])).toEqual([
      'executive',
      'matters',
      'workload',
      'schedule',
      'finance',
      'ai',
      'audit',
    ]);
    expect(getAllowedReportTabs(['FIRM_ADMIN'])).toEqual([
      'executive',
      'matters',
      'workload',
      'schedule',
      'finance',
      'ai',
      'audit',
    ]);
    expect(getAllowedReportTabs(['SENIOR_LAWYER'])).toEqual([
      'executive',
      'matters',
      'workload',
      'schedule',
      'finance',
      'ai',
    ]);
    expect(getAllowedReportTabs(['LAWYER'])).toEqual([
      'executive',
      'matters',
      'workload',
      'schedule',
      'finance',
      'ai',
    ]);
    expect(getAllowedReportTabs(['JUNIOR_LAWYER'])).toEqual([
      'matters',
      'workload',
      'schedule',
      'ai',
    ]);
    expect(getAllowedReportTabs(['FINANCE_OFFICER'])).toEqual(['finance']);
    expect(getAllowedReportTabs(['SECRETARY'])).toEqual(['schedule']);
    expect(getAllowedReportTabs(['LEGAL_ASSISTANT'])).toEqual([]);
    expect(getAllowedReportTabs(['INTERN'])).toEqual([]);
    expect(getAllowedReportTabs(['CLIENT'])).toEqual([]);
  });
});

describe('Phase 12 pure analytics aggregations', () => {
  const nowMs = Date.UTC(2026, 11, 6);
  const oldMs = nowMs - 120 * 86_400_000;

  it('computes matter lifecycle breakdowns and timeframe filtering accurately', () => {
    const matters = [
      {
        matterId: 'm1',
        category: 'CIVIL' as const,
        status: 'ACTIVE' as const,
        priority: 'HIGH' as const,
        isTemporary: false,
        leadLawyerUid: 'u1',
        createdAtMs: nowMs - 5 * 86_400_000,
      },
      {
        matterId: 'm2',
        category: 'CIVIL' as const,
        status: 'CLOSED' as const,
        priority: 'NORMAL' as const,
        isTemporary: true,
        leadLawyerUid: 'u1',
        createdAtMs: nowMs - 2 * 86_400_000,
      },
      {
        matterId: 'm3',
        category: 'CRIMINAL' as const,
        status: 'ARCHIVED' as const,
        priority: 'URGENT' as const,
        isTemporary: false,
        leadLawyerUid: 'u2',
        createdAtMs: oldMs,
      },
    ];

    const allReport = buildMatterAnalyticsReport(matters, 'ALL', nowMs);
    expect(allReport.totalMatters).toBe(3);
    expect(allReport.activeMatters).toBe(1);
    expect(allReport.closedOrArchivedMatters).toBe(2);
    expect(allReport.temporaryMatters).toBe(1);
    expect(allReport.officialMatters).toBe(2);
    expect(allReport.completionRatePercent).toBe(67);

    const thirtyDaysReport = buildMatterAnalyticsReport(matters, '30D', nowMs);
    expect(thirtyDaysReport.totalMatters).toBe(2);
    expect(thirtyDaysReport.byCategory[0]?.key).toBe('CIVIL');
  });

  it('computes lawyer workload respecting own vs team scope without ratings', () => {
    const memberships = [
      { uid: 'u1', memberDisplayName: 'وکیل یک', roles: ['SENIOR_LAWYER' as const], status: 'ACTIVE' as const },
      { uid: 'u2', memberDisplayName: 'وکیل دو', roles: ['LAWYER' as const], status: 'ACTIVE' as const },
      { uid: 'c1', memberDisplayName: 'موکل یک', roles: ['CLIENT' as const], status: 'ACTIVE' as const },
    ];
    const matters = [
      {
        matterId: 'm1',
        category: 'CIVIL' as const,
        status: 'ACTIVE' as const,
        priority: 'NORMAL' as const,
        isTemporary: false,
        leadLawyerUid: 'u1',
      },
      {
        matterId: 'm2',
        category: 'FAMILY' as const,
        status: 'CLOSED' as const,
        priority: 'LOW' as const,
        isTemporary: false,
        leadLawyerUid: 'u2',
      },
    ];
    const tasks = [
      { taskId: 't1', assigneeUid: 'u1', status: 'TODO' as const, dueDateGregorian: '2026-12-01' },
      { taskId: 't2', assigneeUid: 'u1', status: 'DONE' as const, dueDateGregorian: '2026-12-01' },
    ];
    const deadlines = [
      {
        deadlineId: 'd1',
        responsibleUid: 'u1',
        sourceType: 'CALCULATED' as const,
        status: 'OPEN' as const,
        isVerified: false,
        dueDateGregorian: '2026-12-10',
      },
    ];
    const calendarEvents = [
      {
        eventId: 'e1',
        assignedLawyerUid: 'u1',
        eventKind: 'COURT_HEARING' as const,
        status: 'SCHEDULED' as const,
        dateGregorian: '2026-12-08',
      },
    ];
    const drafts = [
      { draftId: 'dr1', createdByUid: 'u1', status: 'PENDING_LAWYER_REVIEW' as const },
    ];

    const teamRows = buildLawyerWorkloadReport({
      memberships,
      matters,
      tasks,
      deadlines,
      calendarEvents,
      drafts,
      todayGregorian: '2026-12-06',
      includeAllTeam: true,
      currentUid: 'u2',
    });
    expect(teamRows).toHaveLength(2);
    expect(teamRows[0].uid).toBe('u1');
    expect(teamRows[0].overdueTasksCount).toBe(1);
    expect(teamRows[0].unverifiedDeadlinesCount).toBe(1);
    expect(teamRows[0].upcomingHearingsCount).toBe(1);
    expect(teamRows[0].pendingAiDraftsCount).toBe(1);

    const ownRows = buildLawyerWorkloadReport({
      memberships,
      matters,
      tasks,
      deadlines,
      calendarEvents,
      drafts,
      todayGregorian: '2026-12-06',
      includeAllTeam: false,
      currentUid: 'u2',
    });
    expect(ownRows).toHaveLength(1);
    expect(ownRows[0].uid).toBe('u2');
    expect(ownRows[0].closedMattersCount).toBe(1);
  });

  it('computes schedule, finance integer cashflow, and AI governance metrics accurately', () => {
    const schedule = buildScheduleComplianceReport({
      tasks: [
        { taskId: 't1', assigneeUid: 'u1', status: 'DONE', dueDateGregorian: '2026-12-05' },
        { taskId: 't2', assigneeUid: 'u1', status: 'TODO', dueDateGregorian: '2026-12-01' },
      ],
      deadlines: [
        {
          deadlineId: 'd1',
          responsibleUid: 'u1',
          sourceType: 'CALCULATED',
          status: 'OPEN',
          isVerified: false,
          dueDateGregorian: '2026-12-10',
        },
      ],
      calendarEvents: [
        {
          eventId: 'e1',
          assignedLawyerUid: 'u1',
          eventKind: 'COURT_HEARING',
          status: 'SCHEDULED',
          dateGregorian: '2026-12-09',
        },
      ],
      todayGregorian: '2026-12-06',
    });
    expect(schedule.taskCompletionRatePercent).toBe(50);
    expect(schedule.overdueTasks).toBe(1);
    expect(schedule.unverifiedCalculatedDeadlines).toBe(1);
    expect(schedule.upcomingHearingsCount).toBe(1);

    const finance = buildFinanceAnalyticsReport({
      currencyUnit: 'IRT',
      invoices: [
        {
          invoiceId: 'i1',
          invoiceType: 'LEGAL_FEES',
          status: 'PARTIALLY_PAID',
          totalAmount: 10_000_000,
          paidAmount: 6_000_000,
          refundedAmount: 0,
        },
        {
          invoiceId: 'i2',
          invoiceType: 'RETAINER',
          status: 'VOID',
          totalAmount: 5_000_000,
          paidAmount: 0,
          refundedAmount: 0,
        },
      ],
      expenses: [
        { expenseId: 'ex1', category: 'COURT_FEE', status: 'RECORDED', amount: 1_000_000 },
      ],
      installments: [{ status: 'OVERDUE' }],
    });
    expect(finance.totalInvoiced).toBe(10_000_000);
    expect(finance.totalCollected).toBe(6_000_000);
    expect(finance.totalOutstanding).toBe(4_000_000);
    expect(finance.netCashflow).toBe(5_000_000);
    expect(finance.collectionRatePercent).toBe(60);
    expect(finance.overdueInstallmentsCount).toBe(1);

    const ai = buildAiGovernanceReport({
      usageLogs: [
        { logId: 'l1', consentAcknowledged: true, contextItemCount: 3 },
        { logId: 'l2', consentAcknowledged: true, contextItemCount: 0 },
      ],
      drafts: [
        { draftId: 'dr1', createdByUid: 'u1', status: 'FINALIZED' },
        { draftId: 'dr2', createdByUid: 'u1', status: 'PENDING_LAWYER_REVIEW' },
      ],
    });
    expect(ai.totalInvocations).toBe(2);
    expect(ai.consentVerifiedInvocations).toBe(2);
    expect(ai.groundedContextInvocations).toBe(1);
    expect(ai.finalizedDrafts).toBe(1);
    expect(ai.pendingReviewDrafts).toBe(1);
    expect(ai.zeroAutonomousFilingsEnforced).toBe(true);
  });

  it('neutralizes CSV formula injection and outputs UTF-8 BOM for Persian spreadsheets', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(sanitizeCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(sanitizeCsvCell('-100')).toBe("'-100");
    expect(sanitizeCsvCell('@alert')).toBe("'@alert");
    expect(sanitizeCsvCell('متن، عادی')).toBe('متن، عادی');
    expect(sanitizeCsvCell('متن, عادی')).toBe('"متن, عادی"');

    const doc = buildCsvDocument(['ستون اول', 'ستون دوم'], [['پرونده الف', '=HYPERLINK("bad")']]);
    expect(doc.startsWith('\uFEFF')).toBe(true);
    expect(doc).toContain(`"'=HYPERLINK(""bad"")"`);
  });
});
