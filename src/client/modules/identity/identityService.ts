import type { User } from 'firebase/auth';
import type { Timestamp } from 'firebase/firestore';
import type { CurrencyUnit } from '../../../shared/localization/currency.ts';
import type { AssignableFirmRole, SystemRole } from '../../../shared/auth/roles.ts';
import { fetchApiWithTimeout } from '../../lib/apiClient.ts';
import {
  assertFirmScopeContext,
  assertValidResourceId,
  ClientRepositoryError,
  defaultFirmRepository,
  type FirmRepository,
} from '../../lib/firestoreRepository.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  workspacePreference: 'LAWYER' | 'CLIENT';
  accountStatus: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserPrivateInfoDoc {
  uid: string;
  email: string;
  mobile?: string;
  nationalId?: string;
  updatedAt?: Timestamp;
}

export interface UserSessionDoc {
  sessionId: string;
  uid: string;
  deviceLabel: string;
  status: 'ACTIVE' | 'REVOKED';
  createdAt?: Timestamp;
  lastActiveAt?: Timestamp;
}

export interface UserFirmLinkDoc {
  uid: string;
  firmId: string;
  firmName: string;
  roles: SystemRole[];
  status: 'ACTIVE' | 'SUSPENDED';
  joinedAt?: Timestamp;
}

