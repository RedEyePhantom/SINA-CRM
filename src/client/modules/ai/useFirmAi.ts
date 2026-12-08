import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
import type {
  AiAssistantMessageDoc,
  AiAssistantSessionDoc,
  AiGovernancePolicyDoc,
  AiUsageLogDoc,
} from './aiService.ts';

export interface FirmAiState {
  loading: boolean;
  loadingMessages: boolean;
  policy: AiGovernancePolicyDoc | null;
  sessions: AiAssistantSessionDoc[];
  messages: AiAssistantMessageDoc[];
  usageLogs: AiUsageLogDoc[];
}

export function useFirmAi(selectedSessionId: string | null): FirmAiState {
  const { authReady, user, activeFirm, activeMembership } = useAuth();

  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [policy, setPolicy] = useState<AiGovernancePolicyDoc | null>(null);
  const [sessions, setSessions] = useState<AiAssistantSessionDoc[]>([]);
  const [messages, setMessages] = useState<AiAssistantMessageDoc[]>([]);
  const [usageLogs, setUsageLogs] = useState<AiUsageLogDoc[]>([]);

  const isActiveMember = Boolean(activeMembership && activeMembership.status === 'ACTIVE');
  const roles = activeMembership?.roles ?? [];
  const canUseAi = hasPermission(roles, 'ai.assistant.use');

  useEffect(() => {
    const allowed =
      authReady && Boolean(user && user.emailVerified && activeFirm && isActiveMember && canUseAi);

    if (!allowed || !user || !activeFirm) {
      setPolicy(null);
      setSessions([]);
      setUsageLogs([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const unsubPolicy = onSnapshot(
      doc(db, 'firms', firmId, 'aiPolicies', 'default'),
      (snap) => {
        setPolicy(snap.exists() ? (snap.data() as AiGovernancePolicyDoc) : null);
      },
      (error) => handleFirestoreError(error, OperationType.GET, `firms/${firmId}/aiPolicies/default`),
    );

    const sessionsQuery = isOwner
      ? query(collection(db, 'firms', firmId, 'aiSessions'), where('firmOwnerUid', '==', user.uid), limit(60))
      : query(
          collection(db, 'firms', firmId, 'aiSessions'),
          where('staffAccessUids', 'array-contains', user.uid),
          limit(60),
        );

    const unsubSessions = onSnapshot(
      sessionsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AiAssistantSessionDoc);
        list.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
        setSessions(list);
        setLoading(false);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `firms/${firmId}/aiSessions`),
    );

    const logsQuery = isOwner
      ? query(collection(db, 'firms', firmId, 'aiUsageLogs'), where('firmOwnerUid', '==', user.uid), limit(100))
      : query(
          collection(db, 'firms', firmId, 'aiUsageLogs'),
          where('staffAccessUids', 'array-contains', user.uid),
          limit(100),
        );

    const unsubLogs = onSnapshot(
      logsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AiUsageLogDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setUsageLogs(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `firms/${firmId}/aiUsageLogs`),
    );

    return () => {
      unsubPolicy();
      unsubSessions();
      unsubLogs();
    };
  }, [authReady, user, activeFirm, isActiveMember, canUseAi]);

  useEffect(() => {
    const allowed =
      authReady &&
      Boolean(user && user.emailVerified && activeFirm && isActiveMember && canUseAi && selectedSessionId);

    if (!allowed || !user || !activeFirm || !selectedSessionId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }

    setLoadingMessages(true);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const msgsQuery = isOwner
      ? query(
          collection(db, 'firms', firmId, 'aiSessions', selectedSessionId, 'messages'),
          where('firmOwnerUid', '==', user.uid),
          limit(150),
        )
      : query(
          collection(db, 'firms', firmId, 'aiSessions', selectedSessionId, 'messages'),
          where('staffAccessUids', 'array-contains', user.uid),
          limit(150),
        );

    const unsubMsgs = onSnapshot(
      msgsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AiAssistantMessageDoc);
        list.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
        setMessages(list);
        setLoadingMessages(false);
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `firms/${firmId}/aiSessions/${selectedSessionId}/messages`,
        ),
    );

    return () => unsubMsgs();
  }, [authReady, user, activeFirm, isActiveMember, canUseAi, selectedSessionId]);

  return {
    loading,
    loadingMessages,
    policy,
    sessions,
    messages,
    usageLogs,
  };
}
