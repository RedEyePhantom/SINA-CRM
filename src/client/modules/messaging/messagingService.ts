import type { User } from 'firebase/auth';
import {
  arrayUnion,
  doc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { hasPermission, isStaffRoleList } from '../../../shared/auth/roles.ts';
import type {
  DeliveryChannel,
  MessageChannelType,
  NotificationCategory,
  ThreadStatus,
} from '../../../shared/messaging/messagingTypes.ts';
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
import { buildStaffAccessUids } from '../crm/crmService.ts';
import type { FirmDocumentDoc } from '../documents/documentService.ts';
import type { FirmDoc, FirmMembershipDoc } from '../identity/identityService.ts';
import type { MatterDoc } from '../matters/matterService.ts';

export interface MessageThreadDoc {
  threadId: string;
  firmId: string;
  firmOwnerUid: string;
  matterId?: string;
  matterInternalRef?: string;
  matterTitle?: string;
  channelType: MessageChannelType;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
  subject: string;
  status: ThreadStatus;
  lastMessagePreview: string;
  lastSenderName: string;
  messageCount: number;
  staffAccessUids: string[];
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ThreadMessageDoc {
  messageId: string;
  threadId: string;
  firmId: string;
  firmOwnerUid: string;
  channelType: MessageChannelType;
  clientVisible: boolean;
  linkedClientPortalUid?: string;
  senderUid: string;
  senderName: string;
  senderRoleType: 'STAFF' | 'CLIENT';
  body: string;
  attachedDocId?: string;
  attachedDocTitle?: string;
  readByUids: string[];
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface FirmNotificationDoc {
  notificationId: string;
  firmId: string;
  firmOwnerUid: string;
  recipientUid: string;
  category: NotificationCategory;
  title: string;
  body: string;
  targetSection: string;
  matterId?: string;
  threadId?: string;
  isRead: boolean;
  readAt?: Timestamp;
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface NotificationPrefDoc {
  prefUid: string;
  firmId: string;
  firmOwnerUid: string;
  inAppEnabled: boolean;
  emailDigestEnabled: boolean;
  smsCriticalAlertsEnabled: boolean;
  updatedAt?: Timestamp;
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export async function createMessageThread(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  input: {
    matter?: MatterDoc | null;
    channelType: MessageChannelType;
    subject: string;
    initialBody: string;
    attachedDoc?: FirmDocumentDoc | null;
  },
): Promise<{ threadId: string; messageId: string }> {
  const isStaff = isStaffRoleList(actorRoles);
  if (input.channelType === 'INTERNAL_STAFF') {
    if (!isStaff || !hasPermission(actorRoles, 'messages.internal.write')) {
      throw new Error('نقش کاربری شما مجوز ایجاد گفتگوی داخلی تیم را ندارد.');
    }
  } else {
    if (isStaff && !hasPermission(actorRoles, 'messages.client.write')) {
      throw new Error('نقش کاربری شما مجوز ارسال پیام به پورتال موکل را ندارد.');
    }
    if (!input.matter?.linkedClientPortalUid) {
      throw new Error('برای مکاتبه با پورتال موکل، انتخاب پرونده متصل به حساب موکل الزامی است.');
    }
    if (!isStaff && input.matter.linkedClientPortalUid !== actorUid) {
      throw new Error('شما تنها مجاز به شروع گفتگو برای پرونده‌های متصل به حساب خود هستید.');
    }
  }

  if (
    input.channelType === 'CLIENT_PORTAL' &&
    input.attachedDoc &&
    !input.attachedDoc.clientVisible
  ) {
    throw new Error('سند انتخاب‌شده برای پیوست، مجوز نمایش در پورتال موکل را ندارد.');
  }

  const threadId = generateId('thr');
  const messageId = generateId('msg');
  const auditId = generateId('aud');
  const cleanBody = input.initialBody.trim();
  const preview = cleanBody.slice(0, 220);
  const clientVisible = input.channelType === 'CLIENT_PORTAL';
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);

  const threadPayload: Record<string, unknown> = {
    threadId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    channelType: input.channelType,
    clientVisible,
    subject: input.subject.trim(),
    status: clientVisible && isStaff ? 'WAITING_CLIENT' : 'OPEN',
    lastMessagePreview: preview,
    lastSenderName: actorName.trim(),
    messageCount: 1,
    staffAccessUids,
    createdByUid: actorUid,
    createdByName: actorName.trim(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.matter) {
    threadPayload.matterId = input.matter.matterId;
    threadPayload.matterInternalRef = input.matter.internalRef;
    threadPayload.matterTitle = input.matter.title;
  }
  if (clientVisible && input.matter?.linkedClientPortalUid) {
    threadPayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
  }

  const messagePayload: Record<string, unknown> = {
    messageId,
    threadId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    channelType: input.channelType,
    clientVisible,
    senderUid: actorUid,
    senderName: actorName.trim(),
    senderRoleType: isStaff ? 'STAFF' : 'CLIENT',
    body: cleanBody,
    readByUids: [actorUid],
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (clientVisible && input.matter?.linkedClientPortalUid) {
    messagePayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
  }
  if (input.attachedDoc) {
    messagePayload.attachedDocId = input.attachedDoc.docId;
    messagePayload.attachedDocTitle = input.attachedDoc.title;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'threads', threadId), threadPayload);
  batch.set(
    doc(db, 'firms', firm.firmId, 'threads', threadId, 'messages', messageId),
    messagePayload,
  );

  // Target in-app notifications
  const notifyRecipients = new Set<string>();
  if (clientVisible && input.matter?.linkedClientPortalUid) {
    if (isStaff) {
      notifyRecipients.add(input.matter.linkedClientPortalUid);
    } else {
      if (input.matter.leadLawyerUid) notifyRecipients.add(input.matter.leadLawyerUid);
      notifyRecipients.add(firm.ownerUid);
    }
  } else if (input.matter?.leadLawyerUid && input.matter.leadLawyerUid !== actorUid) {
    notifyRecipients.add(input.matter.leadLawyerUid);
  }

  notifyRecipients.forEach((recipientUid) => {
    if (recipientUid === actorUid) return;
    const notifId = generateId('ntf');
    const isRecipientClient =
      clientVisible && recipientUid === input.matter?.linkedClientPortalUid;
    batch.set(doc(db, 'firms', firm.firmId, 'notifications', notifId), {
      notificationId: notifId,
      firmId: firm.firmId,
      firmOwnerUid: firm.ownerUid,
      recipientUid,
      category: 'NEW_MESSAGE',
      title: `پیام جدید: ${input.subject.trim()}`,
      body: `${actorName.trim()}: ${preview.slice(0, 140)}`,
      targetSection: isRecipientClient ? 'portal-messages' : 'communication',
      ...(input.matter ? { matterId: input.matter.matterId } : {}),
      threadId,
      isRead: false,
      createdByUid: actorUid,
      createdAt: serverTimestamp(),
    });
  });

  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: clientVisible ? 'CLIENT_THREAD_CREATED' : 'INTERNAL_THREAD_CREATED',
    resourceType: 'MESSAGE_THREAD',
    resourceId: threadId,
    outcome: 'SUCCESS',
    summary: `ایجاد گفتگو «${input.subject.trim()}» (${clientVisible ? 'پورتال موکل' : 'محرمانه تیم'})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${firm.firmId}/threads/${threadId}`);
  }

  return { threadId, messageId };
}

export async function sendThreadReply(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  actorName: string,
  actorRoles: readonly string[],
  thread: MessageThreadDoc,
  input: {
    body: string;
    attachedDoc?: FirmDocumentDoc | null;
  },
): Promise<string> {
  const isStaff = isStaffRoleList(actorRoles);
  if (thread.status === 'CLOSED') {
    throw new Error('این گفتگو بسته شده است و امکان ارسال پیام جدید وجود ندارد.');
  }
  if (thread.channelType === 'INTERNAL_STAFF') {
    if (!isStaff || !hasPermission(actorRoles, 'messages.internal.write')) {
      throw new Error('مجوز ارسال پیام در کانال داخلی تیم را ندارید.');
    }
  } else {
    if (isStaff && !hasPermission(actorRoles, 'messages.client.write')) {
      throw new Error('مجوز پاسخ‌گویی به پیام‌های پورتال موکل را ندارید.');
    }
    if (!isStaff && thread.linkedClientPortalUid !== actorUid) {
      throw new Error('دسترسی به این مکاتبه پورتال برای حساب شما مجاز نیست.');
    }
  }

  if (
    thread.channelType === 'CLIENT_PORTAL' &&
    input.attachedDoc &&
    !input.attachedDoc.clientVisible
  ) {
    throw new Error('سند انتخاب‌شده مجوز نمایش در پورتال موکل را ندارد.');
  }

  const messageId = generateId('msg');
  const auditId = generateId('aud');
  const cleanBody = input.body.trim();
  const preview = cleanBody.slice(0, 220);
  const staffAccessUids = isStaff
    ? buildStaffAccessUids(firm, memberships, actorUid)
    : thread.staffAccessUids;

  const messagePayload: Record<string, unknown> = {
    messageId,
    threadId: thread.threadId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    channelType: thread.channelType,
    clientVisible: thread.clientVisible,
    senderUid: actorUid,
    senderName: actorName.trim(),
    senderRoleType: isStaff ? 'STAFF' : 'CLIENT',
    body: cleanBody,
    readByUids: [actorUid],
    staffAccessUids,
    createdByUid: actorUid,
    createdAt: serverTimestamp(),
  };
  if (thread.clientVisible && thread.linkedClientPortalUid) {
    messagePayload.linkedClientPortalUid = thread.linkedClientPortalUid;
  }
  if (input.attachedDoc) {
    messagePayload.attachedDocId = input.attachedDoc.docId;
    messagePayload.attachedDocTitle = input.attachedDoc.title;
  }

  const threadUpdate: Record<string, unknown> = {
    lastMessagePreview: preview,
    lastSenderName: actorName.trim(),
    messageCount: thread.messageCount + 1,
    status: thread.channelType === 'CLIENT_PORTAL' ? (isStaff ? 'WAITING_CLIENT' : 'OPEN') : thread.status,
    updatedAt: serverTimestamp(),
  };
  if (isStaff) {
    threadUpdate.staffAccessUids = staffAccessUids;
  }

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'firms', firm.firmId, 'threads', thread.threadId, 'messages', messageId),
    messagePayload,
  );
  batch.update(doc(db, 'firms', firm.firmId, 'threads', thread.threadId), threadUpdate);

  if (thread.channelType === 'CLIENT_PORTAL' && thread.linkedClientPortalUid) {
    const recipients = isStaff
      ? [thread.linkedClientPortalUid]
      : [firm.ownerUid, thread.createdByUid];
    for (const rUid of new Set(recipients)) {
      if (!rUid || rUid === actorUid) continue;
      const notifId = generateId('ntf');
      batch.set(doc(db, 'firms', firm.firmId, 'notifications', notifId), {
        notificationId: notifId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        recipientUid: rUid,
        category: 'NEW_MESSAGE',
        title: `پاسخ جدید در «${thread.subject}»`,
        body: `${actorName.trim()}: ${preview.slice(0, 140)}`,
        targetSection: rUid === thread.linkedClientPortalUid ? 'portal-messages' : 'communication',
        ...(thread.matterId ? { matterId: thread.matterId } : {}),
        threadId: thread.threadId,
        isRead: false,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
      });
    }
  }

  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'THREAD_MESSAGE_SENT',
    resourceType: 'MESSAGE_THREAD',
    resourceId: thread.threadId,
    outcome: 'SUCCESS',
    summary: `ارسال پیام جدید در گفتگوی «${thread.subject}»`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/threads/${thread.threadId}`,
    );
  }
  return messageId;
}

export async function markThreadMessagesRead(
  firmId: string,
  threadId: string,
  actorUid: string,
  messages: readonly ThreadMessageDoc[],
): Promise<void> {
  const unread = messages.filter((m) => !m.readByUids.includes(actorUid));
  if (unread.length === 0) return;

  const batch = writeBatch(db);
  for (const msg of unread.slice(0, 40)) {
    batch.update(
      doc(db, 'firms', firmId, 'threads', threadId, 'messages', msg.messageId),
      {
        readByUids: arrayUnion(actorUid),
      },
    );
  }
  await batch.commit();
}

export async function updateThreadStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  thread: MessageThreadDoc,
  status: ThreadStatus,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firm.firmId, 'threads', thread.threadId), {
    status,
    staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
    updatedAt: serverTimestamp(),
  });

  const auditId = generateId('aud');
  batch.set(doc(db, 'firms', firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    actorUid,
    action: 'THREAD_STATUS_UPDATED',
    resourceType: 'MESSAGE_THREAD',
    resourceId: thread.threadId,
    outcome: 'SUCCESS',
    summary: `تغییر وضعیت گفتگوی «${thread.subject}» به ${status}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firm.firmId}/threads/${thread.threadId}`,
    );
  }
}

export async function markNotificationRead(
  firmId: string,
  notificationId: string,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', firmId, 'notifications', notificationId), {
    isRead: true,
    readAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${firmId}/notifications/${notificationId}`,
    );
  }
}

