import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { isStaffRoleList } from '../../../shared/auth/roles.ts';
import { translate } from '../../../shared/localization/i18n.ts';
import type { LocaleMode } from '../../../shared/localization/locale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import { useOptionalI18n } from '../../theme/ThemeProvider.tsx';
import type {
  CaseReferenceDoc,
  MatterDoc,
  MatterEventDoc,
  MatterInternalNoteDoc,
  MatterPartyDoc,
  MatterProceedingDoc,
} from './matterService.ts';

export interface FirmMattersState {
  loadingMatters: boolean;
  loadingDetails: boolean;
  error: string | null;
  matters: MatterDoc[];
  proceedings: MatterProceedingDoc[];
  caseReferences: CaseReferenceDoc[];
  parties: MatterPartyDoc[];
  events: MatterEventDoc[];
  notes: MatterInternalNoteDoc[];
}

export function useFirmMatters(
  selectedMatterId: string | null,
  audience: 'staff' | 'portal' = 'staff',
): FirmMattersState {
  const { authReady, user, activeFirm, activeMembership } = useAuth();
  const i18n = useOptionalI18n();
  const locale: LocaleMode = i18n?.locale ?? 'fa';

  const [loadingMatters, setLoadingMatters] = useState(true);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matters, setMatters] = useState<MatterDoc[]>([]);
  const [proceedings, setProceedings] = useState<MatterProceedingDoc[]>([]);
  const [caseReferences, setCaseReferences] = useState<CaseReferenceDoc[]>([]);
  const [parties, setParties] = useState<MatterPartyDoc[]>([]);
  const [events, setEvents] = useState<MatterEventDoc[]>([]);
  const [notes, setNotes] = useState<MatterInternalNoteDoc[]>([]);

  const isStaff = Boolean(
    activeMembership && activeMembership.status === 'ACTIVE' && isStaffRoleList(activeMembership.roles),
  );
  const isActiveMember = Boolean(activeMembership && activeMembership.status === 'ACTIVE');

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !user.emailVerified ||
      !activeFirm ||
      !isActiveMember ||
      (audience === 'staff' && !isStaff)
    ) {
      setMatters([]);
      setError(null);
      setLoadingMatters(false);
      return;
    }

    setLoadingMatters(true);
    setError(null);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const mattersQuery =
      audience === 'portal'
        ? query(
            collection(db, 'firms', firmId, 'matters'),
            where('linkedClientPortalUid', '==', user.uid),
            where('clientPortalVisible', '==', true),
            limit(150),
          )
        : isOwner
          ? query(
              collection(db, 'firms', firmId, 'matters'),
              where('firmOwnerUid', '==', user.uid),
              limit(150),
            )
          : query(
              collection(db, 'firms', firmId, 'matters'),
              where('staffAccessUids', 'array-contains', user.uid),
              limit(150),
            );

    const unsubMatters = onSnapshot(
      mattersQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as MatterDoc);
        list.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
        setMatters(list);
        setLoadingMatters(false);
      },
      (err) => {
        console.error('[useFirmMatters] listener error', err);
        setError(err instanceof Error ? err.message : translate(locale, 'matters.loadErrDefault'));
        setLoadingMatters(false);
      },
    );

    return () => unsubMatters();
  }, [authReady, user, activeFirm, isActiveMember, isStaff, audience, locale]);

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !user.emailVerified ||
      !activeFirm ||
      !isActiveMember ||
      !selectedMatterId ||
      (audience === 'staff' && !isStaff)
    ) {
      setProceedings([]);
      setCaseReferences([]);
      setParties([]);
      setEvents([]);
      setNotes([]);
      setLoadingDetails(false);
      return;
    }

    setLoadingDetails(true);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const childQuery = (subcollection: string) =>
      audience === 'portal'
        ? query(
            collection(db, 'firms', firmId, 'matters', selectedMatterId, subcollection),
            where('linkedClientPortalUid', '==', user.uid),
            where('clientVisible', '==', true),
            limit(150),
          )
        : isOwner
          ? query(
              collection(db, 'firms', firmId, 'matters', selectedMatterId, subcollection),
              where('firmOwnerUid', '==', user.uid),
              limit(150),
            )
          : query(
              collection(db, 'firms', firmId, 'matters', selectedMatterId, subcollection),
              where('staffAccessUids', 'array-contains', user.uid),
              limit(150),
            );

    const onDetailErr = (sub: string) => (err: unknown) => {
      console.error(`[useFirmMatters] listener error on ${sub}`, err);
      setLoadingDetails(false);
    };

    const unsubProceedings = onSnapshot(
      childQuery('proceedings'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as MatterProceedingDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setProceedings(list);
        setLoadingDetails(false);
      },
      onDetailErr('proceedings'),
    );

    const unsubCaseRefs = onSnapshot(
      childQuery('caseReferences'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as CaseReferenceDoc);
        list.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
        setCaseReferences(list);
      },
      onDetailErr('caseReferences'),
    );

    const unsubEvents = onSnapshot(
      childQuery('events'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as MatterEventDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setEvents(list);
      },
      onDetailErr('events'),
    );

    let unsubParties: (() => void) | undefined;
    let unsubNotes: (() => void) | undefined;

    // Parties & Internal Staff Notes are strictly excluded from Client Portal queries
    if (audience === 'staff') {
      unsubParties = onSnapshot(
        childQuery('parties'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as MatterPartyDoc);
          list.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
          setParties(list);
        },
        onDetailErr('parties'),
      );

      unsubNotes = onSnapshot(
        childQuery('notes'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as MatterInternalNoteDoc);
          list.sort((a, b) => {
            if (a.isPinned !== b.isPinned) return Number(b.isPinned) - Number(a.isPinned);
            return (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0);
          });
          setNotes(list);
        },
        onDetailErr('notes'),
      );
    } else {
      setParties([]);
      setNotes([]);
    }

    return () => {
      unsubProceedings();
      unsubCaseRefs();
      unsubEvents();
      unsubParties?.();
      unsubNotes?.();
    };
  }, [authReady, user, activeFirm, isActiveMember, isStaff, selectedMatterId, audience]);

  return {
    loadingMatters,
    loadingDetails,
    error,
    matters,
    proceedings,
    caseReferences,
    parties,
    events,
    notes,
  };
}