export interface FirmDoc {
  firmId: string;
  name: string;
  slug: string;
  firmType: 'LAW_FIRM' | 'SOLO_PRACTICE' | 'LEGAL_INSTITUTE';
  currencyUnit: CurrencyUnit;
  ownerUid: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FirmMembershipDoc {
  uid: string;
  firmId: string;
  firmOwnerUid: string;
  memberDisplayName: string;
  memberEmail: string;
  roles: SystemRole[];
  status: 'ACTIVE' | 'SUSPENDED';
  invitationId?: string;
  joinedAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface InvitationDoc {
  invitationId: string;
  firmId: string;
  firmName: string;
  firmOwnerUid: string;
  inviteeEmail: string;
  invitedByUid: string;
  roles: SystemRole[];
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED';
  acceptedByUid?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AuditLogDoc {
  logId: string;
  firmId?: string;
  firmOwnerUid?: string;
  actorUid: string;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
  summary: string;
  createdAt?: Timestamp;
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') {
    return 'مرورگر وب';
  }
  const ua = navigator.userAgent;
  if (ua.includes('Edg')) return 'مرورگر Edge';
  if (ua.includes('Chrome')) return 'مرورگر Chrome';
  if (ua.includes('Firefox')) return 'مرورگر Firefox';
  if (ua.includes('Safari')) return 'مرورگر Safari';
  return 'مرورگر وب استاندارد';
}

function wrapIdentityError(
  error: unknown,
  op: OperationType,
  path: string,
  repo: FirmRepository,
): never {
  if (error instanceof ClientRepositoryError) {
    throw error;
  }
  if (repo !== defaultFirmRepository) {
    if (error instanceof Error) throw error;
    throw new ClientRepositoryError('DATABASE_UNAVAILABLE', String(error));
  }
  handleFirestoreError(error, op, path);
}

export async function syncUserOnLogin(
  user: User,
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  assertValidResourceId(user.uid, 'شناسه کاربر');

  const email = (user.email ?? '').trim().toLowerCase();
  const displayName = (user.displayName ?? email.split('@')[0] ?? 'کاربر سامانه').trim().slice(0, 120);
  const safeDisplayName = displayName.length >= 2 ? displayName : 'کاربر سامانه';

  const sessionId = generateId('sess');
  const auditId = generateId('aud');

  try {
    await repo.adapter.runTransaction(async (tx) => {
      const [profileSnap, privateSnap] = await Promise.all([
        tx.get<UserProfileDoc>(['users', user.uid]),
        tx.get<UserPrivateInfoDoc>(['users', user.uid, 'private', 'info']),
      ]);
      const nowServer = repo.adapter.serverTimestamp();

      if (!profileSnap.exists) {
        tx.set(['users', user.uid], {
          uid: user.uid,
          displayName: safeDisplayName,
          workspacePreference: 'LAWYER',
          accountStatus: 'ACTIVE',
          createdAt: nowServer,
          updatedAt: nowServer,
        });
      }

      if (!privateSnap.exists && email) {
        tx.set(['users', user.uid, 'private', 'info'], {
          uid: user.uid,
          email,
          updatedAt: nowServer,
        });
      }

      tx.set(['users', user.uid, 'sessions', sessionId], {
        sessionId,
        uid: user.uid,
        deviceLabel: getDeviceLabel(),
        status: 'ACTIVE',
        createdAt: nowServer,
        lastActiveAt: nowServer,
      });

      tx.set(['users', user.uid, 'auditLogs', auditId], {
        logId: auditId,
        actorUid: user.uid,
        action: profileSnap.exists ? 'USER_LOGIN' : 'USER_REGISTERED',
        resourceType: 'USER_SESSION',
        resourceId: sessionId,
        outcome: 'SUCCESS',
        summary: profileSnap.exists ? 'ورود موفق به حساب کاربری' : 'ثبت اولیه حساب کاربری و آغاز نشست',
        createdAt: nowServer,
      });
    });
  } catch (error) {
    wrapIdentityError(error, OperationType.WRITE, `users/${user.uid}`, repo);
  }

  return sessionId;
}

export async function revokeSession(
  uid: string,
  sessionId: string,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  assertValidResourceId(uid, 'شناسه کاربر');
  assertValidResourceId(sessionId, 'شناسه نشست');

  const auditId = generateId('aud');

  try {
    await repo.adapter.runTransaction(async (tx) => {
      const sessionPath = ['users', uid, 'sessions', sessionId] as const;
      const snap = await tx.get<UserSessionDoc>(sessionPath);
      if (!snap.exists || !snap.data) {
        throw new ClientRepositoryError('NOT_FOUND', `نشست ${sessionId} یافت نشد.`);
      }
      if (snap.data.uid !== uid) {
        throw new ClientRepositoryError('TENANT_ISOLATION_VIOLATION', 'نشست متعلق به این کاربر نیست.');
      }
      if (snap.data.status === 'REVOKED') {
        return;
      }

      const nowServer = repo.adapter.serverTimestamp();
      tx.update(sessionPath, {
        status: 'REVOKED',
        lastActiveAt: nowServer,
      });
      tx.set(['users', uid, 'auditLogs', auditId], {
        logId: auditId,
        actorUid: uid,
        action: 'SESSION_REVOKED',
        resourceType: 'USER_SESSION',
        resourceId: sessionId,
        outcome: 'SUCCESS',
        summary: 'لغو دستی نشست فعال کاربر',
        createdAt: nowServer,
      });
    });
  } catch (error) {
    wrapIdentityError(error, OperationType.UPDATE, `users/${uid}/sessions/${sessionId}`, repo);
  }
}

export async function revokeServerSession(
  user: User,
  scope: 'CURRENT_TOKEN' | 'ALL_SESSIONS' = 'CURRENT_TOKEN',
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const idToken = await user.getIdToken();
  const res = await fetchApiWithTimeout(
    fetchImpl,
    '/api/v1/auth/session/revoke',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ scope }),
    },
    { timeoutMs: 15_000, retryOnGetOnly: true, maxGetRetries: 0 },
  );
  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(
      errJson?.error?.message ?? `Server session revocation failed (${res.status})`,
    );
  }
}

export interface AccountLifecycleUpdateResponse {
  uid: string;
  accountStatus: 'ACTIVE' | 'SUSPENDED';
  accountSuspended: boolean;
  tokensValidAfterSec: number;
  sessionVersion: number;
  updatedByUid: string;
  updatedAtIso: string;
  traceId: string | null;
}

