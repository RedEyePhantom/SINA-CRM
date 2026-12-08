import { describe, expect, it } from 'vitest';
import {
  ASSIGNABLE_FIRM_ROLES,
  ROLE_LABELS_FA,
  SYSTEM_ROLES,
  createFirmSchema,
  createInvitationSchema,
  getRolePermissions,
  hasPermission,
  isStaffRoleList,
  updateProfileSchema,
} from '../src/shared/auth/roles.ts';

describe('RBAC roles and permissions', () => {
  it('defines all 11 specification roles with Persian labels', () => {
    expect(SYSTEM_ROLES).toHaveLength(11);
    for (const role of SYSTEM_ROLES) {
      expect(ROLE_LABELS_FA[role]).toBeTruthy();
      expect(Array.isArray(getRolePermissions(role))).toBe(true);
    }
    expect(ASSIGNABLE_FIRM_ROLES).not.toContain('FIRM_OWNER');
    expect(ASSIGNABLE_FIRM_ROLES).not.toContain('PLATFORM_SUPER_ADMIN');
  });

  it('evaluates role permissions and separates staff from client', () => {
    expect(hasPermission(['FIRM_OWNER'], 'firm.settings.manage')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'firm.invitations.manage')).toBe(true);
    expect(hasPermission(['LAWYER'], 'matter.write')).toBe(true);
    expect(hasPermission(['LAWYER'], 'firm.settings.manage')).toBe(false);
    expect(hasPermission(['CLIENT'], 'client.portal.access')).toBe(true);
    expect(hasPermission(['CLIENT'], 'matter.read')).toBe(false);
    expect(hasPermission(['CLIENT'], 'crm.clients.read')).toBe(false);

    // Phase 3 CRM & Conflict Review boundaries
    expect(hasPermission(['SENIOR_LAWYER'], 'crm.conflicts.review')).toBe(true);
    expect(hasPermission(['LAWYER'], 'crm.conflicts.review')).toBe(true);
    expect(hasPermission(['SECRETARY'], 'crm.conflicts.run')).toBe(true);
    expect(hasPermission(['SECRETARY'], 'crm.conflicts.review')).toBe(false);
    expect(hasPermission(['INTERN'], 'crm.clients.read')).toBe(true);
    expect(hasPermission(['INTERN'], 'crm.clients.write')).toBe(false);
    expect(hasPermission(['FINANCE_OFFICER'], 'crm.consultations.read')).toBe(true);
    expect(hasPermission(['FINANCE_OFFICER'], 'crm.consultations.write')).toBe(false);

    // Phase 4 Matter Transition & Internal Notes boundaries
    expect(hasPermission(['FIRM_ADMIN'], 'matter.read')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'matter.transition')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'matter.notes.read')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'matter.notes.write')).toBe(false);
    expect(hasPermission(['JUNIOR_LAWYER'], 'matter.transition')).toBe(false);
    expect(hasPermission(['JUNIOR_LAWYER'], 'matter.notes.write')).toBe(true);
    expect(hasPermission(['INTERN'], 'matter.notes.read')).toBe(false);
    expect(hasPermission(['CLIENT'], 'matter.notes.read')).toBe(false);
    expect(hasPermission(['CLIENT'], 'matter.transition')).toBe(false);

    // Phase 5 Tasks, Calendar & Deadline Verification boundaries
    expect(hasPermission(['FIRM_OWNER'], 'deadlines.verify')).toBe(true);
    expect(hasPermission(['SENIOR_LAWYER'], 'deadlines.verify')).toBe(true);
    expect(hasPermission(['LAWYER'], 'deadlines.verify')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'deadlines.verify')).toBe(false);
    expect(hasPermission(['JUNIOR_LAWYER'], 'deadlines.verify')).toBe(false);
    expect(hasPermission(['LEGAL_ASSISTANT'], 'deadlines.verify')).toBe(false);
    expect(hasPermission(['SECRETARY'], 'deadlines.verify')).toBe(false);
    expect(hasPermission(['SECRETARY'], 'calendar.write')).toBe(true);
    expect(hasPermission(['SECRETARY'], 'tasks.write')).toBe(true);
    expect(hasPermission(['INTERN'], 'tasks.write')).toBe(true);
    expect(hasPermission(['INTERN'], 'calendar.write')).toBe(false);
    expect(hasPermission(['CLIENT'], 'tasks.read')).toBe(false);
    expect(hasPermission(['CLIENT'], 'calendar.write')).toBe(false);

    // Phase 6 Document Vault, Visibility Ceiling & OCR boundaries
    expect(hasPermission(['FIRM_OWNER'], 'documents.visibility.manage')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'documents.visibility.manage')).toBe(true);
    expect(hasPermission(['SENIOR_LAWYER'], 'documents.visibility.manage')).toBe(true);
    expect(hasPermission(['LAWYER'], 'documents.visibility.manage')).toBe(true);
    expect(hasPermission(['JUNIOR_LAWYER'], 'documents.visibility.manage')).toBe(false);
    expect(hasPermission(['LEGAL_ASSISTANT'], 'documents.visibility.manage')).toBe(false);
    expect(hasPermission(['SECRETARY'], 'documents.visibility.manage')).toBe(false);
    expect(hasPermission(['INTERN'], 'documents.visibility.manage')).toBe(false);
    expect(hasPermission(['FINANCE_OFFICER'], 'documents.visibility.manage')).toBe(false);
    expect(hasPermission(['INTERN'], 'documents.write')).toBe(true);
    expect(hasPermission(['INTERN'], 'documents.ocr.run')).toBe(false);
    expect(hasPermission(['SECRETARY'], 'documents.ocr.run')).toBe(true);
    expect(hasPermission(['FINANCE_OFFICER'], 'documents.read')).toBe(true);
    expect(hasPermission(['FINANCE_OFFICER'], 'documents.write')).toBe(false);
    expect(hasPermission(['CLIENT'], 'documents.read')).toBe(false);

    // Phase 7 Messaging & Notification boundaries
    expect(hasPermission(['INTERN'], 'messages.internal.write')).toBe(true);
    expect(hasPermission(['INTERN'], 'messages.client.read')).toBe(false);
    expect(hasPermission(['INTERN'], 'messages.client.write')).toBe(false);
    expect(hasPermission(['FINANCE_OFFICER'], 'messages.client.read')).toBe(true);
    expect(hasPermission(['FINANCE_OFFICER'], 'messages.client.write')).toBe(true);
    expect(hasPermission(['CLIENT'], 'messages.internal.read')).toBe(false);
    expect(hasPermission(['CLIENT'], 'notifications.read')).toBe(true);

    // Phase 8 Finance & Sandbox Payments boundaries
    expect(hasPermission(['FIRM_OWNER'], 'finance.manage')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'finance.manage')).toBe(true);
    expect(hasPermission(['FINANCE_OFFICER'], 'finance.manage')).toBe(true);
    expect(hasPermission(['FINANCE_OFFICER'], 'finance.read')).toBe(true);
    expect(hasPermission(['SENIOR_LAWYER'], 'finance.read')).toBe(true);
    expect(hasPermission(['SENIOR_LAWYER'], 'finance.manage')).toBe(false);
    expect(hasPermission(['LAWYER'], 'finance.read')).toBe(true);
    expect(hasPermission(['LAWYER'], 'finance.manage')).toBe(false);
    expect(hasPermission(['JUNIOR_LAWYER'], 'finance.read')).toBe(false);
    expect(hasPermission(['SECRETARY'], 'finance.read')).toBe(false);
    expect(hasPermission(['INTERN'], 'finance.read')).toBe(false);
    expect(hasPermission(['CLIENT'], 'finance.read')).toBe(false);
    expect(hasPermission(['CLIENT'], 'finance.manage')).toBe(false);
    expect(hasPermission(['CLIENT'], 'finance.portal.own')).toBe(true);

    // Phase 9 AI Assistant, Governance & Human Approval boundaries
    expect(hasPermission(['FIRM_OWNER'], 'ai.config.manage')).toBe(true);
    expect(hasPermission(['FIRM_OWNER'], 'ai.assistant.use')).toBe(true);
    expect(hasPermission(['FIRM_OWNER'], 'ai.draft.approve')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'ai.config.manage')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'ai.assistant.use')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'ai.draft.approve')).toBe(false);
    expect(hasPermission(['SENIOR_LAWYER'], 'ai.assistant.use')).toBe(true);
    expect(hasPermission(['SENIOR_LAWYER'], 'ai.draft.approve')).toBe(true);
    expect(hasPermission(['LAWYER'], 'ai.assistant.use')).toBe(true);
    expect(hasPermission(['LAWYER'], 'ai.draft.approve')).toBe(true);
    expect(hasPermission(['JUNIOR_LAWYER'], 'ai.assistant.use')).toBe(true);
    expect(hasPermission(['JUNIOR_LAWYER'], 'ai.draft.approve')).toBe(false);
    expect(hasPermission(['LEGAL_ASSISTANT'], 'ai.assistant.use')).toBe(true);
    expect(hasPermission(['LEGAL_ASSISTANT'], 'ai.draft.approve')).toBe(false);
    expect(hasPermission(['INTERN'], 'ai.assistant.use')).toBe(false);
    expect(hasPermission(['SECRETARY'], 'ai.assistant.use')).toBe(false);
    expect(hasPermission(['FINANCE_OFFICER'], 'ai.assistant.use')).toBe(false);
    expect(hasPermission(['CLIENT'], 'ai.assistant.use')).toBe(false);

    // Phase 10 Legal Knowledge Base & RAG verification boundaries
    expect(hasPermission(['FIRM_OWNER'], 'ai.knowledge.write')).toBe(true);
    expect(hasPermission(['FIRM_OWNER'], 'ai.knowledge.verify')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'ai.knowledge.write')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'ai.knowledge.verify')).toBe(true);
    expect(hasPermission(['SENIOR_LAWYER'], 'ai.knowledge.verify')).toBe(true);
    expect(hasPermission(['LAWYER'], 'ai.knowledge.verify')).toBe(true);
    expect(hasPermission(['JUNIOR_LAWYER'], 'ai.knowledge.write')).toBe(true);
    expect(hasPermission(['JUNIOR_LAWYER'], 'ai.knowledge.verify')).toBe(false);
    expect(hasPermission(['LEGAL_ASSISTANT'], 'ai.knowledge.write')).toBe(true);
    expect(hasPermission(['LEGAL_ASSISTANT'], 'ai.knowledge.verify')).toBe(false);
    expect(hasPermission(['INTERN'], 'ai.knowledge.write')).toBe(false);
    expect(hasPermission(['SECRETARY'], 'ai.knowledge.write')).toBe(false);
    expect(hasPermission(['FINANCE_OFFICER'], 'ai.knowledge.write')).toBe(false);
    expect(hasPermission(['CLIENT'], 'ai.knowledge.write')).toBe(false);
    expect(hasPermission(['CLIENT'], 'ai.knowledge.verify')).toBe(false);

    // Phase 12 Role-Scoped Reporting boundaries
    expect(hasPermission(['FIRM_OWNER'], 'reports.firm.read')).toBe(true);
    expect(hasPermission(['FIRM_ADMIN'], 'reports.firm.read')).toBe(true);
    expect(hasPermission(['SENIOR_LAWYER'], 'reports.team.read')).toBe(true);
    expect(hasPermission(['SENIOR_LAWYER'], 'reports.firm.read')).toBe(false);
    expect(hasPermission(['LAWYER'], 'reports.own.read')).toBe(true);
    expect(hasPermission(['LAWYER'], 'reports.team.read')).toBe(false);
    expect(hasPermission(['JUNIOR_LAWYER'], 'reports.own.read')).toBe(true);
    expect(hasPermission(['FINANCE_OFFICER'], 'reports.finance.read')).toBe(true);
    expect(hasPermission(['FINANCE_OFFICER'], 'reports.firm.read')).toBe(false);
    expect(hasPermission(['SECRETARY'], 'reports.schedule.read')).toBe(true);
    expect(hasPermission(['SECRETARY'], 'reports.finance.read')).toBe(false);
    expect(hasPermission(['CLIENT'], 'reports.own.read')).toBe(false);

    expect(isStaffRoleList(['CLIENT'])).toBe(false);
    expect(isStaffRoleList(['LAWYER'])).toBe(true);
    expect(isStaffRoleList(['CLIENT', 'LEGAL_ASSISTANT'])).toBe(true);
  });
});

