import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  FlaskConical,
  Lock,
  Plus,
  Receipt,
  RefreshCcw,
  ShieldAlert,
  Trash2,
  Wallet,
} from 'lucide-react';
import { hasPermission } from '../../../shared/auth/roles.ts';
import {
  EXPENSE_CATEGORIES,
  INVOICE_STATUSES,
  INVOICE_TYPES,
  computeInvoiceTotals,
  getExpenseCategoryLabel,
  getExpenseStatusLabel,
  getInstallmentStatusLabel,
  getInvoiceStatusLabel,
  getInvoiceTypeLabel,
  getLedgerEntryTypeLabel,
  getPaymentEntryKindLabel,
  getPaymentMethodLabel,
  summarizeFirmFinance,
  type ExpenseCategory,
  type InvoiceStatus,
  type InvoiceType,
  type PaymentMethod,
} from '../../../shared/finance/financeTypes.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import type { LocaleMode } from '../../../shared/localization/locale.ts';
import {
  addGregorianDays,
  getTodayTehranGregorianYmd,
} from '../../../shared/schedule/deadlineCalculator.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import { useFirmCrm } from '../crm/useFirmCrm.ts';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import {
  createCaseExpense,
  createInvoiceAndSchedule,
  executeSandboxGatewayPayment,
  issueDraftInvoice,
  recordManualPayment,
  recordRefund,
  toggleInvoicePortalVisibility,
  updateExpenseStatus,
  voidInvoice,
  type CaseExpenseDoc,
  type InvoiceDoc,
  type InvoiceInstallmentDoc,
} from './financeService.ts';
import { useFirmFinance } from './useFirmFinance.ts';

type FinanceTab = 'invoices' | 'expenses' | 'payments' | 'ledger';

function invoiceStatusTone(status: InvoiceStatus): StatusTone {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID' || status === 'ISSUED') return 'info';
  if (status === 'OVERDUE') return 'danger';
  if (status === 'REFUNDED') return 'warning';
  return 'neutral';
}

function parseIntegerField(raw: string): number {
  const digits = toLatinDigits(raw).replace(/[^\d]/g, '');
  if (!digits) return 0;
  return Number.parseInt(digits, 10) || 0;
}

function formatLedgerSummary(summary: string, locale: LocaleMode): string {
  if (locale === 'fa') return summary;
  const trimmed = summary.trim();
  const issuedMatch = /^صدور صورتحساب\s+(\S+)\s+برای\s+(.+)$/.exec(trimmed);
  if (issuedMatch) {
    return `Issued invoice ${issuedMatch[1]} for ${issuedMatch[2]}`;
  }
  const draftIssuedMatch = /^صدور نهایی پیش‌نویس صورتحساب\s+(.+)$/.exec(trimmed);
  if (draftIssuedMatch) {
    return `Finalized draft invoice ${draftIssuedMatch[1]}`;
  }
  const voidedMatch = /^ابطال صورتحساب\s+(.+)$/.exec(trimmed);
  if (voidedMatch) {
    return `Voided invoice ${voidedMatch[1]}`;
  }
  const manualPayMatch = /^وصول دستی صورتحساب\s+(\S+)\s+\((.+)\)$/.exec(trimmed);
  if (manualPayMatch) {
    return `Manual payment collected for ${manualPayMatch[1]} (${manualPayMatch[2]})`;
  }
  const refundMatch = /^استرداد وجه صورتحساب\s+([^:]+):\s*(.+)$/.exec(trimmed);
  if (refundMatch) {
    return `Refund recorded for ${refundMatch[1]}: ${refundMatch[2]}`;
  }
  const expenseMatch = /^ثبت هزینه:\s*(.+)$/.exec(trimmed);
  if (expenseMatch) {
    return `Recorded expense: ${expenseMatch[1]}`;
  }
  const sandboxPayMatch = /^پرداخت آزمایشی \(Sandbox\) صورتحساب\s+(\S+)\s+\((.+)\)$/.exec(trimmed);
  if (sandboxPayMatch) {
    return `Sandbox payment for ${sandboxPayMatch[1]} (${sandboxPayMatch[2]})`;
  }
  return trimmed;
}

interface DraftLineItem {
  title: string;
  quantity: number;
  unitPriceRaw: string;
}

