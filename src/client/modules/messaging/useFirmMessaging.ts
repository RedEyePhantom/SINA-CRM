import { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { hasPermission, isStaffRoleList } from '../../../shared/auth/roles.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import { useOptionalI18n } from '../../theme/ThemeProvider.tsx';
import type {
  FirmNotificationDoc,
  MessageThreadDoc,
  NotificationPrefDoc,
  ThreadMessageDoc,
} from './messagingService.ts';

export interface FirmMessagingState {
  loadingThreads: boolean;
  loadingMessages: boolean;
  error: string | null;
  threads: MessageThreadDoc[];
  messages: ThreadMessageDoc[];
}

export function useFirmMessaging(
  selectedThreadId: string | null,
  audience: 'staff' | 'portal' = 'staff',
): FirmMessagingState {
  const { authReady, user, activeFirm, activeMembership } = useAuth();
  const { locale } = useOptionalI18n();
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [rawError, setRawError] = useState<string | null>(null);
  const [threads, setThreads] = useState<MessageThreadDoc[]>([]);
  const [messages, setMessages] = useState<ThreadMessageDoc[]>([]);

  const isStaff = Boolean(
    activeMembership && activeMembership.status === 'ACTIVE' && isStaffRoleList(activeMembership.roles),
  );
  const isActiveMember = Boolean(activeMembership && activeMembership.status === 'ACTIVE');
  const canReadClientChannel = Boolean(
    activeMembership && hasPermission(activeMembership.roles, 'messages.client.read'),
  );

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !user.emailVerified ||
      !activeFirm ||
      !isActiveMember ||
      (audience === 'staff' && !isStaff)
    ) {
      setThreads([]);
      setRawError(null);
      setLoadingThreads(false);
      return;
    }

    setLoadingThreads(true);
    setRawError(null);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const threadsQuery =
      audience === 'portal'
        ? query(
            collection(db, 'firms', firmId, 'threads'),
            where('linkedClientPortalUid', '==', user.uid),
            where('clientVisible', '==', true),
            limit(100),
          )
        : isOwner
          ? query(collection(db, 'firms', firmId, 'threads'), where('firmOwnerUid', '==', user.uid), limit(100))
          : query(
              collection(db, 'firms', firmId, 'threads'),
              where('staffAccessUids', 'array-contains', user.uid),
              limit(100),
            );

    const unsub = onSnapshot(
      threadsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as MessageThreadDoc)
          .filter((t) => {
            if (audience === 'portal') return t.channelType === 'CLIENT_PORTAL';
            if (t.channelType === 'CLIENT_PORTAL' && !canReadClientChannel) return false;
            return true;
          });
        list.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
        setThreads(list);
        setLoadingThreads(false);
      },
      (err) => {
        console.error(`[useFirmMessaging] listener error on firms/${firmId}/threads`, err);
        setRawError(err instanceof Error ? err.message : ' ');
        setLoadingThreads(false);
      },
    );

    return () => unsub();
  }, [authReady, user, activeFirm, isActiveMember, isStaff, canReadClientChannel, audience]);

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !user.emailVerified ||
      !activeFirm ||
      !isActiveMember ||
      !selectedThreadId ||
      (audience === 'staff' && !isStaff)
    ) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }

    setLoadingMessages(true);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const msgQuery =
      audience === 'portal'
        ? query(
            collection(db, 'firms', firmId, 'threads', selectedThreadId, 'messages'),
            where('linkedClientPortalUid', '==', user.uid),
            where('clientVisible', '==', true),
            limit(200),
          )
        : isOwner
          ? query(
              collection(db, 'firms', firmId, 'threads', selectedThreadId, 'messages'),
              where('firmOwnerUid', '==', user.uid),
              limit(200),
            )
          : query(
              collection(db, 'firms', firmId, 'threads', selectedThreadId, 'messages'),
              where('staffAccessUids', 'array-contains', user.uid),
              limit(200),
            );

    const unsub = onSnapshot(
      msgQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as ThreadMessageDoc)
          .filter((m) => (audience === 'portal' ? m.channelType === 'CLIENT_PORTAL' : true));
        list.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
        setMessages(list);
        setLoadingMessages(false);
      },
      (err) => {
        console.error(
          `[useFirmMessaging] listener error on firms/${firmId}/threads/${selectedThreadId}/messages`,
          err,
        );
        setRawError(err instanceof Error ? err.message : ' ');
        setLoadingMessages(false);
      },
    );

    return () => unsub();
  }, [authReady, user, activeFirm, isActiveMember, isStaff, selectedThreadId, audience]);

  const error = rawError ? localizeErrorMessage(rawError, locale, 'common.actionFailed') : null;
  return { loadingThreads, loadingMessages, error, threads, messages };
}

export function useFirmNotifications(): {
  loading: boolean;
  error: string | null;
  notifications: FirmNotificationDoc[];
  unreadCount: number;
  preferences: NotificationPrefDoc | null;
} {
  const { authReady, user, activeFirm, activeMembership } = useAuth();
  const { locale } = useOptionalI18n();
  const [loading, setLoading] = useState(true);
  const [rawError, setRawError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<FirmNotificationDoc[]>([]);
  const [preferences, setPreferences] = useState<NotificationPrefDoc | null>(null);

  const isActiveMember = Boolean(activeMembership && activeMembership.status === 'ACTIVE');

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !activeFirm || !isActiveMember) {
      setNotifications([]);
      setPreferences(null);
      setRawError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setRawError(null);
    const firmId = activeFirm.firmId;
    const notifQuery = query(
      collection(db, 'firms', firmId, 'notifications'),
      where('recipientUid', '==', user.uid),
      limit(100),
    );

    const unsubNotifs = onSnapshot(
      notifQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as FirmNotificationDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setNotifications(list);
        setLoading(false);
      },
      (err) => {
        console.error(`[useFirmNotifications] listener error on firms/${firmId}/notifications`, err);
        setRawError(err instanceof Error ? err.message : ' ');
        setLoading(false);
      },
    );

    const unsubPrefs = onSnapshot(
      doc(db, 'firms', firmId, 'notificationPrefs', user.uid),
      (snap) => {
        setPreferences(snap.exists() ? (snap.data() as NotificationPrefDoc) : null);
      },
      (err) => {
        console.error(
          `[useFirmNotifications] listener error on firms/${firmId}/notificationPrefs/${user.uid}`,
          err,
        );
      },
    );

    return () => {
      unsubNotifs();
      unsubPrefs();
    };
  }, [authReady, user, activeFirm, isActiveMember]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );
  const error = rawError ? localizeErrorMessage(rawError, locale, 'common.actionFailed') : null;
  return { loading, error, notifications, unreadCount, preferences };
}
