import { z } from 'zod';
import type { LocaleMode } from '../localization/locale.ts';
import { toLatinDigits } from '../localization/jalali.ts';
import {
  iranianMobileSchema,
  iranianNationalIdSchema,
  nonEmptyPersianTextSchema,
  safeEmailSchema,
} from '../validation/primitives.ts';

export const SYSTEM_ROLES = [
  'PLATFORM_SUPER_ADMIN',
  'FIRM_OWNER',
  'FIRM_ADMIN',
  'SENIOR_LAWYER',
  'LAWYER',
  'JUNIOR_LAWYER',
  'LEGAL_ASSISTANT',
  'INTERN',
  'SECRETARY',
  'FINANCE_OFFICER',
  'CLIENT',
] as const;

export type SystemRole = (typeof SYSTEM_ROLES)[number];

export const ASSIGNABLE_FIRM_ROLES = [
  'FIRM_ADMIN',
  'SENIOR_LAWYER',
  'LAWYER',
  'JUNIOR_LAWYER',
  'LEGAL_ASSISTANT',
  'INTERN',
  'SECRETARY',
  'FINANCE_OFFICER',
  'CLIENT',
] as const;

export type AssignableFirmRole = (typeof ASSIGNABLE_FIRM_ROLES)[number];

export const ROLE_LABELS_FA: Record<SystemRole, string> = {
  PLATFORM_SUPER_ADMIN: 'مدیر ارشد سامانه',
  FIRM_OWNER: 'مالک موسسه',
  FIRM_ADMIN: 'مدیر موسسه',
  SENIOR_LAWYER: 'وکیل ارشد',
  LAWYER: 'وکیل پایه یک',
  JUNIOR_LAWYER: 'وکیل کارآموز / پایه دو',
  LEGAL_ASSISTANT: 'دستیار حقوقی',
  INTERN: 'کارآموز',
  SECRETARY: 'منشی / پذیرش',
  FINANCE_OFFICER: 'مسئول مالی',
  CLIENT: 'موکل',
};

export const ROLE_LABELS_EN: Record<SystemRole, string> = {
  PLATFORM_SUPER_ADMIN: 'Platform Super Admin',
  FIRM_OWNER: 'Firm Owner',
  FIRM_ADMIN: 'Firm Administrator',
  SENIOR_LAWYER: 'Senior Counsel',
  LAWYER: 'Attorney at Law',
  JUNIOR_LAWYER: 'Associate / Junior Counsel',
  LEGAL_ASSISTANT: 'Legal Assistant',
  INTERN: 'Legal Intern',
  SECRETARY: 'Intake & Secretary',
  FINANCE_OFFICER: 'Finance Officer',
  CLIENT: 'Client',
};

export function getRoleLabel(role: string, locale: LocaleMode = 'fa'): string {
  const dict = locale === 'en' ? ROLE_LABELS_EN : ROLE_LABELS_FA;
  return dict[role as SystemRole] ?? role;
}

export type PermissionCode =
  | 'firm.settings.manage'
  | 'firm.data.manage'
  | 'firm.members.manage'
  | 'firm.invitations.manage'
  | 'firm.audit.read'
  | 'firm.audit.view_own'
  | 'crm.clients.read'
  | 'crm.clients.write'
  | 'crm.inquiries.read'
  | 'crm.inquiries.write'
  | 'crm.conflicts.run'
  | 'crm.conflicts.review'
  | 'crm.consultations.read'
  | 'crm.consultations.write'
  | 'matter.read'
  | 'matter.write'
  | 'matter.temporary.create'
  | 'matter.transition'
  | 'matter.assignments.manage'
  | 'matter.notes.read'
  | 'matter.notes.write'
  | 'tasks.read'
  | 'tasks.write'
  | 'deadlines.verify'
  | 'calendar.read'
  | 'calendar.write'
  | 'documents.read'
  | 'documents.write'
  | 'documents.visibility.manage'
  | 'documents.ocr.run'
  | 'messages.internal.read'
  | 'messages.internal.write'
  | 'messages.client.read'
  | 'messages.client.write'
  | 'notifications.read'
  | 'finance.read'
  | 'finance.manage'
  | 'finance.portal.own'
  | 'ai.config.manage'
  | 'ai.assistant.use'
  | 'ai.draft.approve'
  | 'ai.knowledge.write'
  | 'ai.knowledge.verify'
  | 'reports.firm.read'
  | 'reports.team.read'
  | 'reports.own.read'
  | 'reports.finance.read'
  | 'reports.schedule.read'
  | 'client.portal.access';