export async function updateUserAccountLifecycle(
  actorUser: User,
  targetUid: string,
  accountStatus: 'ACTIVE' | 'SUSPENDED',
  reason?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AccountLifecycleUpdateResponse> {
  assertValidResourceId(targetUid, 'شناسه کاربر هدف');
  const idToken = await actorUser.getIdToken();
  const res = await fetchApiWithTimeout(
    fetchImpl,
    `/api/v1/admin/users/${encodeURIComponent(targetUid)}/account-status`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        accountStatus,
        ...(reason ? { reason } : {}),
      }),
    },
    { timeoutMs: 15_000, retryOnGetOnly: true, maxGetRetries: 0 },
  );
  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(
      errJson?.error?.message ?? `Account lifecycle update failed (${res.status})`,
    );
  }
  return (await res.json()) as AccountLifecycleUpdateResponse;
}

export async function updateUserProfileAndPii(
  uid: string,
  input: {
    displayName: string;
    workspacePreference: 'LAWYER' | 'CLIENT';
    mobile?: string;
    nationalId?: string;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  assertValidResourceId(uid, 'شناسه کاربر');
  const cleanName = input.displayName.trim();
  if (cleanName.length < 2) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'نام نمایشی باید حداقل ۲ کاراکتر باشد.');
  }

  const auditId = generateId('aud');

  try {
    await repo.adapter.runTransaction(async (tx) => {
      const profilePath = ['users', uid] as const;
      const privatePath = ['users', uid, 'private', 'info'] as const;
      const [profileSnap, privateSnap] = await Promise.all([
        tx.get<UserProfileDoc>(profilePath),
        tx.get<UserPrivateInfoDoc>(privatePath),
      ]);

      if (!profileSnap.exists) {
        throw new ClientRepositoryError('NOT_FOUND', `پروفایل کاربر ${uid} یافت نشد.`);
      }

      const nowServer = repo.adapter.serverTimestamp();
      tx.update(profilePath, {
        displayName: cleanName,
        workspacePreference: input.workspacePreference,
        updatedAt: nowServer,
      });

      const privatePatch: Record<string, unknown> = {
        updatedAt: nowServer,
      };
      if (input.mobile && input.mobile.length === 11) {
        privatePatch.mobile = input.mobile;
      }
      if (input.nationalId && input.nationalId.length === 10) {
        privatePatch.nationalId = input.nationalId;
      }
      if (privateSnap.exists) {
        tx.update(privatePath, privatePatch);
      }

      tx.set(['users', uid, 'auditLogs', auditId], {
        logId: auditId,
        actorUid: uid,
        action: 'PROFILE_UPDATED',
        resourceType: 'USER_PROFILE',
        resourceId: uid,
        outcome: 'SUCCESS',
        summary: 'به‌روزرسانی مشخصات کاربری و اطلاعات هویتی خصوصی',
        createdAt: nowServer,
      });
    });
  } catch (error) {
    wrapIdentityError(error, OperationType.UPDATE, `users/${uid}`, repo);
  }
}

export async function createFirmWorkspace(
  user: User,
  displayName: string,
  input: {
    name: string;
    slug: string;
    firmType: 'LAW_FIRM' | 'SOLO_PRACTICE' | 'LEGAL_INSTITUTE';
    currencyUnit: CurrencyUnit;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  assertValidResourceId(user.uid, 'شناسه کاربر');
  const cleanName = input.name.trim();
  const cleanSlug = input.slug.trim().toLowerCase();
  if (cleanName.length < 2 || cleanSlug.length < 2) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'نام و شناسه یکتای موسسه معتبر نیست.');
  }

  const firmId = generateId('firm');
  const auditId = generateId('aud');
  const email = (user.email ?? '').trim().toLowerCase();

  try {
    await repo.adapter.runTransaction(async (tx) => {
      const nowServer = repo.adapter.serverTimestamp();
      tx.set(['firms', firmId], {
        firmId,
        name: cleanName,
        slug: cleanSlug,
        firmType: input.firmType,
        currencyUnit: input.currencyUnit,
        ownerUid: user.uid,
        status: 'ACTIVE',
        createdAt: nowServer,
        updatedAt: nowServer,
      });
      tx.set(['firms', firmId, 'memberships', user.uid], {
        uid: user.uid,
        firmId,
        firmOwnerUid: user.uid,
        memberDisplayName: displayName,
        memberEmail: email,
        roles: ['FIRM_OWNER'],
        status: 'ACTIVE',
        joinedAt: nowServer,
        updatedAt: nowServer,
      });
      tx.set(['users', user.uid, 'memberships', firmId], {
        uid: user.uid,
        firmId,
        firmName: cleanName,
        roles: ['FIRM_OWNER'],
        status: 'ACTIVE',
        joinedAt: nowServer,
      });
      tx.set(['firms', firmId, 'auditLogs', auditId], {
        logId: auditId,
        firmId,
        firmOwnerUid: user.uid,
        actorUid: user.uid,
        action: 'FIRM_CREATED',
        resourceType: 'FIRM',
        resourceId: firmId,
        outcome: 'SUCCESS',
        summary: `ایجاد موسسه حقوقی «${cleanName}»`,
        createdAt: nowServer,
      });
    });
  } catch (error) {
    wrapIdentityError(error, OperationType.CREATE, `firms/${firmId}`, repo);
  }

  return firmId;
}