export function FinanceSection() {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { loading, invoices, installments, payments, expenses, ledgerEntries } =
    useFirmFinance('staff');
  const { matters } = useFirmMatters(null, 'staff');
  const { clients, consultations } = useFirmCrm();
  const { notify } = useToast();
  const { locale, isEn, t, formatMoney, getCurrencyLabel, formatDate, formatDigits } = useI18n();

  const roles = activeMembership?.roles ?? [];
  const canReadFinance = hasPermission(roles, 'finance.read');
  const canManageFinance = hasPermission(roles, 'finance.manage');
  const isAdminRole = roles.includes('FIRM_OWNER') || roles.includes('FIRM_ADMIN');

  const [activeTab, setActiveTab] = useState<FinanceTab>('invoices');
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | InvoiceStatus>('ALL');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete((deleted) => {
    if (deleted.resourceType === 'INVOICE' && deleted.docId === selectedInvoiceId) {
      setSelectedInvoiceId(null);
    }
  });
  const [busyAction, setBusyAction] = useState(false);

  // Create Invoice modal
  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);
  const [invTitle, setInvTitle] = useState('');
  const [invType, setInvType] = useState<InvoiceType>('LEGAL_FEES');
  const [invClientName, setInvClientName] = useState('');
  const [invClientId, setInvClientId] = useState('');
  const [invPortalUid, setInvPortalUid] = useState('');
  const [invMatterId, setInvMatterId] = useState('');
  const [invConsultationId, setInvConsultationId] = useState('');
  const [invSourceExpenseId, setInvSourceExpenseId] = useState('');
  const [invDueDateGregorian, setInvDueDateGregorian] = useState(() =>
    addGregorianDays(getTodayTehranGregorianYmd(), 14),
  );
  const [invDiscountRaw, setInvDiscountRaw] = useState('0');
  const [invTaxPercent, setInvTaxPercent] = useState('0');
  const [invInstallmentCount, setInvInstallmentCount] = useState('0');
  const [invIssueImmediately, setInvIssueImmediately] = useState(true);
  const [invNotes, setInvNotes] = useState('');
  const [invLineItems, setInvLineItems] = useState<DraftLineItem[]>([
    { title: '', quantity: 1, unitPriceRaw: '' },
  ]);

  // Manual Payment modal
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [payInstallmentId, setPayInstallmentId] = useState('');
  const [payMethod, setPayMethod] = useState<Exclude<PaymentMethod, 'SANDBOX_GATEWAY'>>('BANK_TRANSFER');
  const [payAmountRaw, setPayAmountRaw] = useState('');
  const [payTrackingRef, setPayTrackingRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Sandbox Test Payment modal
  const [sandboxModalOpen, setSandboxModalOpen] = useState(false);
  const [sandboxInstallmentId, setSandboxInstallmentId] = useState('');
  const [sandboxAmountRaw, setSandboxAmountRaw] = useState('');

  // Refund modal
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundAmountRaw, setRefundAmountRaw] = useState('');
  const [refundTrackingRef, setRefundTrackingRef] = useState('');
  const [refundReason, setRefundReason] = useState('');

  // Create Expense modal
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('COURT_FEE');
  const [expAmountRaw, setExpAmountRaw] = useState('');
  const [expMatterId, setExpMatterId] = useState('');
  const [expDateGregorian, setExpDateGregorian] = useState(() => getTodayTehranGregorianYmd());
  const [expBillable, setExpBillable] = useState(true);
  const [expNotes, setExpNotes] = useState('');

  const currencyUnit = activeFirm?.currencyUnit ?? 'IRT';
  const currencyLabel = getCurrencyLabel(currencyUnit);

  const clientPortalMembers = useMemo(
    () =>
      firmMemberships.filter(
        (m) => m.status === 'ACTIVE' && m.roles.includes('CLIENT'),
      ),
    [firmMemberships],
  );

  const summary = useMemo(
    () => summarizeFirmFinance({ invoices, expenses, installments }),
    [invoices, expenses, installments],
  );

  const filteredInvoices = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.title.toLowerCase().includes(q) ||
        inv.clientName.toLowerCase().includes(q) ||
        (inv.matterInternalRef ?? '').toLowerCase().includes(q)
      );
    });
  }, [invoices, searchText, statusFilter]);

  const selectedInvoice: InvoiceDoc | null = useMemo(() => {
    if (!selectedInvoiceId) return filteredInvoices[0] ?? invoices[0] ?? null;
    return invoices.find((inv) => inv.invoiceId === selectedInvoiceId) ?? null;
  }, [invoices, filteredInvoices, selectedInvoiceId]);

  const selectedInvoiceInstallments: InvoiceInstallmentDoc[] = useMemo(() => {
    if (!selectedInvoice) return [];
    return installments
      .filter((inst) => inst.invoiceId === selectedInvoice.invoiceId)
      .sort((a, b) => a.installmentNumber - b.installmentNumber);
  }, [installments, selectedInvoice]);

  const selectedInvoicePayments = useMemo(() => {
    if (!selectedInvoice) return [];
    return payments.filter((p) => p.invoiceId === selectedInvoice.invoiceId);
  }, [payments, selectedInvoice]);

  const invoiceLiveTotals = useMemo(() => {
    try {
      const cleaned = invLineItems.map((li) => ({
        title: li.title.trim() || t('finance.lineItemFallback'),
        quantity: Math.max(1, li.quantity),
        unitPrice: Math.max(1, parseIntegerField(li.unitPriceRaw)),
      }));
      const hasValidPrices = invLineItems.every((li) => parseIntegerField(li.unitPriceRaw) > 0);
      if (!hasValidPrices) return null;
      return computeInvoiceTotals(
        cleaned,
        parseIntegerField(invDiscountRaw),
        Math.min(25, Math.max(0, parseIntegerField(invTaxPercent))),
        locale,
      );
    } catch {
      return null;
    }
  }, [invLineItems, invDiscountRaw, invTaxPercent, locale, t]);

  const resetInvoiceForm = () => {
    setInvTitle('');
    setInvType('LEGAL_FEES');
    setInvClientName('');
    setInvClientId('');
    setInvPortalUid('');
    setInvMatterId('');
    setInvConsultationId('');
    setInvSourceExpenseId('');
    setInvDueDateGregorian(addGregorianDays(getTodayTehranGregorianYmd(), 14));
    setInvDiscountRaw('0');
    setInvTaxPercent('0');
    setInvInstallmentCount('0');
    setInvIssueImmediately(true);
    setInvNotes('');
    setInvLineItems([{ title: '', quantity: 1, unitPriceRaw: '' }]);
  };

  const openInvoiceFromExpense = (expense: CaseExpenseDoc) => {
    resetInvoiceForm();
    const matchedMatter = matters.find((m) => m.matterId === expense.matterId) ?? null;
    setInvTitle(t('finance.expenseInvoicePrefix', { title: expense.title }));
    setInvType('CASE_EXPENSE');
    setInvSourceExpenseId(expense.expenseId);
    if (matchedMatter) {
      setInvMatterId(matchedMatter.matterId);
      setInvClientName(matchedMatter.primaryClientName);
      if (matchedMatter.primaryClientId) setInvClientId(matchedMatter.primaryClientId);
      setInvPortalUid(matchedMatter.linkedClientPortalUid ?? '');
    }
    setInvLineItems([
      {
        title: `${expense.title} (${getExpenseCategoryLabel(expense.category, locale)})`,
        quantity: 1,
        unitPriceRaw: String(expense.amount),
      },
    ]);
    setCreateInvoiceOpen(true);
  };

  if (!activeFirm || !user || !activeMembership) {
    return <LoadingState label={t('finance.loadingWorkspace')} />;
  }

  if (!canReadFinance) {
    return (
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
        <EmptyState
          icon={<Lock className="h-5 w-5" aria-hidden="true" />}
          title={t('finance.restrictedTitle')}
          description={t('finance.restrictedDesc')}
        />
      </div>
    );
  }

  if (loading) {
    return <LoadingState label={t('finance.loadingData')} />;
  }

  const actorName =
    profile?.displayName ?? user.displayName ?? user.email ?? t('finance.defaultActorName');

  const formatInstallmentLabel = (inst: InvoiceInstallmentDoc, totalCount: number) => {
    if (isEn && /^قسط\s/.test(inst.title.trim())) {
      return t('finance.installmentTitlePattern', {
        number: inst.installmentNumber,
        total: totalCount,
      });
    }
    return formatDigits(inst.title);
  };

  const formatRecordDate = (gregorian?: string, jalali?: string, fallbackDate?: Date) => {
    if (isEn) {
      if (gregorian) return formatDate(gregorian);
      if (fallbackDate) return formatDate(fallbackDate);
    }
    return formatDigits(jalali ?? gregorian ?? '');
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction(true);
    try {
      const selectedMatter = matters.find((m) => m.matterId === invMatterId) ?? null;
      const result = await createInvoiceAndSchedule(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        roles,
        {
          title: invTitle,
          invoiceType: invType,
          currencyUnit,
          clientName: invClientName,
          clientId: invClientId || undefined,
          linkedClientPortalUid: invPortalUid || undefined,
          matter: selectedMatter,
          consultationId: invConsultationId || undefined,
          dueDateGregorian: toLatinDigits(invDueDateGregorian),
          discountAmount: parseIntegerField(invDiscountRaw),
          taxPercent: parseIntegerField(invTaxPercent),
          issueImmediately: invIssueImmediately,
          installmentCount: parseIntegerField(invInstallmentCount),
          notes: invNotes,
          lineItems: invLineItems.map((li) => ({
            title: li.title,
            quantity: Math.max(1, li.quantity),
            unitPrice: parseIntegerField(li.unitPriceRaw),
          })),
          sourceExpenseId: invSourceExpenseId || undefined,
        },
      );
      setSelectedInvoiceId(result.invoiceId);
      setCreateInvoiceOpen(false);
      resetInvoiceForm();
      setActiveTab('invoices');
      notify({
        tone: 'success',
        title: t('finance.toastInvoiceCreated', { number: result.invoiceNumber }),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('finance.errCreateInvoiceTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRecordManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    setBusyAction(true);
    try {
      const targetInst =
        selectedInvoiceInstallments.find((i) => i.installmentId === payInstallmentId) ?? null;
      await recordManualPayment(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        roles,
        selectedInvoice,
        targetInst,
        {
          amount: parseIntegerField(payAmountRaw),
          paymentMethod: payMethod,
          trackingRef: payTrackingRef,
          notes: payNotes,
        },
      );
      setPaymentModalOpen(false);
      setPayAmountRaw('');
      setPayTrackingRef('');
      setPayNotes('');
      setPayInstallmentId('');
      notify({
        tone: 'success',
        title: t('finance.toastManualPaySaved'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('finance.errManualPayTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSandboxTestPayment = async (outcome: 'SUCCEED' | 'FAIL') => {
    if (!selectedInvoice) return;
    setBusyAction(true);
    try {
      const targetInst =
        selectedInvoiceInstallments.find((i) => i.installmentId === sandboxInstallmentId) ?? null;
      const result = await executeSandboxGatewayPayment(
        user,
        activeFirm,
        firmMemberships,
        actorName,
        roles,
        selectedInvoice,
        targetInst,
        parseIntegerField(sandboxAmountRaw),
        outcome,
      );
      setSandboxModalOpen(false);
      if (result.status === 'VERIFIED_SANDBOX') {
        notify({
          tone: 'success',
          title: t('finance.toastSandboxSuccess'),
          description: t('finance.toastSandboxTracking', {
            ref: result.trackingRef ?? t('finance.trackingRecorded'),
          }),
        });
      } else {
        notify({
          tone: 'warning',
          title: t('finance.toastSandboxFailTitle'),
          description: localizeValidationMessage(
            result.detailFa,
            locale,
            t('finance.toastSandboxFailTitle'),
          ),
        });
      }
    } catch (err) {
      notify({
        tone: 'error',
        title: t('finance.errSandboxTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRecordRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    setBusyAction(true);
    try {
      await recordRefund(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        roles,
        selectedInvoice,
        {
          amount: parseIntegerField(refundAmountRaw),
          trackingRef: refundTrackingRef,
          reason: refundReason,
        },
      );
      setRefundModalOpen(false);
      setRefundAmountRaw('');
      setRefundTrackingRef('');
      setRefundReason('');
      notify({
        tone: 'success',
        title: t('finance.toastRefundRecorded'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('finance.errRefundTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction(true);
    try {
      const matchedMatter = matters.find((m) => m.matterId === expMatterId) ?? null;
      await createCaseExpense(activeFirm, firmMemberships, user.uid, actorName, roles, {
        title: expTitle,
        category: expCategory,
        amount: parseIntegerField(expAmountRaw),
        currencyUnit,
        matter: matchedMatter,
        expenseDateGregorian: toLatinDigits(expDateGregorian),
        isBillableToClient: expBillable,
        notes: expNotes,
      });
      setExpenseModalOpen(false);
      setExpTitle('');
      setExpAmountRaw('');
      setExpNotes('');
      setExpMatterId('');
      notify({
        tone: 'success',
        title: t('finance.toastExpenseRecorded'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('finance.errExpenseTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Single-Currency + Sandbox Banner */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('finance.pageTitle')}
              </h2>
              <StatusBadge
                tone="info"
                label={t('finance.lockedCurrencyBadge', { label: currencyLabel, unit: currencyUnit })}
              />
              <StatusBadge tone="warning" label={t('finance.sandboxActiveBadge')} />
            </div>
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1.5 leading-relaxed">
              {t('finance.headerDesc', { currencyLabel })}
            </p>
          </div>
          {canManageFinance ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                icon={<Receipt className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setExpenseModalOpen(true)}
              >
                {t('finance.btnRecordExpense')}
              </Button>
              <Button
                size="sm"
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  resetInvoiceForm();
                  setCreateInvoiceOpen(true);
                }}
              >
                {t('finance.btnCreateInvoice')}
              </Button>
            </div>
          ) : (
            <StatusBadge tone="neutral" label={t('finance.readOnlyBadge')} />
          )}
        </div>

        {/* Hairline Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
          <div className="p-3.5">
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">{t('finance.kpiInvoiced')}</p>
            <p className="mt-1 text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] tabular-nums">
              {formatMoney(summary.totalInvoiced, currencyUnit)}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">{t('finance.kpiCollected')}</p>
            <p className="mt-1 text-base font-semibold text-[#14533C] dark:text-[#6EE7B7] tabular-nums">
              {formatMoney(summary.totalCollected, currencyUnit)}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">{t('finance.kpiOutstanding')}</p>
            <p className="mt-1 text-base font-semibold text-[#8C6623] dark:text-[#D1AA63] tabular-nums">
              {formatMoney(summary.totalOutstanding, currencyUnit)}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">{t('finance.kpiExpenses')}</p>
            <p className="mt-1 text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] tabular-nums">
              {formatMoney(summary.totalExpenses, currencyUnit)}
            </p>
          </div>
        </div>
      </section>

      {/* Underline Navigation Tabs */}
      <div
        role="tablist"
        aria-label={t('finance.tablistAria')}
        className="flex items-center gap-6 overflow-x-auto border-b border-[#DFD9CB] dark:border-[#222E42]"
      >
        {(
          [
            ['invoices', t('finance.tabInvoices', { count: invoices.length })],
            ['expenses', t('finance.tabExpenses', { count: expenses.length })],
            ['payments', t('finance.tabPayments', { count: payments.length })],
            ['ledger', t('finance.tabLedger', { count: ledgerEntries.length })],
          ] as Array<[FinanceTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={`pb-3 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === id
                ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                : 'border-transparent text-[#526071] dark:text-[#9AA8BA] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Invoices & Installments */}
      {activeTab === 'invoices' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 min-w-0 flex flex-col gap-3 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input
                label={t('finance.searchLabel')}
                placeholder={t('finance.searchPlaceholder')}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
              <Select
                label={t('finance.statusFilterLabel')}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | InvoiceStatus)}
                options={[
                  { value: 'ALL', label: t('finance.allStatuses') },
                  ...INVOICE_STATUSES.map((st) => ({
                    value: st,
                    label: getInvoiceStatusLabel(st, locale),
                  })),
                ]}
              />
            </div>

            {filteredInvoices.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-5 w-5" aria-hidden="true" />}
                title={t('finance.emptyInvoicesTitle')}
                description={t('finance.emptyInvoicesDesc')}
              />
            ) : (
              <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] overflow-hidden max-h-[560px] overflow-y-auto">
                {filteredInvoices.map((inv) => {
                  const isSelected = selectedInvoice?.invoiceId === inv.invoiceId;
                  const remaining = Math.max(0, inv.totalAmount - inv.paidAmount);
                  return (
                    <button
                      key={inv.invoiceId}
                      type="button"
                      onClick={() => setSelectedInvoiceId(inv.invoiceId)}
                      className={`w-full text-start p-3.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#FAF3E4] dark:bg-[#1A2333]'
                          : 'hover:bg-[#F7F4EC] dark:hover:bg-[#162032]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-[#8C6623] dark:text-[#D1AA63]">
                            {inv.invoiceNumber}
                          </span>
                          <TestDataBadge id={inv.invoiceId} />
                        </div>
                        <StatusBadge
                          tone={invoiceStatusTone(inv.status)}
                          label={getInvoiceStatusLabel(inv.status, locale)}
                        />
                      </div>
                      <p className="mt-1.5 text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                        {inv.title}
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-[#526071] dark:text-[#9AA8BA]">
                        <span className="truncate">{inv.clientName}</span>
                        <span className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] tabular-nums shrink-0">
                          {formatMoney(inv.totalAmount, inv.currencyUnit)}
                        </span>
                      </div>
                      {remaining > 0 && inv.status !== 'VOID' && inv.status !== 'DRAFT' && (
                        <p className="mt-1 text-[11px] text-[#8C6623] dark:text-[#D1AA63] tabular-nums">
                          {t('finance.remainingDueSummary', {
                            amount: formatMoney(remaining, inv.currencyUnit),
                            dueDate: formatRecordDate(inv.dueDateGregorian, inv.dueDateJalali),
                          })}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 min-w-0 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5">
            {!selectedInvoice ? (
              <EmptyState
                icon={<Wallet className="h-5 w-5" aria-hidden="true" />}
                title={t('finance.noSelectionTitle')}
                description={t('finance.noSelectionDesc')}
              />
            ) : (
              <div className="flex flex-col gap-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-sm bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42] text-[#0F172A] dark:text-[#F4EFE6]">
                        {selectedInvoice.invoiceNumber}
                      </span>
                      <TestDataBadge id={selectedInvoice.invoiceId} />
                      <StatusBadge
                        tone={invoiceStatusTone(selectedInvoice.status)}
                        label={getInvoiceStatusLabel(selectedInvoice.status, locale)}
                      />
                      <StatusBadge
                        tone={selectedInvoice.clientVisible ? 'success' : 'neutral'}
                        label={
                          selectedInvoice.clientVisible
                            ? t('finance.visibleInPortalBadge')
                            : t('finance.hiddenFromPortalBadge')
                        }
                      />
                    </div>
                    <h3 className="mt-2 text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {selectedInvoice.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#526071] dark:text-[#9AA8BA]">
                      {t('finance.invoiceMetaLine', {
                        client: selectedInvoice.clientName,
                        type: getInvoiceTypeLabel(selectedInvoice.invoiceType, locale),
                        issued: formatRecordDate(
                          undefined,
                          selectedInvoice.issuedDateJalali,
                          selectedInvoice.createdAt?.toDate(),
                        ),
                        due: formatRecordDate(
                          selectedInvoice.dueDateGregorian,
                          selectedInvoice.dueDateJalali,
                        ),
                      })}
                    </p>
                    {selectedInvoice.matterInternalRef && (
                      <p className="mt-1 text-xs text-[#334155] dark:text-[#CBD5E1]">
                        {t('finance.linkedMatterLine', {
                          ref: selectedInvoice.matterInternalRef,
                          title: selectedInvoice.matterTitle ?? '',
                        })}
                      </p>
                    )}
                  </div>

                  {canManageFinance && (
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedInvoice.status === 'DRAFT' && (
                        <Button
                          size="sm"
                          loading={busyAction}
                          icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                          onClick={async () => {
                            setBusyAction(true);
                            try {
                              await issueDraftInvoice(
                                activeFirm,
                                firmMemberships,
                                user.uid,
                                actorName,
                                roles,
                                selectedInvoice,
                                selectedInvoiceInstallments,
                              );
                              notify({ tone: 'success', title: t('finance.toastIssued') });
                            } catch (err) {
                              notify({
                                tone: 'error',
                                title: t('finance.errIssueTitle'),
                                description: localizeErrorMessage(err, locale, 'common.actionFailed'),
                              });
                            } finally {
                              setBusyAction(false);
                            }
                          }}
                        >
                          {t('finance.btnIssueFinal')}
                        </Button>
                      )}

                      {selectedInvoice.status !== 'DRAFT' && selectedInvoice.status !== 'VOID' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyAction}
                          icon={
                            selectedInvoice.clientVisible ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )
                          }
                          onClick={async () => {
                            setBusyAction(true);
                            try {
                              await toggleInvoicePortalVisibility(
                                activeFirm,
                                firmMemberships,
                                user.uid,
                                roles,
                                selectedInvoice,
                                selectedInvoiceInstallments,
                                !selectedInvoice.clientVisible,
                              );
                              notify({
                                tone: 'success',
                                title: !selectedInvoice.clientVisible
                                  ? t('finance.toastPublishedPortal')
                                  : t('finance.toastHiddenPortal'),
                              });
                            } catch (err) {
                              notify({
                                tone: 'error',
                                title: t('finance.errVisibilityTitle'),
                                description: localizeErrorMessage(err, locale, 'common.actionFailed'),
                              });
                            } finally {
                              setBusyAction(false);
                            }
                          }}
                        >
                          {selectedInvoice.clientVisible
                            ? t('finance.btnHidePortal')
                            : t('finance.btnPublishPortal')}
                        </Button>
                      )}

                      {['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(selectedInvoice.status) && (
                        <>
                          <Button
                            size="sm"
                            icon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
                            onClick={() => {
                              const rem = Math.max(
                                1,
                                selectedInvoice.totalAmount - selectedInvoice.paidAmount,
                              );
                              setPayAmountRaw(String(rem));
                              setPayInstallmentId('');
                              setPaymentModalOpen(true);
                            }}
                          >
                            {t('finance.btnManualPayment')}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<FlaskConical className="h-4 w-4" aria-hidden="true" />}
                            onClick={() => {
                              const rem = Math.max(
                                1,
                                selectedInvoice.totalAmount - selectedInvoice.paidAmount,
                              );
                              setSandboxAmountRaw(String(rem));
                              setSandboxInstallmentId('');
                              setSandboxModalOpen(true);
                            }}
                          >
                            {t('finance.btnSandboxTest')}
                          </Button>
                        </>
                      )}

                      {selectedInvoice.paidAmount - selectedInvoice.refundedAmount > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          icon={<RefreshCcw className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => {
                            setRefundAmountRaw(
                              String(selectedInvoice.paidAmount - selectedInvoice.refundedAmount),
                            );
                            setRefundModalOpen(true);
                          }}
                        >
                          {t('finance.btnRecordRefund')}
                        </Button>
                      )}

                      {selectedInvoice.paidAmount === 0 &&
                        (selectedInvoice.status === 'DRAFT' || selectedInvoice.status === 'ISSUED') && (
                          <Button
                            size="sm"
                            variant="danger"
                            loading={busyAction}
                            icon={<Ban className="h-4 w-4" aria-hidden="true" />}
                            onClick={async () => {
                              setBusyAction(true);
                              try {
                                await voidInvoice(
                                  activeFirm,
                                  firmMemberships,
                                  user.uid,
                                  actorName,
                                  roles,
                                  selectedInvoice,
                                  selectedInvoiceInstallments,
                                );
                                notify({ tone: 'success', title: t('finance.toastVoided') });
                              } catch (err) {
                                notify({
                                  tone: 'error',
                                  title: t('finance.errVoidTitle'),
                                  description: localizeErrorMessage(err, locale, 'common.actionFailed'),
                                });
                              } finally {
                                setBusyAction(false);
                              }
                            }}
                          >
                            {t('finance.btnVoidInvoice')}
                          </Button>
                        )}

                      {(selectedInvoice.paidAmount === 0 || isAdminRole) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-[#991B1B] dark:text-[#FCA5A5]"
                          icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                          onClick={() =>
                            requestDelete({
                              resourceType: 'INVOICE',
                              collectionPath: 'invoices',
                              docId: selectedInvoice.invoiceId,
                              title: `${selectedInvoice.invoiceNumber} — ${selectedInvoice.title}`,
                              subtitle: selectedInvoice.clientName,
                              record: selectedInvoice as unknown as Record<string, unknown>,
                              dependencyContext: { payments },
                            })
                          }
                        >
                          {t('common.delete')}
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {/* Hairline Amounts Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-xs">
                  <div className="p-3">
                    <p className="text-[#526071] dark:text-[#9AA8BA]">{t('finance.amountTotal')}</p>
                    <p className="mt-1 font-semibold text-sm text-[#0F172A] dark:text-[#F4EFE6] tabular-nums">
                      {formatMoney(selectedInvoice.totalAmount, selectedInvoice.currencyUnit)}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[#526071] dark:text-[#9AA8BA]">{t('finance.amountPaid')}</p>
                    <p className="mt-1 font-semibold text-sm text-[#14533C] dark:text-[#6EE7B7] tabular-nums">
                      {formatMoney(selectedInvoice.paidAmount, selectedInvoice.currencyUnit)}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[#526071] dark:text-[#9AA8BA]">{t('finance.amountRemaining')}</p>
                    <p className="mt-1 font-semibold text-sm text-[#8C6623] dark:text-[#D1AA63] tabular-nums">
                      {formatMoney(
                        Math.max(0, selectedInvoice.totalAmount - selectedInvoice.paidAmount),
                        selectedInvoice.currencyUnit,
                      )}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[#526071] dark:text-[#9AA8BA]">{t('finance.amountRefunded')}</p>
                    <p className="mt-1 font-semibold text-sm text-[#991B1B] dark:text-[#FCA5A5] tabular-nums">
                      {formatMoney(selectedInvoice.refundedAmount, selectedInvoice.currencyUnit)}
                    </p>
                  </div>
                </div>

                {/* Line Items */}
                <div>
                  <h4 className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-2">
                    {t('finance.lineItemsHeading')}
                  </h4>
                  <div className="overflow-x-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F7F4EC] dark:bg-[#0D1420] text-[#526071] dark:text-[#9AA8BA]">
                        <tr>
                          <th className="px-3 py-2 text-start font-medium">{t('finance.colItemDesc')}</th>
                          <th className="px-3 py-2 text-center font-medium">{t('finance.colItemQty')}</th>
                          <th className="px-3 py-2 text-end font-medium">{t('finance.colItemUnitPrice')}</th>
                          <th className="px-3 py-2 text-end font-medium">{t('finance.colItemTotal')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                        {selectedInvoice.lineItems.map((item, idx) => (
                          <tr key={`${item.title}_${idx}`}>
                            <td className="px-3 py-2 text-[#0F172A] dark:text-[#F4EFE6]">
                              {item.title}
                            </td>
                            <td className="px-3 py-2 text-center tabular-nums">
                              {formatDigits(item.quantity)}
                            </td>
                            <td className="px-3 py-2 text-end tabular-nums">
                              {formatMoney(item.unitPrice, selectedInvoice.currencyUnit)}
                            </td>
                            <td className="px-3 py-2 text-end font-medium tabular-nums">
                              {formatMoney(item.lineTotal, selectedInvoice.currencyUnit)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-2 flex flex-wrap justify-end gap-4 text-xs text-[#526071] dark:text-[#9AA8BA] tabular-nums">
                    <span>
                      {t('finance.summarySubtotal', {
                        amount: formatMoney(selectedInvoice.subtotalAmount, selectedInvoice.currencyUnit),
                      })}
                    </span>
                    {selectedInvoice.discountAmount > 0 && (
                      <span>
                        {t('finance.summaryDiscount', {
                          amount: formatMoney(selectedInvoice.discountAmount, selectedInvoice.currencyUnit),
                        })}
                      </span>
                    )}
                    {selectedInvoice.taxAmount > 0 && (
                      <span>
                        {t('finance.summaryTax', {
                          amount: formatMoney(selectedInvoice.taxAmount, selectedInvoice.currencyUnit),
                        })}
                      </span>
                    )}
                  </div>
                </div>

                {/* Installment Schedule */}
                {selectedInvoiceInstallments.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-2">
                      {t('finance.installmentsHeading', { count: selectedInvoiceInstallments.length })}
                    </h4>
                    <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                      {selectedInvoiceInstallments.map((inst) => (
                        <div
                          key={inst.installmentId}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                              {formatInstallmentLabel(inst, selectedInvoiceInstallments.length)}
                            </span>
                            <span className="text-[#526071] dark:text-[#9AA8BA]">
                              {t('finance.dueLabel', {
                                date: formatRecordDate(inst.dueDateGregorian, inst.dueDateJalali),
                              })}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-semibold tabular-nums">
                              {formatMoney(inst.amount, inst.currencyUnit)}
                            </span>
                            <StatusBadge
                              tone={
                                inst.status === 'PAID'
                                  ? 'success'
                                  : inst.status === 'OVERDUE'
                                    ? 'danger'
                                    : 'neutral'
                              }
                              label={getInstallmentStatusLabel(inst.status, locale)}
                            />
                            {canManageFinance &&
                              (inst.status === 'PENDING' || inst.status === 'OVERDUE') && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setPayInstallmentId(inst.installmentId);
                                    setPayAmountRaw(String(Math.max(1, inst.amount - inst.paidAmount)));
                                    setPaymentModalOpen(true);
                                  }}
                                >
                                  {t('finance.btnCollectInstallment')}
                                </Button>
                              )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Linked Payments */}
                {selectedInvoicePayments.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-2">
                      {t('finance.linkedPaymentsHeading')}
                    </h4>
                    <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
                      {selectedInvoicePayments.map((pay) => (
                        <div
                          key={pay.paymentId}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge
                              tone={pay.entryKind === 'REFUND' ? 'warning' : 'success'}
                              label={getPaymentEntryKindLabel(pay.entryKind, locale)}
                            />
                            <StatusBadge
                              tone={pay.gatewayMode === 'SANDBOX' ? 'info' : 'neutral'}
                              label={
                                pay.gatewayMode === 'SANDBOX'
                                  ? t('finance.gatewaySandboxBadge')
                                  : t('finance.gatewayManualBadge')
                              }
                            />
                            <span className="font-mono text-[#334155] dark:text-[#CBD5E1]">
                              {pay.trackingRef}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-[#526071] dark:text-[#9AA8BA]">
                              {formatRecordDate(
                                undefined,
                                pay.paidDateJalali,
                                pay.createdAt?.toDate(),
                              )}
                            </span>
                            <span className="font-semibold tabular-nums">
                              {formatMoney(pay.amount, pay.currencyUnit)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Case Expenses */}
      {activeTab === 'expenses' && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('finance.expensesHeading')}
              </h3>
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
                {t('finance.expensesSubheading')}
              </p>
            </div>
            {canManageFinance && (
              <Button
                size="sm"
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setExpenseModalOpen(true)}
              >
                {t('finance.btnAddExpense')}
              </Button>
            )}
          </div>

          {expenses.length === 0 ? (
            <EmptyState
              icon={<Receipt className="h-5 w-5" aria-hidden="true" />}
              title={t('finance.emptyExpensesTitle')}
              description={t('finance.emptyExpensesDesc')}
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F4EC] dark:bg-[#0D1420] text-[#526071] dark:text-[#9AA8BA]">
                  <tr>
                    <th className="px-3 py-2.5 text-start font-medium">{t('finance.colExpTitle')}</th>
                    <th className="px-3 py-2.5 text-start font-medium">
                      {t('finance.colExpCategoryMatter')}
                    </th>
                    <th className="px-3 py-2.5 text-start font-medium">{t('finance.colExpDate')}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{t('finance.colExpAmount')}</th>
                    <th className="px-3 py-2.5 text-start font-medium">{t('finance.colExpStatus')}</th>
                    {canManageFinance && (
                      <th className="px-3 py-2.5 text-end font-medium">{t('finance.colExpAction')}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                  {expenses.map((exp) => (
                    <tr key={exp.expenseId}>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{exp.title}</p>
                          <TestDataBadge id={exp.expenseId} />
                        </div>
                        <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                          {exp.isBillableToClient
                            ? t('finance.expBillableLabel')
                            : t('finance.expInternalLabel')}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-[#334155] dark:text-[#CBD5E1]">
                        <p>{getExpenseCategoryLabel(exp.category, locale)}</p>
                        {exp.matterInternalRef && (
                          <p className="text-[11px] font-mono">{exp.matterInternalRef}</p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {formatRecordDate(exp.expenseDateGregorian, exp.expenseDateJalali)}
                      </td>
                      <td className="px-3 py-2.5 text-end font-semibold tabular-nums">
                        {formatMoney(exp.amount, exp.currencyUnit)}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge
                          tone={
                            exp.status === 'BILLED' || exp.status === 'REIMBURSED'
                              ? 'success'
                              : exp.status === 'VOID'
                                ? 'neutral'
                                : 'info'
                          }
                          label={getExpenseStatusLabel(exp.status, locale)}
                        />
                      </td>
                      {canManageFinance && (
                        <td className="px-3 py-2.5 text-end">
                          <div className="flex items-center justify-end gap-1.5">
                            {exp.status === 'RECORDED' && exp.isBillableToClient && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openInvoiceFromExpense(exp)}
                              >
                                {t('finance.btnConvertToInvoice')}
                              </Button>
                            )}
                            {exp.status === 'RECORDED' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyAction}
                                onClick={async () => {
                                  setBusyAction(true);
                                  try {
                                    await updateExpenseStatus(
                                      activeFirm,
                                      firmMemberships,
                                      user.uid,
                                      roles,
                                      exp,
                                      'VOID',
                                    );
                                    notify({ tone: 'info', title: t('finance.toastExpenseVoided') });
                                  } catch (err) {
                                    notify({
                                      tone: 'error',
                                      title: t('finance.errExpenseVoidTitle'),
                                      description: localizeErrorMessage(
                                        err,
                                        locale,
                                        'common.actionFailed',
                                      ),
                                    });
                                  } finally {
                                    setBusyAction(false);
                                  }
                                }}
                              >
                                {t('finance.btnVoidExpense')}
                              </Button>
                            )}
                            {((exp.status !== 'BILLED' && exp.status !== 'REIMBURSED') || isAdminRole) && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-[#991B1B] dark:text-[#FCA5A5]"
                                icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                                onClick={() =>
                                  requestDelete({
                                    resourceType: 'EXPENSE',
                                    collectionPath: 'expenses',
                                    docId: exp.expenseId,
                                    title: exp.title,
                                    subtitle: getExpenseCategoryLabel(exp.category, locale),
                                    record: exp as unknown as Record<string, unknown>,
                                  })
                                }
                              >
                                {t('common.delete')}
                              </Button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Payments & Refunds */}
      {activeTab === 'payments' && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
          <div>
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('finance.paymentsHeading')}
            </h3>
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
              {t('finance.paymentsSubheading')}
            </p>
          </div>
          {payments.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="h-5 w-5" aria-hidden="true" />}
              title={t('finance.emptyPaymentsTitle')}
              description={t('finance.emptyPaymentsDesc')}
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F4EC] dark:bg-[#0D1420] text-[#526071] dark:text-[#9AA8BA]">
                  <tr>
                    <th className="px-3 py-2.5 text-start font-medium">
                      {t('finance.colPayInvoiceClient')}
                    </th>
                    <th className="px-3 py-2.5 text-start font-medium">
                      {t('finance.colPayKindMethod')}
                    </th>
                    <th className="px-3 py-2.5 text-start font-medium">
                      {t('finance.colPayGatewayMode')}
                    </th>
                    <th className="px-3 py-2.5 text-start font-medium">
                      {t('finance.colPayTrackingRef')}
                    </th>
                    <th className="px-3 py-2.5 text-start font-medium">{t('finance.colPayDate')}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{t('finance.colPayAmount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                  {payments.map((pay) => (
                    <tr key={pay.paymentId}>
                      <td className="px-3 py-2.5">
                        <p className="font-mono font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                          {pay.invoiceNumber}
                        </p>
                        <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                          {pay.clientName}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            tone={pay.entryKind === 'REFUND' ? 'warning' : 'success'}
                            label={getPaymentEntryKindLabel(pay.entryKind, locale)}
                          />
                          <span className="text-[#334155] dark:text-[#CBD5E1]">
                            {getPaymentMethodLabel(pay.paymentMethod, locale)}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge
                          tone={pay.gatewayMode === 'SANDBOX' ? 'info' : 'neutral'}
                          label={
                            pay.gatewayMode === 'SANDBOX'
                              ? t('finance.gatewayModeSandbox')
                              : t('finance.gatewayModeManual')
                          }
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono">{pay.trackingRef}</td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {formatRecordDate(undefined, pay.paidDateJalali, pay.createdAt?.toDate())}
                      </td>
                      <td className="px-3 py-2.5 text-end font-semibold tabular-nums">
                        {formatMoney(pay.amount, pay.currencyUnit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 4: Immutable Ledger */}
      {activeTab === 'ledger' && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('finance.ledgerHeading')}
              </h3>
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
                {t('finance.ledgerSubheading')}
              </p>
            </div>
            <StatusBadge tone="neutral" label={t('finance.ledgerImmutableBadge')} />
          </div>

          {ledgerEntries.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
              title={t('finance.emptyLedgerTitle')}
              description={t('finance.emptyLedgerDesc')}
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F4EC] dark:bg-[#0D1420] text-[#526071] dark:text-[#9AA8BA]">
                  <tr>
                    <th className="px-3 py-2.5 text-start font-medium">{t('finance.colLedType')}</th>
                    <th className="px-3 py-2.5 text-start font-medium">
                      {t('finance.colLedDirection')}
                    </th>
                    <th className="px-3 py-2.5 text-start font-medium">{t('finance.colLedSummary')}</th>
                    <th className="px-3 py-2.5 text-start font-medium">{t('finance.colLedActor')}</th>
                    <th className="px-3 py-2.5 text-start font-medium">{t('finance.colLedDate')}</th>
                    <th className="px-3 py-2.5 text-end font-medium">{t('finance.colLedAmount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                  {ledgerEntries.map((entry) => (
                    <tr key={entry.entryId}>
                      <td className="px-3 py-2.5 font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                        {getLedgerEntryTypeLabel(entry.entryType, locale)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1 font-medium">
                          {entry.direction === 'CREDIT' ? (
                            <ArrowDownLeft
                              className="h-3.5 w-3.5 text-[#14533C] dark:text-[#6EE7B7]"
                              aria-hidden="true"
                            />
                          ) : (
                            <ArrowUpRight
                              className="h-3.5 w-3.5 text-[#8C6623] dark:text-[#D1AA63]"
                              aria-hidden="true"
                            />
                          )}
                          {entry.direction === 'CREDIT'
                            ? t('finance.dirCredit')
                            : t('finance.dirDebit')}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[#334155] dark:text-[#CBD5E1]">
                        {formatLedgerSummary(entry.summary, locale)}
                      </td>
                      <td className="px-3 py-2.5">{entry.actorName}</td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {formatRecordDate(
                          undefined,
                          entry.occurredDateJalali,
                          entry.createdAt?.toDate(),
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-end font-bold tabular-nums">
                        {formatMoney(entry.amount, entry.currencyUnit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modal: Create Invoice */}
      <Dialog
        open={createInvoiceOpen}
        onClose={() => setCreateInvoiceOpen(false)}
        size="xl"
        title={t('finance.dialogCreateInvoiceTitle')}
        description={t('finance.dialogCreateInvoiceDesc', { currencyLabel })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateInvoiceOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-invoice-form" loading={busyAction}>
              {t('finance.btnSubmitInvoice')}
            </Button>
          </>
        }
      >
        <form id="create-invoice-form" onSubmit={handleCreateInvoice} className="flex flex-col gap-4">
          {consultations.some((c) => c.feeAmount > 0 && c.paymentStatus === 'UNPAID') && (
            <Select
              label={t('finance.unpaidConsultLabel')}
              value={invConsultationId}
              onChange={(e) => {
                const cid = e.target.value;
                setInvConsultationId(cid);
                const found = consultations.find((c) => c.consultationId === cid);
                if (found) {
                  setInvType('CONSULTATION_FEE');
                  setInvTitle(t('finance.consultFeeTitle', { name: found.clientName }));
                  setInvClientName(found.clientName);
                  setInvClientId(found.clientId ?? '');
                  setInvLineItems([
                    {
                      title: t('finance.consultLineItemTitle'),
                      quantity: 1,
                      unitPriceRaw: String(found.feeAmount),
                    },
                  ]);
                }
              }}
              options={[
                { value: '', label: t('finance.unpaidConsultNone') },
                ...consultations
                  .filter((c) => c.feeAmount > 0 && c.paymentStatus === 'UNPAID')
                  .map((c) => ({
                    value: c.consultationId,
                    label: `${c.clientName} — ${formatMoney(c.feeAmount, c.currencyUnit)}`,
                  })),
              ]}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={t('finance.invTitleLabel')}
              placeholder={t('finance.invTitlePlaceholder')}
              required
              value={invTitle}
              onChange={(e) => setInvTitle(e.target.value)}
            />
            <Select
              label={t('finance.invTypeLabel')}
              value={invType}
              onChange={(e) => setInvType(e.target.value as InvoiceType)}
              options={INVOICE_TYPES.map((tp) => ({
                value: tp,
                label: getInvoiceTypeLabel(tp, locale),
              }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label={t('finance.invMatterLabel')}
              value={invMatterId}
              onChange={(e) => {
                const mid = e.target.value;
                setInvMatterId(mid);
                const m = matters.find((x) => x.matterId === mid);
                if (m) {
                  if (!invClientName.trim()) setInvClientName(m.primaryClientName);
                  if (m.primaryClientId) setInvClientId(m.primaryClientId);
                  if (m.linkedClientPortalUid) setInvPortalUid(m.linkedClientPortalUid);
                }
              }}
              options={[
                { value: '', label: t('finance.invMatterNone') },
                ...matters.map((m) => ({
                  value: m.matterId,
                  label: `${m.internalRef} — ${m.title}`,
                })),
              ]}
            />
            <Select
              label={t('finance.invClientSelectLabel')}
              value={invClientId}
              onChange={(e) => {
                const cid = e.target.value;
                setInvClientId(cid);
                const c = clients.find((x) => x.clientId === cid);
                if (c) {
                  setInvClientName(c.fullName);
                }
              }}
              options={[
                { value: '', label: t('finance.invClientSelectNone') },
                ...clients.map((c) => ({
                  value: c.clientId,
                  label: c.fullName,
                })),
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={t('finance.invClientNameLabel')}
              required
              value={invClientName}
              onChange={(e) => setInvClientName(e.target.value)}
            />
            <Select
              label={t('finance.invPortalUidLabel')}
              value={invPortalUid}
              onChange={(e) => setInvPortalUid(e.target.value)}
              options={[
                { value: '', label: t('finance.invPortalUidNone') },
                ...clientPortalMembers.map((m) => ({
                  value: m.uid,
                  label: `${m.memberDisplayName} (${m.memberEmail})`,
                })),
              ]}
            />
          </div>

          {/* Dynamic Line Items */}
          <div className="flex flex-col gap-2 rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('finance.lineItemsSectionLabel', { currencyLabel })}
              </span>
              {invLineItems.length < 20 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setInvLineItems((prev) => [
                      ...prev,
                      { title: '', quantity: 1, unitPriceRaw: '' },
                    ])
                  }
                >
                  {t('finance.btnAddLineItem')}
                </Button>
              )}
            </div>
            {invLineItems.map((li, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-6 min-w-0">
                  <Input
                    label={
                      idx === 0
                        ? t('finance.lineItemLabelFirst')
                        : t('finance.lineItemLabelIndexed', { index: idx + 1 })
                    }
                    required
                    value={li.title}
                    onChange={(e) =>
                      setInvLineItems((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row)),
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-2 min-w-0">
                  <Input
                    label={t('finance.lineItemQtyLabel')}
                    dir="ltr"
                    className="text-end font-mono tabular-nums"
                    required
                    value={String(li.quantity)}
                    onChange={(e) =>
                      setInvLineItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, quantity: Math.max(1, parseIntegerField(e.target.value)) }
                            : row,
                        ),
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-3 min-w-0">
                  <Input
                    label={t('finance.lineItemUnitPriceLabel', { currencyLabel })}
                    dir="ltr"
                    className="text-end font-mono tabular-nums"
                    required
                    value={li.unitPriceRaw}
                    onChange={(e) =>
                      setInvLineItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, unitPriceRaw: e.target.value } : row,
                        ),
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-1 min-w-0 flex justify-end">
                  {invLineItems.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t('finance.lineItemRemoveAria')}
                      onClick={() =>
                        setInvLineItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="h-4 w-4 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input
              label={t('finance.invDiscountLabel', { currencyLabel })}
              dir="ltr"
              className="text-end font-mono tabular-nums"
              value={invDiscountRaw}
              onChange={(e) => setInvDiscountRaw(e.target.value)}
            />
            <Input
              label={t('finance.invTaxPercentLabel')}
              dir="ltr"
              className="text-end font-mono tabular-nums"
              value={invTaxPercent}
              onChange={(e) => setInvTaxPercent(e.target.value)}
            />
            <Input
              label={t('finance.invInstallmentCountLabel')}
              dir="ltr"
              className="text-end font-mono tabular-nums"
              value={invInstallmentCount}
              onChange={(e) => setInvInstallmentCount(e.target.value)}
            />
            <Input
              label={t('finance.invDueDateLabel')}
              dir="ltr"
              className="text-end font-mono tabular-nums"
              required
              value={invDueDateGregorian}
              onChange={(e) => setInvDueDateGregorian(e.target.value)}
            />
          </div>

          {invoiceLiveTotals && (
            <div className="rounded-md bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42] p-3 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span>
                {t('finance.liveSubtotal', {
                  amount: formatMoney(invoiceLiveTotals.subtotalAmount, currencyUnit),
                })}
              </span>
              <span>
                {t('finance.liveTax', {
                  amount: formatMoney(invoiceLiveTotals.taxAmount, currencyUnit),
                })}
              </span>
              <span className="font-semibold text-sm text-[#8C6623] dark:text-[#D1AA63]">
                {t('finance.liveTotal', {
                  amount: formatMoney(invoiceLiveTotals.totalAmount, currencyUnit),
                })}
              </span>
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={invIssueImmediately}
              onChange={(e) => setInvIssueImmediately(e.target.checked)}
              className="rounded border-[#DFD9CB] dark:border-[#222E42] accent-[#8C6623] dark:accent-[#D1AA63]"
            />
            <span>{t('finance.invIssueImmediatelyLabel')}</span>
          </label>

          <Textarea
            label={t('finance.notesOptionalLabel')}
            value={invNotes}
            onChange={(e) => setInvNotes(e.target.value)}
          />
        </form>
      </Dialog>

      {/* Modal: Record Manual Payment */}
      <Dialog
        open={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title={t('finance.dialogManualPayTitle')}
        description={
          selectedInvoice
            ? t('finance.dialogManualPayDesc', {
                number: selectedInvoice.invoiceNumber,
                amount: formatMoney(
                  Math.max(0, selectedInvoice.totalAmount - selectedInvoice.paidAmount),
                  currencyUnit,
                ),
              })
            : ''
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaymentModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="manual-payment-form" loading={busyAction}>
              {t('finance.btnSubmitLedger')}
            </Button>
          </>
        }
      >
        <form id="manual-payment-form" onSubmit={handleRecordManualPayment} className="flex flex-col gap-4">
          <Select
            label={t('finance.payMethodLabel')}
            value={payMethod}
            onChange={(e) =>
              setPayMethod(e.target.value as Exclude<PaymentMethod, 'SANDBOX_GATEWAY'>)
            }
            options={[
              { value: 'BANK_TRANSFER', label: getPaymentMethodLabel('BANK_TRANSFER', locale) },
              { value: 'CARD_POS', label: getPaymentMethodLabel('CARD_POS', locale) },
              { value: 'CASH', label: getPaymentMethodLabel('CASH', locale) },
            ]}
          />
          {selectedInvoiceInstallments.some((i) => i.status !== 'PAID' && i.status !== 'WAIVED') && (
            <Select
              label={t('finance.payInstallmentLabel')}
              value={payInstallmentId}
              onChange={(e) => {
                setPayInstallmentId(e.target.value);
                const inst = selectedInvoiceInstallments.find(
                  (i) => i.installmentId === e.target.value,
                );
                if (inst) {
                  setPayAmountRaw(String(Math.max(1, inst.amount - inst.paidAmount)));
                }
              }}
              options={[
                { value: '', label: t('finance.payInstallmentNone') },
                ...selectedInvoiceInstallments
                  .filter((i) => i.status !== 'PAID' && i.status !== 'WAIVED')
                  .map((i) => ({
                    value: i.installmentId,
                    label: `${formatInstallmentLabel(i, selectedInvoiceInstallments.length)} (${formatMoney(i.amount - i.paidAmount, currencyUnit)})`,
                  })),
              ]}
            />
          )}
          <Input
            label={t('finance.payAmountLabel', { currencyLabel })}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            required
            value={payAmountRaw}
            onChange={(e) => setPayAmountRaw(e.target.value)}
          />
          <Input
            label={t('finance.payTrackingLabel')}
            dir="ltr"
            className="text-end font-mono"
            required
            value={payTrackingRef}
            onChange={(e) => setPayTrackingRef(e.target.value)}
          />
          <Textarea
            label={t('finance.payNotesLabel')}
            value={payNotes}
            onChange={(e) => setPayNotes(e.target.value)}
          />
        </form>
      </Dialog>

      {/* Modal: Sandbox Gateway Test */}
      <Dialog
        open={sandboxModalOpen}
        onClose={() => setSandboxModalOpen(false)}
        title={t('finance.dialogSandboxTitle')}
        description={t('finance.dialogSandboxDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setSandboxModalOpen(false)}>
              {t('common.close')}
            </Button>
            <Button
              variant="danger"
              loading={busyAction}
              onClick={() => void handleSandboxTestPayment('FAIL')}
            >
              {t('finance.btnSimFail')}
            </Button>
            <Button
              loading={busyAction}
              onClick={() => void handleSandboxTestPayment('SUCCEED')}
            >
              {t('finance.btnSimSucceed')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Input
            label={t('finance.sandboxAmountLabel', { currencyLabel })}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            value={sandboxAmountRaw}
            onChange={(e) => setSandboxAmountRaw(e.target.value)}
          />
        </div>
      </Dialog>

      {/* Modal: Record Refund */}
      <Dialog
        open={refundModalOpen}
        onClose={() => setRefundModalOpen(false)}
        title={t('finance.dialogRefundTitle')}
        description={t('finance.dialogRefundDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRefundModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="refund-form" variant="danger" loading={busyAction}>
              {t('finance.btnSubmitRefund')}
            </Button>
          </>
        }
      >
        <form id="refund-form" onSubmit={handleRecordRefund} className="flex flex-col gap-4">
          <Input
            label={t('finance.refundAmountLabel', { currencyLabel })}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            required
            value={refundAmountRaw}
            onChange={(e) => setRefundAmountRaw(e.target.value)}
          />
          <Input
            label={t('finance.refundTrackingLabel')}
            dir="ltr"
            className="text-end font-mono"
            required
            value={refundTrackingRef}
            onChange={(e) => setRefundTrackingRef(e.target.value)}
          />
          <Textarea
            label={t('finance.refundReasonLabel')}
            required
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
          />
        </form>
      </Dialog>

      {/* Modal: Create Case Expense */}
      <Dialog
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        size="lg"
        title={t('finance.dialogExpenseTitle')}
        description={t('finance.dialogExpenseDesc', { currencyLabel, currencyUnit })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setExpenseModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-expense-form" loading={busyAction}>
              {t('finance.btnSubmitExpense')}
            </Button>
          </>
        }
      >
        <form id="create-expense-form" onSubmit={handleCreateExpense} className="flex flex-col gap-4">
          <Input
            label={t('finance.expTitleLabel')}
            placeholder={t('finance.expTitlePlaceholder')}
            required
            value={expTitle}
            onChange={(e) => setExpTitle(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label={t('finance.expCategoryLabel')}
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
              options={EXPENSE_CATEGORIES.map((c) => ({
                value: c,
                label: getExpenseCategoryLabel(c, locale),
              }))}
            />
            <Select
              label={t('finance.expMatterLabel')}
              value={expMatterId}
              onChange={(e) => setExpMatterId(e.target.value)}
              options={[
                { value: '', label: t('finance.expMatterNone') },
                ...matters.map((m) => ({
                  value: m.matterId,
                  label: `${m.internalRef} — ${m.title}`,
                })),
              ]}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={t('finance.expAmountLabel', { currencyLabel })}
              dir="ltr"
              className="text-end font-mono tabular-nums"
              required
              value={expAmountRaw}
              onChange={(e) => setExpAmountRaw(e.target.value)}
            />
            <Input
              label={t('finance.expDateLabel')}
              dir="ltr"
              className="text-end font-mono tabular-nums"
              required
              value={expDateGregorian}
              onChange={(e) => setExpDateGregorian(e.target.value)}
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
            <input
              type="checkbox"
              checked={expBillable}
              onChange={(e) => setExpBillable(e.target.checked)}
              className="rounded border-[#DFD9CB] dark:border-[#222E42] accent-[#8C6623] dark:accent-[#D1AA63]"
            />
            <span>{t('finance.expBillableCheckbox')}</span>
          </label>
          <Textarea
            label={t('finance.notesOptionalLabel')}
            value={expNotes}
            onChange={(e) => setExpNotes(e.target.value)}
          />
        </form>
      </Dialog>

      {DeleteConfirmModal}
    </div>
  );
}