const ROLE_PERMISSIONS: Record<SystemRole, readonly PermissionCode[]> = {
  PLATFORM_SUPER_ADMIN: ['firm.audit.read'],
  FIRM_OWNER: [
    'firm.settings.manage',
    'firm.data.manage',
    'firm.members.manage',
    'firm.invitations.manage',
    'firm.audit.read',
    'firm.audit.view_own',
    'crm.clients.read',
    'crm.clients.write',
    'crm.inquiries.read',
    'crm.inquiries.write',
    'crm.conflicts.run',
    'crm.conflicts.review',
    'crm.consultations.read',
    'crm.consultations.write',
    'matter.read',
    'matter.write',
    'matter.temporary.create',
    'matter.transition',
    'matter.assignments.manage',
    'matter.notes.read',
    'matter.notes.write',
    'tasks.read',
    'tasks.write',
    'deadlines.verify',
    'calendar.read',
    'calendar.write',
    'documents.read',
    'documents.write',
    'documents.visibility.manage',
    'documents.ocr.run',
    'messages.internal.read',
    'messages.internal.write',
    'messages.client.read',
    'messages.client.write',
    'notifications.read',
    'finance.read',
    'finance.manage',
    'ai.config.manage',
    'ai.assistant.use',
    'ai.draft.approve',
    'ai.knowledge.write',
    'ai.knowledge.verify',
    'reports.firm.read',
    'reports.team.read',
    'reports.own.read',
    'reports.finance.read',
    'reports.schedule.read',
  ],
  FIRM_ADMIN: [
    'firm.settings.manage',
    'firm.data.manage',
    'firm.members.manage',
    'firm.invitations.manage',
    'firm.audit.read',
    'firm.audit.view_own',
    'crm.clients.read',
    'crm.clients.write',
    'crm.inquiries.read',
    'crm.inquiries.write',
    'crm.conflicts.run',
    'crm.conflicts.review',
    'crm.consultations.read',
    'crm.consultations.write',
    'matter.read',
    'matter.write',
    'matter.temporary.create',
    'matter.transition',
    'matter.assignments.manage',
    'matter.notes.read',
    'tasks.read',
    'tasks.write',
    'calendar.read',
    'calendar.write',
    'documents.read',
    'documents.write',
    'documents.visibility.manage',
    'documents.ocr.run',
    'messages.internal.read',
    'messages.internal.write',
    'messages.client.read',
    'messages.client.write',
    'notifications.read',
    'finance.read',
    'finance.manage',
    'ai.config.manage',
    'ai.assistant.use',
    'ai.knowledge.write',
    'ai.knowledge.verify',
    'reports.firm.read',
    'reports.team.read',
    'reports.own.read',
    'reports.finance.read',
    'reports.schedule.read',
  ],
  SENIOR_LAWYER: [
    'firm.audit.view_own',
    'crm.clients.read',
    'crm.clients.write',
    'crm.inquiries.read',
    'crm.inquiries.write',
    'crm.conflicts.run',
    'crm.conflicts.review',
    'crm.consultations.read',
    'crm.consultations.write',
    'matter.read',
    'matter.write',
    'matter.temporary.create',
    'matter.transition',
    'matter.assignments.manage',
    'matter.notes.read',
    'matter.notes.write',
    'tasks.read',
    'tasks.write',
    'deadlines.verify',
    'calendar.read',
    'calendar.write',
    'documents.read',
    'documents.write',
    'documents.visibility.manage',
    'documents.ocr.run',
    'messages.internal.read',
    'messages.internal.write',
    'messages.client.read',
    'messages.client.write',
    'notifications.read',
    'finance.read',
    'ai.assistant.use',
    'ai.draft.approve',
    'ai.knowledge.write',
    'ai.knowledge.verify',
    'reports.team.read',
    'reports.own.read',
    'reports.finance.read',
    'reports.schedule.read',
  ],
  LAWYER: [
    'firm.audit.view_own',
    'crm.clients.read',
    'crm.clients.write',
    'crm.inquiries.read',
    'crm.inquiries.write',
    'crm.conflicts.run',
    'crm.conflicts.review',
    'crm.consultations.read',
    'crm.consultations.write',
    'matter.read',
    'matter.write',
    'matter.transition',
    'matter.notes.read',
    'matter.notes.write',
    'tasks.read',
    'tasks.write',
    'deadlines.verify',
    'calendar.read',
    'calendar.write',
    'documents.read',
    'documents.write',
    'documents.visibility.manage',
    'documents.ocr.run',
    'messages.internal.read',
    'messages.internal.write',
    'messages.client.read',
    'messages.client.write',
    'notifications.read',
    'finance.read',
    'ai.assistant.use',
    'ai.draft.approve',
    'ai.knowledge.write',
    'ai.knowledge.verify',
    'reports.own.read',
    'reports.finance.read',
    'reports.schedule.read',
  ],
  JUNIOR_LAWYER: [
    'firm.audit.view_own',
    'crm.clients.read',
    'crm.clients.write',
    'crm.inquiries.read',
    'crm.inquiries.write',
    'crm.conflicts.run',
    'crm.consultations.read',
    'crm.consultations.write',
    'matter.read',
    'matter.write',
    'matter.notes.read',
    'matter.notes.write',
    'tasks.read',
    'tasks.write',
    'calendar.read',
    'calendar.write',
    'documents.read',
    'documents.write',
    'documents.ocr.run',
    'messages.internal.read',
    'messages.internal.write',
    'messages.client.read',
    'messages.client.write',
    'notifications.read',
    'ai.assistant.use',
    'ai.knowledge.write',
    'reports.own.read',
  ],
  LEGAL_ASSISTANT: [
    'firm.audit.view_own',
    'crm.clients.read',
    'crm.clients.write',
    'crm.inquiries.read',
    'crm.inquiries.write',
    'crm.conflicts.run',
    'crm.consultations.read',
    'crm.consultations.write',
    'matter.read',
    'matter.write',
    'matter.notes.read',
    'matter.notes.write',
    'tasks.read',
    'tasks.write',
    'calendar.read',
    'calendar.write',
    'documents.read',
    'documents.write',
    'documents.ocr.run',
    'messages.internal.read',
    'messages.internal.write',
    'messages.client.read',
    'messages.client.write',
    'notifications.read',
    'ai.assistant.use',
    'ai.knowledge.write',
  ],
  INTERN: [
    'firm.audit.view_own',
    'crm.clients.read',
    'crm.inquiries.read',
    'crm.consultations.read',
    'matter.read',
    'tasks.read',
    'tasks.write',
    'calendar.read',
    'documents.read',
    'documents.write',
    'messages.internal.read',
    'messages.internal.write',
    'notifications.read',
  ],
  SECRETARY: [
    'firm.audit.view_own',
    'crm.clients.read',
    'crm.clients.write',
    'crm.inquiries.read',
    'crm.inquiries.write',
    'crm.conflicts.run',
    'crm.consultations.read',
    'crm.consultations.write',
    'matter.read',
    'tasks.read',
    'tasks.write',
    'calendar.read',
    'calendar.write',
    'documents.read',
    'documents.write',
    'documents.ocr.run',
    'messages.internal.read',
    'messages.internal.write',
    'messages.client.read',
    'messages.client.write',
    'notifications.read',
    'reports.schedule.read',
  ],
  FINANCE_OFFICER: [
    'firm.audit.view_own',
    'crm.clients.read',
    'crm.consultations.read',
    'matter.read',
    'documents.read',
    'messages.internal.read',
    'messages.client.read',
    'messages.client.write',
    'notifications.read',
    'finance.read',
    'finance.manage',
    'reports.finance.read',
  ],
  CLIENT: ['client.portal.access', 'notifications.read', 'finance.portal.own'],
};

