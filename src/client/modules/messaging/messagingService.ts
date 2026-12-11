import type { User } from 'firebase/auth';
import type { Timestamp } from 'firebase/firestore';
import { hasPermission, isStaffRoleList } from '../../../shared/auth/roles.ts';
import type {
  DeliveryChannel,
  MessageChannelType,
  NotificationCategory,
  ThreadStatus,
} from '../../../shared/messaging/messagingTypes.ts';
import { fetchApiWithTimeout } from '../../lib/apiClient.ts';
import {
  assertDocBelongsToFirm,
  assertFirmScopeContext,
  assertValidResourceId,
  ClientRepositoryError,
  defaultFirmRepository,
  isValidClientResourceId,
  type FirmRepository,
  type FirmScopeContext,
} from '../../lib/firestoreRepository.ts';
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

const THREAD_REPLY_UPDATE_KEYS = new Set<string>([
  'lastMessagePreview',
  'lastSenderName',
  'messageCount',
  'status',
  'staffAccessUids',
]);

const THREAD_STATUS_UPDATE_KEYS = new Set<string>(['status', 'staffAccessUids']);
const MESSAGE_READ_UPDATE_KEYS = new Set<string>(['readByUids']);
const NOTIFICATION_PREF_UPDATE_KEYS = new Set<string>([
  'inAppEnabled',
  'emailDigestEnabled',
  'smsCriticalAlertsEnabled',
]);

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
  repo: FirmRepository = defaultFirmRepository,
): Promise<{ threadId: string; messageId: string }> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');

  const cleanSubject = input.subject.trim();
  const cleanBody = input.initialBody.trim();
  if (cleanSubject.length < 2) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'عنوان گفتگو باید حداقل ۲ کاراکتر باشد.');
  }
  if (cleanBody.length < 1) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'متن پیام اولیه نمی‌تواند خالی باشد.');
  }

  if (input.matter) {
    assertValidResourceId(input.matter.matterId, 'شناسه پرونده');
    if (input.matter.firmId !== firm.firmId) {
      throw new ClientRepositoryError('TENANT_ISOLATION_VIOLATION', 'پرونده انتخاب‌شده متعلق به این موسسه نیست.');
    }
  }
  if (input.attachedDoc) {
    assertValidResourceId(input.attachedDoc.docId, 'شناسه سند پیوست');
    if (input.attachedDoc.firmId !== firm.firmId) {
      throw new ClientRepositoryError('TENANT_ISOLATION_VIOLATION', 'سند پیوست متعلق به این موسسه نیست.');
    }
  }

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
  const preview = cleanBody.slice(0, 220);
  const clientVisible = input.channelType === 'CLIENT_PORTAL';
  const staffAccessUids = buildStaffAccessUids(firm, memberships, actorUid);
  const nowServer = repo.adapter.serverTimestamp();

  const threadPayload: Record<string, unknown> = {
    threadId,
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    channelType: input.channelType,
    clientVisible,
    subject: cleanSubject,
    status: clientVisible && isStaff ? 'WAITING_CLIENT' : 'OPEN',
    lastMessagePreview: preview,
    lastSenderName: actorName.trim(),
    messageCount: 1,
    staffAccessUids,
    createdByUid: actorUid,
    createdByName: actorName.trim(),
    createdAt: nowServer,
    updatedAt: nowServer,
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
    createdAt: nowServer,
  };
  if (clientVisible && input.matter?.linkedClientPortalUid) {
    messagePayload.linkedClientPortalUid = input.matter.linkedClientPortalUid;
  }
  if (input.attachedDoc) {
    messagePayload.attachedDocId = input.attachedDoc.docId;
    messagePayload.attachedDocTitle = input.attachedDoc.title;
  }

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

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      tx.setScoped(['threads', threadId], threadPayload);
      tx.setScoped(['threads', threadId, 'messages', messageId], messagePayload);

      notifyRecipients.forEach((recipientUid) => {
        if (recipientUid === actorUid || !recipientUid) return;
        const notifId = generateId('ntf');
        const isRecipientClient =
          clientVisible && recipientUid === input.matter?.linkedClientPortalUid;
        tx.setScoped(['notifications', notifId], {
          notificationId: notifId,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          recipientUid,
          category: 'NEW_MESSAGE',
          title: `پیام جدید: ${cleanSubject}`,
          body: `${actorName.trim()}: ${preview.slice(0, 140)}`,
          targetSection: isRecipientClient ? 'portal-messages' : 'communication',
          ...(input.matter ? { matterId: input.matter.matterId } : {}),
          threadId,
          isRead: false,
          createdByUid: actorUid,
          createdAt: nowServer,
        });
      });

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: clientVisible ? 'CLIENT_THREAD_CREATED' : 'INTERNAL_THREAD_CREATED',
        resourceType: 'MESSAGE_THREAD',
        resourceId: threadId,
        outcome: 'SUCCESS',
        summary: `ایجاد گفتگو «${cleanSubject}» (${clientVisible ? 'پورتال موکل' : 'محرمانه تیم'})`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/threads/${threadId}`,
  );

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
  repo: FirmRepository = defaultFirmRepository,
): Promise<string> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  assertValidResourceId(thread.threadId, 'شناسه گفتگو');

  const cleanBody = input.body.trim();
  if (cleanBody.length < 1) {
    throw new ClientRepositoryError('VALIDATION_FAILED', 'متن پاسخ نمی‌تواند خالی باشد.');
  }

  if (input.attachedDoc) {
    assertValidResourceId(input.attachedDoc.docId, 'شناسه سند پیوست');
    if (input.attachedDoc.firmId !== firm.firmId) {
      throw new ClientRepositoryError('TENANT_ISOLATION_VIOLATION', 'سند پیوست متعلق به این موسسه نیست.');
    }
  }

  const isStaff = isStaffRoleList(actorRoles);
  const messageId = generateId('msg');
  const auditId = generateId('aud');
  const preview = cleanBody.slice(0, 220);

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveThread = await tx.getScoped<MessageThreadDoc>(['threads', thread.threadId]);
      if (liveThread.status === 'CLOSED') {
        throw new ClientRepositoryError(
          'INVALID_STATE_TRANSITION',
          'این گفتگو بسته شده است و امکان ارسال پیام جدید وجود ندارد.',
        );
      }

      if (liveThread.channelType === 'INTERNAL_STAFF') {
        if (!isStaff || !hasPermission(actorRoles, 'messages.internal.write')) {
          throw new Error('مجوز ارسال پیام در کانال داخلی تیم را ندارید.');
        }
      } else {
        if (isStaff && !hasPermission(actorRoles, 'messages.client.write')) {
          throw new Error('مجوز پاسخ‌گویی به پیام‌های پورتال موکل را ندارید.');
        }
        if (!isStaff && liveThread.linkedClientPortalUid !== actorUid) {
          throw new Error('دسترسی به این مکاتبه پورتال برای حساب شما مجاز نیست.');
        }
      }

      if (
        liveThread.channelType === 'CLIENT_PORTAL' &&
        input.attachedDoc &&
        !input.attachedDoc.clientVisible
      ) {
        throw new Error('سند انتخاب‌شده مجوز نمایش در پورتال موکل را ندارد.');
      }

      const nowServer = repo.adapter.serverTimestamp();
      const staffAccessUids = isStaff
        ? buildStaffAccessUids(firm, memberships, actorUid)
        : liveThread.staffAccessUids;

      const messagePayload: Record<string, unknown> = {
        messageId,
        threadId: liveThread.threadId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        channelType: liveThread.channelType,
        clientVisible: liveThread.clientVisible,
        senderUid: actorUid,
        senderName: actorName.trim(),
        senderRoleType: isStaff ? 'STAFF' : 'CLIENT',
        body: cleanBody,
        readByUids: [actorUid],
        staffAccessUids,
        createdByUid: actorUid,
        createdAt: nowServer,
      };
      if (liveThread.clientVisible && liveThread.linkedClientPortalUid) {
        messagePayload.linkedClientPortalUid = liveThread.linkedClientPortalUid;
      }
      if (input.attachedDoc) {
        messagePayload.attachedDocId = input.attachedDoc.docId;
        messagePayload.attachedDocTitle = input.attachedDoc.title;
      }

      const threadPatch: Record<string, unknown> = {
        lastMessagePreview: preview,
        lastSenderName: actorName.trim(),
        messageCount: Number(liveThread.messageCount ?? 0) + 1,
        status:
          liveThread.channelType === 'CLIENT_PORTAL'
            ? isStaff
              ? 'WAITING_CLIENT'
              : 'OPEN'
            : liveThread.status,
      };
      if (isStaff) {
        threadPatch.staffAccessUids = staffAccessUids;
      }

      tx.setScoped(['threads', liveThread.threadId, 'messages', messageId], messagePayload);
      tx.updateScoped(['threads', liveThread.threadId], threadPatch, {
        allowedKeys: THREAD_REPLY_UPDATE_KEYS,
      });

      if (liveThread.channelType === 'CLIENT_PORTAL' && liveThread.linkedClientPortalUid) {
        const recipients = isStaff
          ? [liveThread.linkedClientPortalUid]
          : [firm.ownerUid, liveThread.createdByUid];
        for (const rUid of new Set(recipients)) {
          if (!rUid || rUid === actorUid) continue;
          const notifId = generateId('ntf');
          tx.setScoped(['notifications', notifId], {
            notificationId: notifId,
            firmId: firm.firmId,
            firmOwnerUid: firm.ownerUid,
            recipientUid: rUid,
            category: 'NEW_MESSAGE',
            title: `پاسخ جدید در «${liveThread.subject}»`,
            body: `${actorName.trim()}: ${preview.slice(0, 140)}`,
            targetSection:
              rUid === liveThread.linkedClientPortalUid ? 'portal-messages' : 'communication',
            ...(liveThread.matterId ? { matterId: liveThread.matterId } : {}),
            threadId: liveThread.threadId,
            isRead: false,
            createdByUid: actorUid,
            createdAt: nowServer,
          });
        }
      }

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'THREAD_MESSAGE_SENT',
        resourceType: 'MESSAGE_THREAD',
        resourceId: liveThread.threadId,
        outcome: 'SUCCESS',
        summary: `ارسال پیام جدید در گفتگوی «${liveThread.subject}»`,
        createdAt: nowServer,
      });
    },
    `firms/${firm.firmId}/threads/${thread.threadId}`,
  );

  return messageId;
}

export async function markThreadMessagesRead(
  firmId: string,
  threadId: string,
  actorUid: string,
  messages: readonly ThreadMessageDoc[],
  repo: FirmRepository = defaultFirmRepository,
  expectedOwnerUid?: string,
): Promise<void> {
  assertValidResourceId(firmId, 'شناسه موسسه');
  assertValidResourceId(threadId, 'شناسه گفتگو');
  assertValidResourceId(actorUid, 'شناسه کاربر');
  if (expectedOwnerUid !== undefined) {
    assertValidResourceId(expectedOwnerUid, 'شناسه مالک موسسه');
  }

  const unread = messages.filter((m) => !m.readByUids.includes(actorUid)).slice(0, 40);
  if (unread.length === 0) return;

  for (const m of unread) {
    assertValidResourceId(m.messageId, 'شناسه پیام');
  }

  const ownerUidHint = expectedOwnerUid ?? unread[0]?.firmOwnerUid;
  if (isValidClientResourceId(ownerUidHint)) {
    const firmCtx: FirmScopeContext = { firmId, ownerUid: ownerUidHint, actorUid };
    await repo.runFirmTransaction(
      firmCtx,
      async (tx) => {
        const snapshots = await Promise.all(
          unread.map((msg) =>
            tx.getOptionalScoped<ThreadMessageDoc>(['threads', threadId, 'messages', msg.messageId]),
          ),
        );
        for (const liveMsg of snapshots) {
          if (!liveMsg) continue;
          if (!liveMsg.readByUids.includes(actorUid)) {
            tx.updateScoped(
              ['threads', threadId, 'messages', liveMsg.messageId],
              { readByUids: [...liveMsg.readByUids, actorUid] },
              { allowedKeys: MESSAGE_READ_UPDATE_KEYS, omitUpdatedAt: true },
            );
          }
        }
      },
      `firms/${firmId}/threads/${threadId}/messages`,
    );
    return;
  }

  await repo.adapter.runTransaction(async (rawTx) => {
    const snaps = await Promise.all(
      unread.map((msg) =>
        rawTx.get<ThreadMessageDoc>(['firms', firmId, 'threads', threadId, 'messages', msg.messageId]),
      ),
    );
    for (const snap of snaps) {
      if (!snap.exists || !snap.data) continue;
      if (!isValidClientResourceId(snap.data.firmOwnerUid)) {
        throw new ClientRepositoryError(
          'TENANT_ISOLATION_VIOLATION',
          `تعارض مالکیت موسسه در مسیر ${snap.path}: شناسه مالک موسسه پیام وجود ندارد یا معتبر نیست.`,
        );
      }
      assertDocBelongsToFirm(
        snap.data as unknown as Record<string, unknown>,
        { firmId, ownerUid: snap.data.firmOwnerUid },
        snap.path,
      );
      if (!snap.data.readByUids.includes(actorUid)) {
        rawTx.update(['firms', firmId, 'threads', threadId, 'messages', snap.data.messageId], {
          readByUids: [...snap.data.readByUids, actorUid],
        });
      }
    }
  });
}

export async function updateThreadStatus(
  firm: FirmDoc,
  memberships: readonly FirmMembershipDoc[],
  actorUid: string,
  thread: MessageThreadDoc,
  status: ThreadStatus,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');
  assertValidResourceId(thread.threadId, 'شناسه گفتگو');

  const auditId = generateId('aud');
  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveThread = await tx.getScoped<MessageThreadDoc>(['threads', thread.threadId]);
      tx.updateScoped(
        ['threads', liveThread.threadId],
        {
          status,
          staffAccessUids: buildStaffAccessUids(firm, memberships, actorUid),
        },
        { allowedKeys: THREAD_STATUS_UPDATE_KEYS },
      );

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: firm.firmId,
        firmOwnerUid: firm.ownerUid,
        actorUid,
        action: 'THREAD_STATUS_UPDATED',
        resourceType: 'MESSAGE_THREAD',
        resourceId: liveThread.threadId,
        outcome: 'SUCCESS',
        summary: `تغییر وضعیت گفتگوی «${liveThread.subject}» به ${status}`,
        createdAt: repo.adapter.serverTimestamp(),
      });
    },
    `firms/${firm.firmId}/threads/${thread.threadId}`,
  );
}

export async function markNotificationRead(
  firmId: string,
  notificationId: string,
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  assertValidResourceId(firmId, 'شناسه موسسه');
  assertValidResourceId(notificationId, 'شناسه اعلان');

  await repo.adapter.runTransaction(async (rawTx) => {
    const path = ['firms', firmId, 'notifications', notificationId] as const;
    const snap = await rawTx.get<FirmNotificationDoc>(path);
    if (!snap.exists || !snap.data) {
      throw new ClientRepositoryError('NOT_FOUND', `اعلان ${notificationId} یافت نشد.`);
    }
    if (snap.data.firmId !== firmId) {
      throw new ClientRepositoryError('TENANT_ISOLATION_VIOLATION', 'اعلان متعلق به این موسسه نیست.');
    }
    if (!snap.data.isRead) {
      rawTx.update(path, {
        isRead: true,
        readAt: repo.adapter.serverTimestamp(),
      });
    }
  });
}

export async function markAllNotificationsRead(
  firmId: string,
  notifications: readonly FirmNotificationDoc[],
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  assertValidResourceId(firmId, 'شناسه موسسه');
  const unread = notifications.filter((n) => !n.isRead).slice(0, 50);
  if (unread.length === 0) return;

  for (const n of unread) {
    assertValidResourceId(n.notificationId, 'شناسه اعلان');
  }

  await repo.adapter.runTransaction(async (rawTx) => {
    const snaps = await Promise.all(
      unread.map((n) =>
        rawTx.get<FirmNotificationDoc>(['firms', firmId, 'notifications', n.notificationId]),
      ),
    );
    const nowServer = repo.adapter.serverTimestamp();
    for (const snap of snaps) {
      if (!snap.exists || !snap.data) continue;
      if (snap.data.firmId !== firmId) {
        throw new ClientRepositoryError('TENANT_ISOLATION_VIOLATION', 'اعلان متعلق به این موسسه نیست.');
      }
      if (!snap.data.isRead) {
        rawTx.update(['firms', firmId, 'notifications', snap.data.notificationId], {
          isRead: true,
          readAt: nowServer,
        });
      }
    }
  });
}

export async function saveNotificationPreferences(
  firm: FirmDoc,
  actorUid: string,
  prefs: {
    inAppEnabled: boolean;
    emailDigestEnabled: boolean;
    smsCriticalAlertsEnabled: boolean;
  },
  repo: FirmRepository = defaultFirmRepository,
): Promise<void> {
  const firmCtx: FirmScopeContext = {
    firmId: firm.firmId,
    ownerUid: firm.ownerUid,
    actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(actorUid, 'شناسه کاربر');

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const existing = await tx.getOptionalScoped<NotificationPrefDoc>([
        'notificationPrefs',
        actorUid,
      ]);
      if (existing) {
        tx.updateScoped(
          ['notificationPrefs', actorUid],
          {
            inAppEnabled: prefs.inAppEnabled,
            emailDigestEnabled: prefs.emailDigestEnabled,
            smsCriticalAlertsEnabled: prefs.smsCriticalAlertsEnabled,
          },
          { allowedKeys: NOTIFICATION_PREF_UPDATE_KEYS },
        );
      } else {
        tx.setScoped(['notificationPrefs', actorUid], {
          prefUid: actorUid,
          firmId: firm.firmId,
          firmOwnerUid: firm.ownerUid,
          inAppEnabled: prefs.inAppEnabled,
          emailDigestEnabled: prefs.emailDigestEnabled,
          smsCriticalAlertsEnabled: prefs.smsCriticalAlertsEnabled,
          updatedAt: repo.adapter.serverTimestamp(),
        });
      }
    },
    `firms/${firm.firmId}/notificationPrefs/${actorUid}`,
  );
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
  fetchImpl: typeof fetch = fetch,
): Promise<{
  status: 'ACCEPTED_BY_PROVIDER' | 'DELIVERY_FAILED' | 'NOT_CONFIGURED_SANDBOX';
  providerName: string;
  detailFa: string;
}> {
  assertValidResourceId(payload.firmId, 'شناسه موسسه');
  const idToken = await user.getIdToken();
  const res = await fetchApiWithTimeout(
    fetchImpl,
    '/api/v1/notifications/dispatch',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    },
    { timeoutMs: 20_000, retryOnGetOnly: true, maxGetRetries: 0 },
  );

  const json = (await res.json().catch(() => null)) as {
    status?: 'ACCEPTED_BY_PROVIDER' | 'DELIVERY_FAILED' | 'NOT_CONFIGURED_SANDBOX';
    providerName?: string;
    detailFa?: string;
    error?: { message?: string };
  } | null;

  if (!res.ok || !json?.status) {
    throw new Error(json?.error?.message ?? `خطا در فراخوانی سرویس ارسال اعلان (${res.status})`);
  }

  return {
    status: json.status,
    providerName: json.providerName ?? '',
    detailFa: json.detailFa ?? '',
  };
}

