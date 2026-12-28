import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { isStaffRoleList } from '../../../shared/auth/roles.ts';
import { translate } from '../../../shared/localization/i18n.ts';
import type { LocaleMode } from '../../../shared/localization/locale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import { OperationType } from '../../lib/firestoreErrors.ts';
import { useOptionalI18n } from '../../theme/ThemeProvider.tsx';
import type {
  ClientInquiryDoc,
  ClientRecordDoc,
  ConflictCheckDoc,
  ConsultationDoc,
  FirmDepartmentDoc,
  FirmHolidayDoc,
  FirmPracticeConfigDoc,
  OpposingPartyDoc,
} from './crmService.ts';

export interface FirmCrmState {
  loading: boolean;
  error: string | null;
  practiceConfig: FirmPracticeConfigDoc | null;
  departments: FirmDepartmentDoc[];
  holidays: FirmHolidayDoc[];
  clients: ClientRecordDoc[];
  inquiries: ClientInquiryDoc[];
  opposingParties: OpposingPartyDoc[];
  conflictChecks: ConflictCheckDoc[];
  consultations: ConsultationDoc[];
}

function formatListenerError(
  err: unknown,
  op: OperationType,
  path: string,
  locale: LocaleMode,
): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
    return translate(locale, 'crm.listener.permissionDenied', { path });
  }
  return translate(locale, 'crm.listener.syncFailed', { op, msg });
}

export function useFirmCrm(): FirmCrmState {
  const { authReady, user, activeFirm, activeMembership } = useAuth();
  const i18n = useOptionalI18n();
  const locale: LocaleMode = i18n?.locale ?? 'fa';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [practiceConfig, setPracticeConfig] = useState<FirmPracticeConfigDoc | null>(null);
  const [departments, setDepartments] = useState<FirmDepartmentDoc[]>([]);
  const [holidays, setHolidays] = useState<FirmHolidayDoc[]>([]);
  const [clients, setClients] = useState<ClientRecordDoc[]>([]);
  const [inquiries, setInquiries] = useState<ClientInquiryDoc[]>([]);
  const [opposingParties, setOpposingParties] = useState<OpposingPartyDoc[]>([]);
  const [conflictChecks, setConflictChecks] = useState<ConflictCheckDoc[]>([]);
  const [consultations, setConsultations] = useState<ConsultationDoc[]>([]);

  const isStaff = Boolean(
    activeMembership && activeMembership.status === 'ACTIVE' && isStaffRoleList(activeMembership.roles),
  );

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !activeFirm || !isStaff) {
      setPracticeConfig(null);
      setDepartments([]);
      setHolidays([]);
      setClients([]);
      setInquiries([]);
      setOpposingParties([]);
      setConflictChecks([]);
      setConsultations([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const scopedQuery = (subcollection: string) =>
      isOwner
        ? query(
            collection(db, 'firms', firmId, subcollection),
            where('firmOwnerUid', '==', user.uid),
            limit(200),
          )
        : query(
            collection(db, 'firms', firmId, subcollection),
            where('staffAccessUids', 'array-contains', user.uid),
            limit(200),
          );

    const onSubError = (op: OperationType, path: string) => (err: unknown) => {
      console.error(`[useFirmCrm] listener error on ${path}`, err);
      setError(formatListenerError(err, op, path, locale));
      setLoading(false);
    };

    const unsubPractice = onSnapshot(
      doc(db, 'firms', firmId, 'settings', 'practice'),
      (snap) => {
        setPracticeConfig(snap.exists() ? (snap.data() as FirmPracticeConfigDoc) : null);
      },
      onSubError(OperationType.GET, `firms/${firmId}/settings/practice`),
    );

    const unsubDepartments = onSnapshot(
      scopedQuery('departments'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as FirmDepartmentDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setDepartments(list);
      },
      onSubError(OperationType.LIST, `firms/${firmId}/departments`),
    );

    const unsubHolidays = onSnapshot(
      scopedQuery('holidays'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as FirmHolidayDoc);
        list.sort((a, b) => a.jalaliDate.localeCompare(b.jalaliDate));
        setHolidays(list);
      },
      onSubError(OperationType.LIST, `firms/${firmId}/holidays`),
    );

    const unsubClients = onSnapshot(
      scopedQuery('clients'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ClientRecordDoc);
        list.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
        setClients(list);
        setLoading(false);
      },
      onSubError(OperationType.LIST, `firms/${firmId}/clients`),
    );

    const unsubInquiries = onSnapshot(
      scopedQuery('inquiries'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ClientInquiryDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setInquiries(list);
      },
      onSubError(OperationType.LIST, `firms/${firmId}/inquiries`),
    );

    const unsubParties = onSnapshot(
      scopedQuery('opposingParties'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as OpposingPartyDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setOpposingParties(list);
      },
      onSubError(OperationType.LIST, `firms/${firmId}/opposingParties`),
    );

    const unsubConflicts = onSnapshot(
      scopedQuery('conflictChecks'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ConflictCheckDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setConflictChecks(list);
      },
      onSubError(OperationType.LIST, `firms/${firmId}/conflictChecks`),
    );

    const unsubConsultations = onSnapshot(
      scopedQuery('consultations'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ConsultationDoc);
        list.sort((a, b) => b.scheduledAtIso.localeCompare(a.scheduledAtIso));
        setConsultations(list);
        setLoading(false);
      },
      onSubError(OperationType.LIST, `firms/${firmId}/consultations`),
    );

    return () => {
      unsubPractice();
      unsubDepartments();
      unsubHolidays();
      unsubClients();
      unsubInquiries();
      unsubParties();
      unsubConflicts();
      unsubConsultations();
    };
  }, [authReady, user, activeFirm, isStaff, locale]);

  return {
    loading,
    error,
    practiceConfig,
    departments,
    holidays,
    clients,
    inquiries,
    opposingParties,
    conflictChecks,
    consultations,
  };
}
