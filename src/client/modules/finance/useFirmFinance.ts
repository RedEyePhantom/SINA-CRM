import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { db } from '../../lib/firebase.ts';
import type {
  CaseExpenseDoc,
  InvoiceDoc,
  InvoiceInstallmentDoc,
  LedgerEntryDoc,
  PaymentRecordDoc,
} from './financeService.ts';

export interface FirmFinanceState {
  loading: boolean;
  error: string | null;
  invoices: InvoiceDoc[];
  installments: InvoiceInstallmentDoc[];
  payments: PaymentRecordDoc[];
  expenses: CaseExpenseDoc[];
  ledgerEntries: LedgerEntryDoc[];
}

export function useFirmFinance(audience: 'staff' | 'portal' = 'staff'): FirmFinanceState {
  const { authReady, user, activeFirm, activeMembership } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<InvoiceDoc[]>([]);
  const [installments, setInstallments] = useState<InvoiceInstallmentDoc[]>([]);
  const [payments, setPayments] = useState<PaymentRecordDoc[]>([]);
  const [expenses, setExpenses] = useState<CaseExpenseDoc[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntryDoc[]>([]);

  const isActiveMember = Boolean(activeMembership && activeMembership.status === 'ACTIVE');
  const roles = activeMembership?.roles ?? [];
  const canReadStaffFinance = hasPermission(roles, 'finance.read');
  const canReadPortalFinance =
    hasPermission(roles, 'finance.portal.own') || hasPermission(roles, 'finance.read');

  useEffect(() => {
    const allowed =
      authReady &&
      Boolean(user && user.emailVerified && activeFirm && isActiveMember) &&
      (audience === 'staff' ? canReadStaffFinance : canReadPortalFinance);

    if (!allowed || !user || !activeFirm) {
      setInvoices([]);
      setInstallments([]);
      setPayments([]);
      setExpenses([]);
      setLedgerEntries([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const firmId = activeFirm.firmId;
    const isOwner = activeFirm.ownerUid === user.uid;

    const buildScopedQuery = (subcollection: string) =>
      audience === 'portal'
        ? query(
            collection(db, 'firms', firmId, subcollection),
            where('linkedClientPortalUid', '==', user.uid),
            where('clientVisible', '==', true),
            limit(200),
          )
        : isOwner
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

    const onFinErr = (sub: string) => (err: unknown) => {
      console.error(`[useFirmFinance] listener error on ${sub}`, err);
      setError(err instanceof Error ? err.message : 'خطا در همگام‌سازی اطلاعات مالی');
      setLoading(false);
    };

    const unsubInvoices = onSnapshot(
      buildScopedQuery('invoices'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as InvoiceDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setInvoices(list);
        setLoading(false);
      },
      onFinErr('invoices'),
    );

    const unsubInstallments = onSnapshot(
      buildScopedQuery('installments'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as InvoiceInstallmentDoc);
        list.sort((a, b) => a.installmentNumber - b.installmentNumber);
        setInstallments(list);
      },
      onFinErr('installments'),
    );

    const unsubPayments = onSnapshot(
      buildScopedQuery('payments'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as PaymentRecordDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setPayments(list);
      },
      onFinErr('payments'),
    );

    const unsubLedger = onSnapshot(
      buildScopedQuery('ledger'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as LedgerEntryDoc);
        list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setLedgerEntries(list);
      },
      onFinErr('ledger'),
    );

    let unsubExpenses: (() => void) | undefined;
    if (audience === 'staff') {
      unsubExpenses = onSnapshot(
        buildScopedQuery('expenses'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as CaseExpenseDoc);
          list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
          setExpenses(list);
        },
        onFinErr('expenses'),
      );
    } else {
      setExpenses([]);
    }

    return () => {
      unsubInvoices();
      unsubInstallments();
      unsubPayments();
      unsubLedger();
      unsubExpenses?.();
    };
  }, [
    authReady,
    user,
    activeFirm,
    isActiveMember,
    audience,
    canReadStaffFinance,
    canReadPortalFinance,
  ]);

  return {
    loading,
    error,
    invoices,
    installments,
    payments,
    expenses,
    ledgerEntries,
  };
}
