import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import { useOptionalI18n } from '../../theme/ThemeProvider.tsx';
import type { AiDraftDoc, AiDraftVersionDoc } from './draftingService.ts';

export interface FirmDraftsState {
  loadingDrafts: boolean;
  loadingVersions: boolean;
  drafts: AiDraftDoc[];
  versions: AiDraftVersionDoc[];
  error: string | null;
}

export function useFirmDrafts(selectedDraftId: string | null): FirmDraftsState {
  const { authReady, user, activeFirm, activeMembership } = useAuth();
  const { locale } = useOptionalI18n();

  const [loadingDrafts, setLoadingDrafts] = useState(true);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [drafts, setDrafts] = useState<AiDraftDoc[]>([]);
  const [versions, setVersions] = useState<AiDraftVersionDoc[]>([]);
  const [rawError, setRawError] = useState<string | null>(null);

  const isActiveMember = Boolean(activeMembership && activeMembership.status === 'ACTIVE');
  const roles = activeMembership?.roles ?? [];
  const canUseAi = hasPermission(roles, 'ai.assistant.use');

  useEffect(() => {
    const allowed =
      authReady && Boolean(user && user.emailVerified && activeFirm && isActiveMember && canUseAi);

    if (!allowed || !user || !activeFirm) {
      setDrafts([]);
      setLoadingDrafts(false);
      return;
    }

    setLoadingDrafts(true);
    setRawError(null);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const draftsQuery = isOwner
      ? query(
          collection(db, 'firms', firmId, 'aiDrafts'),
          where('firmOwnerUid', '==', user.uid),
          limit(60),
        )
      : query(
          collection(db, 'firms', firmId, 'aiDrafts'),
          where('staffAccessUids', 'array-contains', user.uid),
          limit(60),
        );

    const unsubDrafts = onSnapshot(
      draftsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AiDraftDoc);
        list.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
        setDrafts(list);
        setLoadingDrafts(false);
      },
      (err) => {
        setRawError(err instanceof Error && err.message.trim() ? err.message : ' ');
        setLoadingDrafts(false);
      },
    );

    return () => unsubDrafts();
  }, [authReady, user, activeFirm, isActiveMember, canUseAi]);

  useEffect(() => {
    const allowed =
      authReady &&
      Boolean(user && user.emailVerified && activeFirm && isActiveMember && canUseAi && selectedDraftId);

    if (!allowed || !user || !activeFirm || !selectedDraftId) {
      setVersions([]);
      setLoadingVersions(false);
      return;
    }

    setLoadingVersions(true);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const versionsQuery = isOwner
      ? query(
          collection(db, 'firms', firmId, 'aiDrafts', selectedDraftId, 'versions'),
          where('firmOwnerUid', '==', user.uid),
          limit(100),
        )
      : query(
          collection(db, 'firms', firmId, 'aiDrafts', selectedDraftId, 'versions'),
          where('staffAccessUids', 'array-contains', user.uid),
          limit(100),
        );

    const unsubVersions = onSnapshot(
      versionsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AiDraftVersionDoc);
        list.sort((a, b) => b.versionNumber - a.versionNumber);
        setVersions(list);
        setLoadingVersions(false);
      },
      (err) => {
        setRawError(err instanceof Error && err.message.trim() ? err.message : ' ');
        setLoadingVersions(false);
      },
    );

    return () => unsubVersions();
  }, [authReady, user, activeFirm, isActiveMember, canUseAi, selectedDraftId]);

  const error = rawError
    ? localizeErrorMessage(rawError, locale, 'ai.draftsLoadFailed')
    : null;

  return {
    loadingDrafts,
    loadingVersions,
    drafts,
    versions,
    error,
  };
}