export async function markAllNotificationsRead(
  firmId: string,
  notifications: readonly FirmNotificationDoc[],
): Promise<void> {
  const unread = notifications.filter((n) => !n.isRead);
  if (unread.length === 0) return;

  const batch = writeBatch(db);
  for (const n of unread.slice(0, 50)) {
    batch.update(doc(db, 'firms', firmId, 'notifications', n.notificationId), {
      isRead: true,
      readAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `firms/${firmId}/notifications`);
  }
}

export async function saveNotificationPreferences(
  firm: FirmDoc,
  actorUid: string,
  prefs: {
    inAppEnabled: boolean;
    emailDigestEnabled: boolean;
    smsCriticalAlertsEnabled: boolean;
  },
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', firm.firmId, 'notificationPrefs', actorUid), {
    prefUid: actorUid,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    inAppEnabled: prefs.inAppEnabled,
    emailDigestEnabled: prefs.emailDigestEnabled,
    smsCriticalAlertsEnabled: prefs.smsCriticalAlertsEnabled,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `firms/${firm.firmId}/notificationPrefs/${actorUid}`,
    );
  }
}

export async function sendExternalChannelNotice(
  user: User,
  payload: {
    firmId: string;
    channel: DeliveryChannel;
    recipientLabel: string;
    subject: string;
    messageBody: string;
    matterRef?: string;
  },
): Promise<{
  status: 'ACCEPTED_BY_PROVIDER' | 'DELIVERY_FAILED' | 'NOT_CONFIGURED_SANDBOX';
  providerName: string;
  detailFa: string;
}> {
  const idToken = await user.getIdToken();
  const res = await fetch('/api/v1/notifications/dispatch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });

  const json = (await res.json()) as {
    status?: 'ACCEPTED_BY_PROVIDER' | 'DELIVERY_FAILED' | 'NOT_CONFIGURED_SANDBOX';
    providerName?: string;
    detailFa?: string;
    error?: { message?: string };
  };

  if (!res.ok || !json.status) {
    throw new Error(json.error?.message ?? `خطا در فراخوانی سرویس ارسال اعلان (${res.status})`);
  }

  return {
    status: json.status,
    providerName: json.providerName ?? '',
    detailFa: json.detailFa ?? '',
  };
}
