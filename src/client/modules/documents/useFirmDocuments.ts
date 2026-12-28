import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { isStaffRoleList } from '../../../shared/auth/roles.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import type { LocaleMode } from '../../../shared/localization/locale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import { useOptionalI18n } from '../../theme/ThemeProvider.tsx';
import type {
  DocumentOcrRecordDoc,
  DocumentVersionDoc,
  FirmDocumentDoc,
} from './documentService.ts';

export interface FirmDocumentsState {
  loadingDocs: boolean;
  loadingDetails: boolean;
  error: string | null;
  documents: FirmDocumentDoc[];
  versions: DocumentVersionDoc[];
  ocrRecords: DocumentOcrRecordDoc[];
}

export function useFirmDocuments(
  selectedDocId: string | null,
  audience: 'staff' | 'portal' = 'staff',
): FirmDocumentsState {
  const { authReady, user, activeFirm, activeMembership } = useAuth();
  const i18n = useOptionalI18n();
  const locale: LocaleMode = i18n?.locale ?? 'fa';

  const [loadingDocs, setLoadingDocs] = useState(true);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<FirmDocumentDoc[]>([]);
  const [versions, setVersions] = useState<DocumentVersionDoc[]>([]);
  const [ocrRecords, setOcrRecords] = useState<DocumentOcrRecordDoc[]>([]);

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
      setDocuments([]);
      setError(null);
      setLoadingDocs(false);
      return;
    }

    setLoadingDocs(true);
    setError(null);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const docsQuery =
      audience === 'portal'
        ? query(
            collection(db, 'firms', firmId, 'documents'),
            where('linkedClientPortalUid', '==', user.uid),
            where('clientVisible', '==', true),
            limit(150),
          )
        : isOwner
          ? query(
              collection(db, 'firms', firmId, 'documents'),
              where('firmOwnerUid', '==', user.uid),
              limit(150),
            )
          : query(
              collection(db, 'firms', firmId, 'documents'),
              where('staffAccessUids', 'array-contains', user.uid),
              limit(150),
            );

    const unsubDocs = onSnapshot(
      docsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as FirmDocumentDoc);
        list.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
        setDocuments(list);
        setLoadingDocs(false);
      },
      (err) => {
        console.error(`[useFirmDocuments] listener error on firms/${firmId}/documents`, err);
        setError(localizeErrorMessage(err, locale, 'docs.syncErr'));
        setLoadingDocs(false);
      },
    );

    return () => unsubDocs();
  }, [authReady, user, activeFirm, isActiveMember, isStaff, audience, locale]);

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !user.emailVerified ||
      !activeFirm ||
      !isActiveMember ||
      !selectedDocId ||
      (audience === 'staff' && !isStaff)
    ) {
      setVersions([]);
      setOcrRecords([]);
      setLoadingDetails(false);
      return;
    }

    setLoadingDetails(true);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const versionsQuery =
      audience === 'portal'
        ? query(
            collection(db, 'firms', firmId, 'documents', selectedDocId, 'versions'),
            where('linkedClientPortalUid', '==', user.uid),
            where('clientVisible', '==', true),
            limit(100),
          )
        : isOwner
          ? query(
              collection(db, 'firms', firmId, 'documents', selectedDocId, 'versions'),
              where('firmOwnerUid', '==', user.uid),
              limit(100),
            )
          : query(
              collection(db, 'firms', firmId, 'documents', selectedDocId, 'versions'),
              where('staffAccessUids', 'array-contains', user.uid),
              limit(100),
            );

    const unsubVersions = onSnapshot(
      versionsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as DocumentVersionDoc);
        list.sort((a, b) => b.versionNumber - a.versionNumber);
        setVersions(list);
        setLoadingDetails(false);
      },
      (err) => {
        console.error(
          `[useFirmDocuments] listener error on firms/${firmId}/documents/${selectedDocId}/versions`,
          err,
        );
        setError(localizeErrorMessage(err, locale, 'docs.versionsSyncErr'));
        setLoadingDetails(false);
      },
    );

    let unsubOcr: (() => void) | undefined;
    if (audience === 'staff') {
      const ocrQuery = isOwner
        ? query(
            collection(db, 'firms', firmId, 'documents', selectedDocId, 'ocrRecords'),
            where('firmOwnerUid', '==', user.uid),
            limit(100),
          )
        : query(
            collection(db, 'firms', firmId, 'documents', selectedDocId, 'ocrRecords'),
            where('staffAccessUids', 'array-contains', user.uid),
            limit(100),
          );

      unsubOcr = onSnapshot(
        ocrQuery,
        (snap) => {
          const list = snap.docs.map((d) => d.data() as DocumentOcrRecordDoc);
          list.sort((a, b) => b.versionNumber - a.versionNumber);
          setOcrRecords(list);
        },
        (err) => {
          console.error(
            `[useFirmDocuments] listener error on firms/${firmId}/documents/${selectedDocId}/ocrRecords`,
            err,
          );
        },
      );
    } else {
      setOcrRecords([]);
    }

    return () => {
      unsubVersions();
      unsubOcr?.();
    };
  }, [authReady, user, activeFirm, isActiveMember, isStaff, selectedDocId, audience, locale]);

  return {
    loadingDocs,
    loadingDetails,
    error,
    documents,
    versions,
    ocrRecords,
  };
}