export function hasPermission(roles: readonly string[], permission: PermissionCode): boolean {
  for (const role of roles) {
    const perms = ROLE_PERMISSIONS[role as SystemRole];
    if (perms?.includes(permission)) {
      return true;
    }
  }
  return false;
}

export function getRolePermissions(role: SystemRole): readonly PermissionCode[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function isStaffRoleList(roles: readonly string[]): boolean {
  return roles.some((r) => r !== 'CLIENT');
}

// Validation schemas synchronized with firebase-blueprint.json bounds
export const createFirmSchema = z.object({
  name: nonEmptyPersianTextSchema(2, 160),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'شناسه یکتای موسسه باید حداقل ۲ کاراکتر انگلیسی باشد.')
    .max(80, 'شناسه یکتای موسسه نباید بیش از ۸۰ کاراکتر باشد.')
    .regex(/^[a-z0-9-]+$/, 'شناسه یکتا فقط می‌تواند شامل حروف کوچک انگلیسی، عدد و خط تیره باشد.'),
  firmType: z.enum(['LAW_FIRM', 'SOLO_PRACTICE', 'LEGAL_INSTITUTE']),
  currencyUnit: z.enum(['IRR', 'IRT']),
});

export const updateProfileSchema = z.object({
  displayName: nonEmptyPersianTextSchema(2, 120),
  workspacePreference: z.enum(['LAWYER', 'CLIENT']),
  mobile: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v === '' || iranianMobileSchema.safeParse(v).success, {
      message: 'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.',
    }),
  nationalId: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v === '' || iranianNationalIdSchema.safeParse(v).success, {
      message: 'شناسه ملی ۱۰ رقمی معتبر نیست.',
    }),
});

export const createInvitationSchema = z.object({
  inviteeEmail: safeEmailSchema.refine((e) => e.length <= 254, 'ایمیل بیش از حد مجاز طولانی است.'),
  role: z.enum(ASSIGNABLE_FIRM_ROLES),
});