describe('Identity and tenant Zod schemas', () => {
  it('validates createFirmSchema against slug, type, and currency constraints', () => {
    const valid = createFirmSchema.safeParse({
      name: 'موسسه حقوقی عدل و داد',
      slug: 'Adl-Law-01',
      firmType: 'LAW_FIRM',
      currencyUnit: 'IRT',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.slug).toBe('adl-law-01');
    }

    const badSlug = createFirmSchema.safeParse({
      name: 'موسسه آزمایشی',
      slug: 'موسسه!',
      firmType: 'LAW_FIRM',
      currencyUnit: 'IRR',
    });
    expect(badSlug.success).toBe(false);
  });

  it('normalizes Persian digits and validates profile mobile and national ID', () => {
    const valid = updateProfileSchema.safeParse({
      displayName: 'علیرضا محمدی',
      workspacePreference: 'LAWYER',
      mobile: '۰۹۱۲۳۴۵۶۷۸۹',
      nationalId: '۰۰۷۹۴۲۱۷۹۲',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.mobile).toBe('09123456789');
      expect(valid.data.nationalId).toBe('0079421792');
    }

    const invalidNationalId = updateProfileSchema.safeParse({
      displayName: 'علیرضا محمدی',
      workspacePreference: 'LAWYER',
      mobile: '09123456789',
      nationalId: '0079421791',
    });
    expect(invalidNationalId.success).toBe(false);
  });

  it('prevents inviting FIRM_OWNER and validates invitee email', () => {
    const allowed = createInvitationSchema.safeParse({
      inviteeEmail: 'counsel@example.com',
      role: 'SENIOR_LAWYER',
    });
    expect(allowed.success).toBe(true);

    const blockedOwner = createInvitationSchema.safeParse({
      inviteeEmail: 'owner@example.com',
      role: 'FIRM_OWNER',
    });
    expect(blockedOwner.success).toBe(false);
  });
});