export async function updateFirmSettings(
  firm: FirmDoc,
  actorUid: string,
  input: {
    name: string;
    firmType: 'LAW_FIRM' | 'SOLO_PRACTICE' | 'LEGAL_INSTITUTE';
    currencyUnit: CurrencyUnit;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  assertFirmScopeContext({ firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid });
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const cleanName = input.name.trim();
  if (cleanName.length < 2) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'نام موسسه باید حداقل ۲ کاراکتر باشد.');
  }

  const auditId = generateId('aud');

  try {
    await repo.adapter.runTransaction(async (tx) => {
      const firmPath = ['firms', firm.firmId] as const;
      const snap = await tx.get<FirmDoc>(firmPath);
      if (!snap.exists || !snap.data) {
        throw new ClientRepositoryError('NOT_FOUND', `موسسه ${firm.firmId} یافت نشد.`);
      }
      if (snap.data.status !== 'ACTIVE') {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'امکان ویرایش تنظیمات موسسه غیرفعال وجود ندارد.',
        );
      }

      const nowServer = repo.adapter.serverTimestamp();
      tx.update(firmPath, {
        name: cleanName,
        firmType: input.firmType,
        currencyUnit: input.currencyUnit,
        updatedAt: nowServer,
      });
      tx.set(['firms', firm.firmId, 'auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: snap.data.ownerUid,
        actorUid,
        action: 'FIRM_SETTINGS_UPDATED',
        resourceType: 'FIRM',
        resourceId: firm.firmId,
        outcome: 'SUCCESS',
        summary: `ویرایش تنظیمات موسسه (${input.currencyUnit})`,
        createdAt: nowServer,
      });
    });
  } catch (error) {
    wrapIdentityError(error, OperationType.UPDATE, `firms/${firm.firmId}`, repo);
  }
}

export async function sendFirmInvitation(
  firm: FirmDoc,
  actorUid: string,
  input: {
    inviteeEmail: string;
    role: AssignableFirmRole;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  assertFirmScopeContext({ firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid });
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const cleanEmail = input.inviteeEmail.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'نشانی ایمیل دعوت‌شونده معتبر نیست.');
  }
  if ((input.role as string) === 'FIRM_OWNER') {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'ارسال دعوت‌نامه با نقش مالک موسسه مجاز نیست.');
  }

  const invitationId = generateId('inv');
  const auditId = generateId('aud');

  try {
    await repo.adapter.runTransaction(async (tx) => {
      const nowServer = repo.adapter.serverTimestamp();
      tx.set(['invitations', invitationId], {
        invitationId,
        firmId: firm.firmId,
        firmName: firm.name,
        firmOwnerUid: firm.ownerUid,
        inviteeEmail: cleanEmail,
        invitedByUid: actorUid,
        roles: [input.role],
        status: 'PENDING',
        createdAt: nowServer,
        updatedAt: nowServer,
      });
      tx.set(['firms', firm.firmId, 'auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'INVITATION_SENT',
        resourceType: 'INVITATION',
        resourceId: invitationId,
        outcome: 'SUCCESS',
        summary: `ارسال دعوت‌نامه عضویت با نقش ${input.role}`,
        createdAt: nowServer,
      });
    });
  } catch (error) {
    wrapIdentityError(error, OperationType.CREATE, `invitations/${invitationId}`, repo);
  }

  return invitationId;
}

