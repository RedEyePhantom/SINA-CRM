import type { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { CurrencyUnit } from '../../../shared/localization/currency.ts';
import type { AssignableFirmRole, SystemRole } from '../../../shared/auth/roles.ts';
import { db } from '../../lib/firebase.ts';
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

export async function syncUserOnLogin(user: User): Promise<string> {
  const email = (user.email ?? '').trim().toLowerCase();
  const displayName = (user.displayName ?? email.split('@')[0] ?? 'کاربر سامانه').trim().slice(0, 120);
  const safeDisplayName = displayName.length >= 2 ? displayName : 'کاربر سامانه';

  const profileRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');
  const sessionId = generateId('sess');
  const sessionRef = doc(db, 'users', user.uid, 'sessions', sessionId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'users', user.uid, 'auditLogs', auditId);

  let existingProfile = false;
  try {
    const snap = await getDoc(profileRef);
    existingProfile = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
  }

  let existingPrivate = false;
  try {
    const privSnap = await getDoc(privateRef);
    existingPrivate = privSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}/private/info`);
  }

  const batch = writeBatch(db);

  if (!existingProfile) {
    batch.set(profileRef, {
      uid: user.uid,
      displayName: safeDisplayName,
      workspacePreference: 'LAWYER',
      accountStatus: 'ACTIVE',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (!existingPrivate && email) {
    batch.set(privateRef, {
      uid: user.uid,
      email,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(sessionRef, {
    sessionId,
    uid: user.uid,
    deviceLabel: getDeviceLabel(),
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
  });

  batch.set(auditRef, {
    logId: auditId,
    actorUid: user.uid,
    action: existingProfile ? 'USER_LOGIN' : 'USER_REGISTERED',
    resourceType: 'USER_SESSION',
    resourceId: sessionId,
    outcome: 'SUCCESS',
    summary: existingProfile ? 'ورود موفق به حساب کاربری' : 'ثبت اولیه حساب کاربری و آغاز نشست',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }

  return sessionId;
}

export async function revokeSession(uid: string, sessionId: string): Promise<void> {
  const sessionRef = doc(db, 'users', uid, 'sessions', sessionId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'users', uid, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.update(sessionRef, {
    status: 'REVOKED',
    lastActiveAt: serverTimestamp(),
  });
  batch.set(auditRef, {
    logId: auditId,
    actorUid: uid,
    action: 'SESSION_REVOKED',
    resourceType: 'USER_SESSION',
    resourceId: sessionId,
    outcome: 'SUCCESS',
    summary: 'لغو دستی نشست فعال کاربر',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/sessions/${sessionId}`);
  }
}

export async function revokeServerSession(
  user: User,
  scope: 'CURRENT_TOKEN' | 'ALL_SESSIONS' = 'CURRENT_TOKEN',
): Promise<void> {
  const idToken = await user.getIdToken();
  const res = await fetch('/api/v1/auth/session/revoke', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ scope }),
  });
  if (!res.ok) {
    throw new Error(`Server session revocation failed (${res.status})`);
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
): Promise<AccountLifecycleUpdateResponse> {
  const idToken = await actorUser.getIdToken();
  const res = await fetch(`/api/v1/admin/users/${encodeURIComponent(targetUid)}/account-status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      accountStatus,
      ...(reason ? { reason } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`Account lifecycle update failed (${res.status})`);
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
): Promise<void> {
  const profileRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'info');
  const auditId = generateId('aud');
  const auditRef = doc(db, 'users', uid, 'auditLogs', auditId);

  const privatePatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (input.mobile && input.mobile.length === 11) {
    privatePatch.mobile = input.mobile;
  }
  if (input.nationalId && input.nationalId.length === 10) {
    privatePatch.nationalId = input.nationalId;
  }

  const batch = writeBatch(db);
  batch.update(profileRef, {
    displayName: input.displayName.trim(),
    workspacePreference: input.workspacePreference,
    updatedAt: serverTimestamp(),
  });
  batch.update(privateRef, privatePatch);
  batch.set(auditRef, {
    logId: auditId,
    actorUid: uid,
    action: 'PROFILE_UPDATED',
    resourceType: 'USER_PROFILE',
    resourceId: uid,
    outcome: 'SUCCESS',
    summary: 'به‌روزرسانی مشخصات کاربری و اطلاعات هویتی خصوصی',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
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
): Promise<string> {
  const firmId = generateId('firm');
  const auditId = generateId('aud');
  const email = (user.email ?? '').trim().toLowerCase();

  const firmRef = doc(db, 'firms', firmId);
  const memberRef = doc(db, 'firms', firmId, 'memberships', user.uid);
  const linkRef = doc(db, 'users', user.uid, 'memberships', firmId);
  const auditRef = doc(db, 'firms', firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.set(firmRef, {
    firmId,
    name: input.name.trim(),
    slug: input.slug.trim().toLowerCase(),
    firmType: input.firmType,
    currencyUnit: input.currencyUnit,
    ownerUid: user.uid,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(memberRef, {
    uid: user.uid,
    firmId,
    firmOwnerUid: user.uid,
    memberDisplayName: displayName,
    memberEmail: email,
    roles: ['FIRM_OWNER'],
    status: 'ACTIVE',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(linkRef, {
    uid: user.uid,
    firmId,
    firmName: input.name.trim(),
    roles: ['FIRM_OWNER'],
    status: 'ACTIVE',
    joinedAt: serverTimestamp(),
  });
  batch.set(auditRef, {
    logId: auditId,
    firmId,
    firmOwnerUid: user.uid,
    actorUid: user.uid,
    action: 'FIRM_CREATED',
    resourceType: 'FIRM',
    resourceId: firmId,
    outcome: 'SUCCESS',
    summary: `ایجاد موسسه حقوقی «${input.name.trim()}»`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firmId}`);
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
): Promise<void> {
  const firmRef = doc(db, 'firms', firm.firmId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.update(firmRef, {
    name: input.name.trim(),
    firmType: input.firmType,
    currencyUnit: input.currencyUnit,
    updatedAt: serverTimestamp(),
  });
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'FIRM_SETTINGS_UPDATED',
    resourceType: 'FIRM',
    resourceId: firm.firmId,
    outcome: 'SUCCESS',
    summary: `ویرایش تنظیمات موسسه (${input.currencyUnit})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}`);
  }
}

