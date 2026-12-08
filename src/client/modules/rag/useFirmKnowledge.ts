import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
import type { KnowledgeChunkDoc, KnowledgeSourceDoc } from './knowledgeService.ts';

export interface FirmKnowledgeState {
  loading: boolean;
  sources: KnowledgeSourceDoc[];
  chunks: KnowledgeChunkDoc[];
}

export function useFirmKnowledge(): FirmKnowledgeState {
  const { authReady, user, activeFirm, activeMembership } = useAuth();

  const [loading, setLoading] = useState(true);
  const [sources, setSources] = useState<KnowledgeSourceDoc[]>([]);
  const [chunks, setChunks] = useState<KnowledgeChunkDoc[]>([]);

  const isActiveMember = Boolean(activeMembership && activeMembership.status === 'ACTIVE');
  const roles = activeMembership?.roles ?? [];
  const canAccessKnowledge = hasPermission(roles, 'ai.assistant.use');

  useEffect(() => {
    const allowed =
      authReady &&
      Boolean(user && user.emailVerified && activeFirm && isActiveMember && canAccessKnowledge);

    if (!allowed || !user || !activeFirm) {
      setSources([]);
      setChunks([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const sourcesQuery = isOwner
      ? query(
          collection(db, 'firms', firmId, 'knowledgeSources'),
          where('firmOwnerUid', '==', user.uid),
          limit(100),
        )
      : query(
          collection(db, 'firms', firmId, 'knowledgeSources'),
          where('staffAccessUids', 'array-contains', user.uid),
          limit(100),
        );

    const unsubSources = onSnapshot(
      sourcesQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as KnowledgeSourceDoc);
        list.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
        setSources(list);
        setLoading(false);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `firms/${firmId}/knowledgeSources`),
    );

    const chunksQuery = isOwner
      ? query(
          collection(db, 'firms', firmId, 'knowledgeChunks'),
          where('firmOwnerUid', '==', user.uid),
          limit(400),
        )
      : query(
          collection(db, 'firms', firmId, 'knowledgeChunks'),
          where('staffAccessUids', 'array-contains', user.uid),
          limit(400),
        );

    const unsubChunks = onSnapshot(
      chunksQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as KnowledgeChunkDoc);
        list.sort((a, b) => a.chunkIndex - b.chunkIndex);
        setChunks(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `firms/${firmId}/knowledgeChunks`),
    );

    return () => {
      unsubSources();
      unsubChunks();
    };
  }, [authReady, user, activeFirm, isActiveMember, canAccessKnowledge]);

  return {
    loading,
    sources,
    chunks,
  };
}