export async function revokeFirmInvitation(
  firm: FirmDoc,
  actorUid: string,
  invitationId: string,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  assertFirmScopeContext({ firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid });
  assertValidResourceId(actorUid, 'شناسه کاربر');
  assertValidResourceId(invitationId, 'شناسه دعوت‌نامه');

  const auditId = generateId('aud');

  try {
    await repo.adapter.runTransaction(async (tx) => {
      const invitePath = ['invitations', invitationId] as const;
      const snap = await tx.get<InvitationDoc>(invitePath);
      if (!snap.exists || !snap.data) {
        throw new ClientRepositoryError('NOT_FOUND', `دعوت‌نامه ${invitationId} یافت نشد.`);
      }
      if (snap.data.firmId !== firm.firmId) {
        throw new ClientRepositoryError('TENANT_ISOLATION_VIOLATION', 'دعوت‌نامه متعلق به این موسسه نیست.');
      }
      if (snap.data.status !== 'PENDING') {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'تنها دعوت‌نامه‌های در انتظار تایید قابل لغو هستند.',
        );
      }

      const nowServer = repo.adapter.serverTimestamp();
      tx.update(invitePath, {
        status: 'REVOKED',
        updatedAt: nowServer,
      });
      tx.set(['firms', firm.firmId, 'auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'INVITATION_REVOKED',
        resourceType: 'INVITATION',
        resourceId: invitationId,
        outcome: 'SUCCESS',
        summary: 'لغو دعوت‌نامه در انتظار تایید',
        createdAt: nowServer,
      });
    });
  } catch (error) {
    wrapIdentityError(error, OperationType.UPDATE, `invitations/${invitationId}`, repo);
  }
}

export async function acceptFirmInvitation(
  user: User,
  displayName: string,
  invitation: InvitationDoc,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  assertValidResourceId(user.uid, 'شناسه کاربر');
  assertValidResourceId(invitation.invitationId, 'شناسه دعوت‌نامه');
  assertFirmScopeContext({
    firmId: invitation.firmId,
    ownerUid: invitation.firmOwnerUid,
    actorUid: user.uid,
  });

  const email = (user.email ?? '').trim().toLowerCase();
  const auditId = generateId('aud');

  try {
    await repo.adapter.runTransaction(async (tx) => {
      const invitePath = ['invitations', invitation.invitationId] as const;
      const snap = await tx.get<InvitationDoc>(invitePath);
      if (!snap.exists || !snap.data) {
        throw new ClientRepositoryError('NOT_FOUND', 'دعوت‌نامه موردنظر یافت نشد.');
      }
      const liveInv = snap.data;
      if (liveInv.status !== 'PENDING') {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'این دعوت‌نامه قبلاً استفاده یا لغو شده است.',
        );
      }
      if (email && liveInv.inviteeEmail !== email) {
        throw new ClientRepositoryError(
          'TENANT_ISOLATION_VIOLATION',
          'ایمیل حساب کاربری شما با ایمیل دعوت‌نامه مطابقت ندارد.',
        );
      }

      const nowServer = repo.adapter.serverTimestamp();
      tx.update(invitePath, {
        status: 'ACCEPTED',
        acceptedByUid: user.uid,
        updatedAt: nowServer,
      });
      tx.set(['firms', liveInv.firmId, 'memberships', user.uid], {
        uid: user.uid,
        firmId: liveInv.firmId,
        firmOwnerUid: liveInv.firmOwnerUid,
        memberDisplayName: displayName,
        memberEmail: email,
        roles: liveInv.roles,
        status: 'ACTIVE',
        invitationId: liveInv.invitationId,
        joinedAt: nowServer,
        updatedAt: nowServer,
      });
      tx.set(['users', user.uid, 'memberships', liveInv.firmId], {
        uid: user.uid,
        firmId: liveInv.firmId,
        firmName: liveInv.firmName,
        roles: liveInv.roles,
        status: 'ACTIVE',
        joinedAt: nowServer,
      });
      tx.set(['firms', liveInv.firmId, 'auditLogs', auditId], {
        logId: auditId,
        firmId: liveInv.firmId,
        firmOwnerUid: liveInv.firmOwnerUid,
        actorUid: user.uid,
        action: 'INVITATION_ACCEPTED',
        resourceType: 'FIRM_MEMBERSHIP',
        resourceId: user.uid,
        outcome: 'SUCCESS',
        summary: 'پذیرش دعوت‌نامه و فعال‌سازی عضویت در موسسه',
        createdAt: nowServer,
      });
    });
  } catch (error) {
    wrapIdentityError(error, OperationType.WRITE, `invitations/${invitation.invitationId}`, repo);
  }
}