export async function sendFirmInvitation(
  firm: FirmDoc,
  actorUid: string,
  input: {
    inviteeEmail: string;
    role: AssignableFirmRole;
  },
): Promise<string> {
  const invitationId = generateId('inv');
  const auditId = generateId('aud');
  const inviteRef = doc(db, 'invitations', invitationId);
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.set(inviteRef, {
    invitationId,
    firmId: firm.firmId,
    firmName: firm.name,
    firmOwnerUid: firm.ownerUid,
    inviteeEmail: input.inviteeEmail.trim().toLowerCase(),
    invitedByUid: actorUid,
    roles: [input.role],
    status: 'PENDING',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'INVITATION_SENT',
    resourceType: 'INVITATION',
    resourceId: invitationId,
    outcome: 'SUCCESS',
    summary: `ارسال دعوت‌نامه عضویت با نقش ${input.role}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invitations/${invitationId}`);
  }

  return invitationId;
}

export async function revokeFirmInvitation(
  firm: FirmDoc,
  actorUid: string,
  invitationId: string,
): Promise<void> {
  const inviteRef = doc(db, 'invitations', invitationId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.update(inviteRef, {
    status: 'REVOKED',
    updatedAt: serverTimestamp(),
  });
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'INVITATION_REVOKED',
    resourceType: 'INVITATION',
    resourceId: invitationId,
    outcome: 'SUCCESS',
    summary: 'لغو دعوت‌نامه در انتظار تایید',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invitations/${invitationId}`);
  }
}

export async function acceptFirmInvitation(
  user: User,
  displayName: string,
  invitation: InvitationDoc,
): Promise<void> {
  const email = (user.email ?? '').trim().toLowerCase();
  const inviteRef = doc(db, 'invitations', invitation.invitationId);
  const memberRef = doc(db, 'firms', invitation.firmId, 'memberships', user.uid);
  const linkRef = doc(db, 'users', user.uid, 'memberships', invitation.firmId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', invitation.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.update(inviteRef, {
    status: 'ACCEPTED',
    acceptedByUid: user.uid,
    updatedAt: serverTimestamp(),
  });
  batch.set(memberRef, {
    uid: user.uid,
    firmId: invitation.firmId,
    firmOwnerUid: invitation.firmOwnerUid,
    memberDisplayName: displayName,
    memberEmail: email,
    roles: invitation.roles,
    status: 'ACTIVE',
    invitationId: invitation.invitationId,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(linkRef, {
    uid: user.uid,
    firmId: invitation.firmId,
    firmName: invitation.firmName,
    roles: invitation.roles,
    status: 'ACTIVE',
    joinedAt: serverTimestamp(),
  });
  batch.set(auditRef, {
    logId: auditId,
    firmId: invitation.firmId,
    firmOwnerUid: invitation.firmOwnerUid,
    actorUid: user.uid,
    action: 'INVITATION_ACCEPTED',
    resourceType: 'FIRM_MEMBERSHIP',
    resourceId: user.uid,
    outcome: 'SUCCESS',
    summary: 'پذیرش دعوت‌نامه و فعال‌سازی عضویت در موسسه',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invitations/${invitation.invitationId}`);
  }
}

export async function updateMemberRoleAndStatus(
  firm: FirmDoc,
  actorUid: string,
  memberUid: string,
  roles: SystemRole[],
  status: 'ACTIVE' | 'SUSPENDED',
): Promise<void> {
  const memberRef = doc(db, 'firms', firm.firmId, 'memberships', memberUid);
  const linkRef = doc(db, 'users', memberUid, 'memberships', firm.firmId);
  const auditId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', auditId);

  const batch = writeBatch(db);
  batch.update(memberRef, {
    roles,
    status,
    updatedAt: serverTimestamp(),
  });
  batch.update(linkRef, {
    roles,
    status,
  });
  batch.set(auditRef, {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'MEMBER_ACCESS_UPDATED',
    resourceType: 'FIRM_MEMBERSHIP',
    resourceId: memberUid,
    outcome: 'SUCCESS',
    summary: `تغییر سطح دسترسی عضو به ${roles.join(', ')} (${status})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firm.firmId}/memberships/${memberUid}`);
  }
}

export async function recordFirmAuditLog(
  firm: FirmDoc,
  actorUid: string,
  action: string,
  resourceType: string,
  resourceId: string,
  summary: string,
): Promise<void> {
  const logId = generateId('aud');
  const auditRef = doc(db, 'firms', firm.firmId, 'auditLogs', logId);
  try {
    await setDoc(auditRef, {
      logId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      actorUid,
      action,
      resourceType,
      resourceId,
      outcome: 'SUCCESS',
      summary,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/auditLogs/${logId}`);
  }
}

// Keep unused import guard clean if needed
export { updateDoc };