export async function updateMemberRoleAndStatus(
  firm: FirmDoc,
  actorUid: string,
  memberUid: string,
  roles: SystemRole[],
  status: 'ACTIVE' | 'SUSPENDED',
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  assertFirmScopeContext({ firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid });
  assertValidResourceId(actorUid, 'شناسه اقدام‌کننده');
  assertValidResourceId(memberUid, 'شناسه عضو');
  if (roles.length === 0) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'حداقل یک نقش کاربری برای عضو الزامی است.');
  }

  const auditId = generateId('aud');

  try {
    await repo.adapter.runTransaction(async (tx) => {
      const memberPath = ['firms', firm.firmId, 'memberships', memberUid] as const;
      const linkPath = ['users', memberUid, 'memberships', firm.firmId] as const;

      const [memberSnap, linkSnap] = await Promise.all([
        tx.get<FirmMembershipDoc>(memberPath),
        tx.get<UserFirmLinkDoc>(linkPath),
      ]);

      if (!memberSnap.exists || !memberSnap.data) {
        throw new ClientRepositoryError('NOT_FOUND', `عضویت کاربر ${memberUid} در موسسه یافت نشد.`);
      }
      if (memberSnap.data.firmId !== firm.firmId) {
        throw new ClientRepositoryError('TENANT_ISOLATION_VIOLATION', 'عضویت متعلق به این موسسه نیست.');
      }

      if (memberUid === firm.ownerUid) {
        if (!roles.includes('FIRM_OWNER') || status !== 'ACTIVE') {
          throw new ClientRepositoryError(
            'INVALID_STATE_TRANSITION',
            'نقش مالک موسسه و وضعیت فعال او قابل لغو یا تعلیق نیست.',
          );
        }
      } else if (roles.includes('FIRM_OWNER')) {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'اعطای نقش مالک موسسه از طریق ویرایش عضویت مجاز نیست.',
        );
      }

      const nowServer = repo.adapter.serverTimestamp();
      tx.update(memberPath, {
        roles,
        status,
        updatedAt: nowServer,
      });

      if (linkSnap.exists) {
        tx.update(linkPath, {
          roles,
          status,
        });
      }

      tx.set(['firms', firm.firmId, 'auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'MEMBER_ACCESS_UPDATED',
        resourceType: 'FIRM_MEMBERSHIP',
        resourceId: memberUid,
        outcome: 'SUCCESS',
        summary: `تغییر سطح دسترسی عضو به ${roles.join(', ')} (${status})`,
        createdAt: nowServer,
      });
    });
  } catch (error) {
    wrapIdentityError(error, OperationType.UPDATE, `firms/${firm.firmId}/memberships/${memberUid}`, repo);
  }
}

export async function recordFirmAuditLog(
  firm: FirmDoc,
  actorUid: string,
  action: string,
  resourceType: string,
  resourceId: string,
  summary: string,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  assertFirmScopeContext({ firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid });
  assertValidResourceId(actorUid, 'شناسه اقدام‌کننده');

  const logId = generateId('aud');
  await repo.createFirmDoc(
    { firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid },
    ['auditLogs', logId],
    {
      logId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      actorUid,
      action,
      resourceType,
      resourceId,
      outcome: 'SUCCESS',
      summary,
    },
  );
}
