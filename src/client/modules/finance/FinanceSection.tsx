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
  EXPENSE_CATEGORY_LABELS_FA,
  EXPENSE_STATUS_LABELS_FA,
  INSTALLMENT_STATUS_LABELS_FA,
  INVOICE_STATUSES,
  INVOICE_STATUS_LABELS_FA,
  INVOICE_TYPES,
  INVOICE_TYPE_LABELS_FA,
  LEDGER_ENTRY_TYPE_LABELS_FA,
  PAYMENT_ENTRY_KIND_LABELS_FA,
  PAYMENT_METHOD_LABELS_FA,
  computeInvoiceTotals,
  summarizeFirmFinance,
  type ExpenseCategory,
  type InvoiceStatus,
  type InvoiceType,
  type PaymentMethod,
} from '../../../shared/finance/financeTypes.ts';
import { formatMoney, getCurrencyLabel } from '../../../shared/localization/currency.ts';
import { toLatinDigits, toPersianDigits } from '../../../shared/localization/jalali.ts';
import {
  addGregorianDays,
  getTodayTehranGregorianYmd,
} from '../../../shared/schedule/deadlineCalculator.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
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
        title: li.title.trim() || 'ردیف',
        quantity: Math.max(1, li.quantity),
        unitPrice: Math.max(1, parseIntegerField(li.unitPriceRaw)),
      }));
      const hasValidPrices = invLineItems.every((li) => parseIntegerField(li.unitPriceRaw) > 0);
      if (!hasValidPrices) return null;
      return computeInvoiceTotals(
        cleaned,
        parseIntegerField(invDiscountRaw),
        Math.min(25, Math.max(0, parseIntegerField(invTaxPercent))),
      );
    } catch {
      return null;
    }
  }, [invLineItems, invDiscountRaw, invTaxPercent]);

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
    setInvTitle(`بازپرداخت هزینه: ${expense.title}`);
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
        title: `${expense.title} (${EXPENSE_CATEGORY_LABELS_FA[expense.category]})`,
        quantity: 1,
        unitPriceRaw: String(expense.amount),
      },
    ]);
    setCreateInvoiceOpen(true);
  };

  if (!activeFirm || !user || !activeMembership) {
    return <LoadingState label="در حال بارگذاری فضای مالی موسسه..." />;
  }

  if (!canReadFinance) {
    return (
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
        <EmptyState
          icon={<Lock className="h-5 w-5" aria-hidden="true" />}
          title="دسترسی به ماژول امور مالی برای نقش شما محدود شده است"
          description="مطابق ماتریس کنترل دسترسی موسسه، مشاهده و مدیریت صورتحساب‌ها، پرداخت‌ها، هزینه‌های پرونده و دفترکل صرفاً برای مالک، مدیر موسسه، مسئول مالی و وکلای مجاز فعال است."
        />
      </div>
    );
  }

  if (loading) {
    return <LoadingState label="در حال دریافت اطلاعات مالی و دفترکل موسسه..." />;
  }

  const actorName = profile?.displayName ?? user.displayName ?? user.email ?? 'کاربر مالی';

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
        title: `صورتحساب ${result.invoiceNumber} ثبت شد`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ثبت صورتحساب',
        description: err instanceof Error ? err.message : 'عملیات انجام نشد.',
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
        title: 'پرداخت دستی با موفقیت در دفترکل ثبت شد',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ثبت پرداخت',
        description: err instanceof Error ? err.message : 'عملیات انجام نشد.',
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
          title: 'پرداخت آزمایشی (Sandbox) با موفقیت تایید شد',
          description: `کد رهگیری آزمایشی: ${result.trackingRef ?? 'ثبت‌شده'}`,
        });
      } else {
        notify({
          tone: 'warning',
          title: 'تراکنش آزمایشی ناموفق شبیه‌سازی شد',
          description: result.detailFa,
        });
      }
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در درگاه آزمایشی Sandbox',
        description: err instanceof Error ? err.message : 'تراکنش انجام نشد.',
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
        title: 'استرداد وجه در دفترکل تغییرناپذیر ثبت شد',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ثبت استرداد وجه',
        description: err instanceof Error ? err.message : 'عملیات انجام نشد.',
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
        title: 'هزینه پرونده با موفقیت ثبت شد',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ثبت هزینه',
        description: err instanceof Error ? err.message : 'عملیات انجام نشد.',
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
                امور مالی، صورتحساب‌ها و دفترکل موسسه
              </h2>
              <StatusBadge tone="info" label={`واحد پولی قفل‌شده: ${currencyLabel} (${currencyUnit})`} />
              <StatusBadge tone="warning" label="درگاه آنلاین در حالت آزمایشی (Sandbox)" />
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1.5 leading-relaxed">
              تمامی مبالغ به‌صورت عدد صحیح ({currencyLabel}) نگهداری می‌شوند. پرداخت‌های آنلاین تا زمان اتصال رسمی درگاه شاپرک در حالت Sandbox با امضای HMAC سمت سرور شبیه‌سازی می‌شوند.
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
                ثبت هزینه پرونده
              </Button>
              <Button
                size="sm"
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  resetInvoiceForm();
                  setCreateInvoiceOpen(true);
                }}
              >
                صدور صورتحساب جدید
              </Button>
            </div>
          ) : (
            <StatusBadge tone="neutral" label="دسترسی فقط مشاهده (وکیل)" />
          )}
        </div>

        {/* Hairline Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
          <div className="p-3.5">
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">جمع صورتحساب‌های صادره</p>
            <p className="mt-1 text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] tabular-nums">
              {formatMoney(summary.totalInvoiced, currencyUnit)}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">کل مبالغ وصول‌شده</p>
            <p className="mt-1 text-base font-semibold text-[#14533C] dark:text-[#6EE7B7] tabular-nums">
              {formatMoney(summary.totalCollected, currencyUnit)}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">مانده مطالبات در جریان</p>
            <p className="mt-1 text-base font-semibold text-[#8C6623] dark:text-[#D1AA63] tabular-nums">
              {formatMoney(summary.totalOutstanding, currencyUnit)}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">جمع هزینه‌های ثبت‌شده</p>
            <p className="mt-1 text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] tabular-nums">
              {formatMoney(summary.totalExpenses, currencyUnit)}
            </p>
          </div>
        </div>
      </section>

      {/* Underline Navigation Tabs */}
      <div
        role="tablist"
        aria-label="بخش‌های امور مالی"
        className="flex items-center gap-6 overflow-x-auto border-b border-[#DFD9CB] dark:border-[#222E42]"
      >
        {(
          [
            ['invoices', `صورتحساب‌ها (${toPersianDigits(invoices.length)})`],
            ['expenses', `هزینه‌های پرونده (${toPersianDigits(expenses.length)})`],
            ['payments', `پرداخت‌ها و استرداد (${toPersianDigits(payments.length)})`],
            ['ledger', `دفترکل تغییرناپذیر (${toPersianDigits(ledgerEntries.length)})`],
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
                : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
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
                label="جستجو در صورتحساب‌ها"
                placeholder="شماره، عنوان یا نام موکل..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
              <Select
                label="وضعیت"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | InvoiceStatus)}
                options={[
                  { value: 'ALL', label: 'همه وضعیت‌ها' },
                  ...INVOICE_STATUSES.map((st) => ({
                    value: st,
                    label: INVOICE_STATUS_LABELS_FA[st],
                  })),
                ]}
              />
            </div>

            {filteredInvoices.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-5 w-5" aria-hidden="true" />}
                title="صورتحسابی یافت نشد"
                description="برای شروع، نخستین صورتحساب حق‌المشاوره، پیش‌پرداخت یا قرارداد حق‌الوکاله را صادر کنید."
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
                          label={INVOICE_STATUS_LABELS_FA[inv.status]}
                        />
                      </div>
                      <p className="mt-1.5 text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                        {inv.title}
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                        <span className="truncate">{inv.clientName}</span>
                        <span className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] tabular-nums shrink-0">
                          {formatMoney(inv.totalAmount, inv.currencyUnit)}
                        </span>
                      </div>
                      {remaining > 0 && inv.status !== 'VOID' && inv.status !== 'DRAFT' && (
                        <p className="mt-1 text-[11px] text-[#8C6623] dark:text-[#D1AA63] tabular-nums">
                          مانده: {formatMoney(remaining, inv.currencyUnit)} · سررسید {toPersianDigits(inv.dueDateJalali)}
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
                title="صورتحسابی انتخاب نشده است"
                description="از فهرست سمت راست یک صورتحساب را برای مشاهده ردیف‌ها، اقساط و ثبت پرداخت انتخاب کنید."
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
                        label={INVOICE_STATUS_LABELS_FA[selectedInvoice.status]}
                      />
                      <StatusBadge
                        tone={selectedInvoice.clientVisible ? 'success' : 'neutral'}
                        label={
                          selectedInvoice.clientVisible ? 'قابل مشاهده در پورتال موکل' : 'مخفی از موکل'
                        }
                      />
                    </div>
                    <h3 className="mt-2 text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      {selectedInvoice.title}
                    </h3>
                    <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                      موکل: {selectedInvoice.clientName} · نوع: {INVOICE_TYPE_LABELS_FA[selectedInvoice.invoiceType]} · صدور: {toPersianDigits(selectedInvoice.issuedDateJalali)} · سررسید: {toPersianDigits(selectedInvoice.dueDateJalali)}
                    </p>
                    {selectedInvoice.matterInternalRef && (
                      <p className="mt-1 text-xs text-[#334155] dark:text-[#CBD5E1]">
                        پرونده متصل: {selectedInvoice.matterInternalRef} — {selectedInvoice.matterTitle}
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
                              notify({ tone: 'success', title: 'صورتحساب نهایی و صادر شد' });
                            } catch (err) {
                              notify({
                                tone: 'error',
                                title: 'خطا در صدور',
                                description: err instanceof Error ? err.message : undefined,
                              });
                            } finally {
                              setBusyAction(false);
                            }
                          }}
                        >
                          صدور نهایی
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
                                  ? 'در پورتال موکل منتشر شد'
                                  : 'از پورتال موکل مخفی شد',
                              });
                            } catch (err) {
                              notify({
                                tone: 'error',
                                title: 'تغییر وضعیت نمایش ممکن نیست',
                                description: err instanceof Error ? err.message : undefined,
                              });
                            } finally {
                              setBusyAction(false);
                            }
                          }}
                        >
                          {selectedInvoice.clientVisible ? 'مخفی از پورتال' : 'انتشار در پورتال'}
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
                            ثبت پرداخت دستی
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
                            آزمون درگاه Sandbox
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
                          ثبت استرداد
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
                                notify({ tone: 'success', title: 'صورتحساب ابطال شد' });
                              } catch (err) {
                                notify({
                                  tone: 'error',
                                  title: 'خطا در ابطال صورتحساب',
                                  description: err instanceof Error ? err.message : undefined,
                                });
                              } finally {
                                setBusyAction(false);
                              }
                            }}
                          >
                            ابطال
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
                          حذف
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {/* Hairline Amounts Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-xs">
                  <div className="p-3">
                    <p className="text-[#64748B] dark:text-[#94A3B8]">جمع کل نهایی</p>
                    <p className="mt-1 font-semibold text-sm text-[#0F172A] dark:text-[#F4EFE6] tabular-nums">
                      {formatMoney(selectedInvoice.totalAmount, selectedInvoice.currencyUnit)}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[#64748B] dark:text-[#94A3B8]">پرداخت‌شده</p>
                    <p className="mt-1 font-semibold text-sm text-[#14533C] dark:text-[#6EE7B7] tabular-nums">
                      {formatMoney(selectedInvoice.paidAmount, selectedInvoice.currencyUnit)}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[#64748B] dark:text-[#94A3B8]">مانده قابل پرداخت</p>
                    <p className="mt-1 font-semibold text-sm text-[#8C6623] dark:text-[#D1AA63] tabular-nums">
                      {formatMoney(
                        Math.max(0, selectedInvoice.totalAmount - selectedInvoice.paidAmount),
                        selectedInvoice.currencyUnit,
                      )}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[#64748B] dark:text-[#94A3B8]">مبلغ مستردشده</p>
                    <p className="mt-1 font-semibold text-sm text-[#991B1B] dark:text-[#FCA5A5] tabular-nums">
                      {formatMoney(selectedInvoice.refundedAmount, selectedInvoice.currencyUnit)}
                    </p>
                  </div>
                </div>

                {/* Line Items */}
                <div>
                  <h4 className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-2">
                    ریز ردیف‌های صورتحساب
                  </h4>
                  <div className="overflow-x-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F7F4EC] dark:bg-[#0D1420] text-[#64748B] dark:text-[#94A3B8]">
                        <tr>
                          <th className="px-3 py-2 text-start font-medium">شرح ردیف</th>
                          <th className="px-3 py-2 text-center font-medium">تعداد</th>
                          <th className="px-3 py-2 text-end font-medium">مبلغ واحد</th>
                          <th className="px-3 py-2 text-end font-medium">جمع ردیف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                        {selectedInvoice.lineItems.map((item, idx) => (
                          <tr key={`${item.title}_${idx}`}>
                            <td className="px-3 py-2 text-[#0F172A] dark:text-[#F4EFE6]">
                              {item.title}
                            </td>
                            <td className="px-3 py-2 text-center tabular-nums">
                              {toPersianDigits(item.quantity)}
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
                  <div className="mt-2 flex flex-wrap justify-end gap-4 text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                    <span>جمع ردیف‌ها: {formatMoney(selectedInvoice.subtotalAmount, selectedInvoice.currencyUnit)}</span>
                    {selectedInvoice.discountAmount > 0 && (
                      <span>تخفیف: {formatMoney(selectedInvoice.discountAmount, selectedInvoice.currencyUnit)}</span>
                    )}
                    {selectedInvoice.taxAmount > 0 && (
                      <span>مالیات: {formatMoney(selectedInvoice.taxAmount, selectedInvoice.currencyUnit)}</span>
                    )}
                  </div>
                </div>

                {/* Installment Schedule */}
                {selectedInvoiceInstallments.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-2">
                      جدول اقساط ({toPersianDigits(selectedInvoiceInstallments.length)} قسط)
                    </h4>
                    <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                      {selectedInvoiceInstallments.map((inst) => (
                        <div
                          key={inst.installmentId}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                              {inst.title}
                            </span>
                            <span className="text-[#64748B] dark:text-[#94A3B8]">
                              سررسید {toPersianDigits(inst.dueDateJalali)}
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
                              label={INSTALLMENT_STATUS_LABELS_FA[inst.status]}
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
                                  وصول قسط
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
                      تراکنش‌های ثبت‌شده این صورتحساب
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
                              label={PAYMENT_ENTRY_KIND_LABELS_FA[pay.entryKind]}
                            />
                            <StatusBadge
                              tone={pay.gatewayMode === 'SANDBOX' ? 'info' : 'neutral'}
                              label={pay.gatewayMode === 'SANDBOX' ? 'درگاه Sandbox' : 'ثبت دستی'}
                            />
                            <span className="font-mono text-[#334155] dark:text-[#CBD5E1]">
                              {pay.trackingRef}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-[#64748B] dark:text-[#94A3B8]">
                              {toPersianDigits(pay.paidDateJalali)}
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
                هزینه‌های پرونده و دفتر (محرمانه پرسنل مجاز)
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                هزینه‌های قابل مطالبه از موکل را می‌توانید مستقیماً به صورتحساب رسمی تبدیل کنید.
              </p>
            </div>
            {canManageFinance && (
              <Button
                size="sm"
                icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setExpenseModalOpen(true)}
              >
                ثبت هزینه جدید
              </Button>
            )}
          </div>

          {expenses.length === 0 ? (
            <EmptyState
              icon={<Receipt className="h-5 w-5" aria-hidden="true" />}
              title="هنوز هزینه‌ای ثبت نشده است"
              description="هزینه‌های دادرسی، کارشناسی، ترجمه رسمی و ماموریت پرونده‌ها در این بخش ثبت می‌شوند."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F4EC] dark:bg-[#0D1420] text-[#64748B] dark:text-[#94A3B8]">
                  <tr>
                    <th className="px-3 py-2.5 text-start font-medium">شرح هزینه</th>
                    <th className="px-3 py-2.5 text-start font-medium">دسته / پرونده</th>
                    <th className="px-3 py-2.5 text-start font-medium">تاریخ</th>
                    <th className="px-3 py-2.5 text-end font-medium">مبلغ</th>
                    <th className="px-3 py-2.5 text-start font-medium">وضعیت</th>
                    {canManageFinance && <th className="px-3 py-2.5 text-end font-medium">اقدام</th>}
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
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          {exp.isBillableToClient ? 'قابل مطالبه از موکل' : 'هزینه داخلی دفتر'}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-[#334155] dark:text-[#CBD5E1]">
                        <p>{EXPENSE_CATEGORY_LABELS_FA[exp.category]}</p>
                        {exp.matterInternalRef && (
                          <p className="text-[11px] font-mono">{exp.matterInternalRef}</p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {toPersianDigits(exp.expenseDateJalali)}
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
                          label={EXPENSE_STATUS_LABELS_FA[exp.status]}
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
                                تبدیل به صورتحساب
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
                                    notify({ tone: 'info', title: 'هزینه لغو شد' });
                                  } finally {
                                    setBusyAction(false);
                                  }
                                }}
                              >
                                لغو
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
                                    subtitle: EXPENSE_CATEGORY_LABELS_FA[exp.category],
                                    record: exp as unknown as Record<string, unknown>,
                                  })
                                }
                              >
                                حذف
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
              فهرست پرداخت‌ها و استردادهای ثبت‌شده
            </h3>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              رکوردهای پرداخت تغییرناپذیر هستند و نوع درگاه (درگاه آزمایشی Sandbox یا ثبت دستی) به‌صورت شفاف تفکیک شده است.
            </p>
          </div>
          {payments.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="h-5 w-5" aria-hidden="true" />}
              title="تراکنش مالی ثبت نشده است"
              description="پس از ثبت پرداخت دستی یا اجرای پرداخت آزمایشی Sandbox توسط وکیل یا موکل، رسید تراکنش در این جدول نمایش داده می‌شود."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F4EC] dark:bg-[#0D1420] text-[#64748B] dark:text-[#94A3B8]">
                  <tr>
                    <th className="px-3 py-2.5 text-start font-medium">صورتحساب / موکل</th>
                    <th className="px-3 py-2.5 text-start font-medium">نوع و روش</th>
                    <th className="px-3 py-2.5 text-start font-medium">حالت درگاه</th>
                    <th className="px-3 py-2.5 text-start font-medium">کد رهگیری</th>
                    <th className="px-3 py-2.5 text-start font-medium">تاریخ</th>
                    <th className="px-3 py-2.5 text-end font-medium">مبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                  {payments.map((pay) => (
                    <tr key={pay.paymentId}>
                      <td className="px-3 py-2.5">
                        <p className="font-mono font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                          {pay.invoiceNumber}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          {pay.clientName}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            tone={pay.entryKind === 'REFUND' ? 'warning' : 'success'}
                            label={PAYMENT_ENTRY_KIND_LABELS_FA[pay.entryKind]}
                          />
                          <span className="text-[#334155] dark:text-[#CBD5E1]">
                            {PAYMENT_METHOD_LABELS_FA[pay.paymentMethod]}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge
                          tone={pay.gatewayMode === 'SANDBOX' ? 'info' : 'neutral'}
                          label={pay.gatewayMode === 'SANDBOX' ? 'SANDBOX آزمایشی' : 'ثبت دستی دفتر'}
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono">{pay.trackingRef}</td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {toPersianDigits(pay.paidDateJalali)}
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
                دفترکل تغییرناپذیر مالی (Append-Only Ledger)
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                تمام رویدادهای مالی به‌صورت افزایشی ثبت می‌شوند و امکان ویرایش یا حذف آن‌ها در قوانین امنیتی مسدود است.
              </p>
            </div>
            <StatusBadge tone="neutral" label="غیرقابل ویرایش و حذف" />
          </div>

          {ledgerEntries.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
              title="دفترکل هنوز رکوردی ندارد"
              description="با صدور اولین صورتحساب، ثبت هزینه یا تایید پرداخت، ردیف متناظر در دفترکل درج می‌شود."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F4EC] dark:bg-[#0D1420] text-[#64748B] dark:text-[#94A3B8]">
                  <tr>
                    <th className="px-3 py-2.5 text-start font-medium">نوع رویداد</th>
                    <th className="px-3 py-2.5 text-start font-medium">بدهکار / بستانکار</th>
                    <th className="px-3 py-2.5 text-start font-medium">شرح رویداد</th>
                    <th className="px-3 py-2.5 text-start font-medium">ثبت‌کننده</th>
                    <th className="px-3 py-2.5 text-start font-medium">تاریخ</th>
                    <th className="px-3 py-2.5 text-end font-medium">مبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                  {ledgerEntries.map((entry) => (
                    <tr key={entry.entryId}>
                      <td className="px-3 py-2.5 font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                        {LEDGER_ENTRY_TYPE_LABELS_FA[entry.entryType]}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1 font-medium">
                          {entry.direction === 'CREDIT' ? (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
                          ) : (
                            <ArrowUpRight className="h-3.5 w-3.5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                          )}
                          {entry.direction === 'CREDIT' ? 'بستانکار (CREDIT)' : 'بدهکار (DEBIT)'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[#334155] dark:text-[#CBD5E1]">
                        {entry.summary}
                      </td>
                      <td className="px-3 py-2.5">{entry.actorName}</td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {toPersianDigits(entry.occurredDateJalali)}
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
        title="صدور صورتحساب و برنامه اقساط جدید"
        description={`تمامی مبالغ بر حسب واحد پولی قفل‌شده موسسه (${currencyLabel}) محاسبه و ثبت می‌شوند.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateInvoiceOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="create-invoice-form" loading={busyAction}>
              ثبت صورتحساب
            </Button>
          </>
        }
      >
        <form id="create-invoice-form" onSubmit={handleCreateInvoice} className="flex flex-col gap-4">
          {consultations.some((c) => c.feeAmount > 0 && c.paymentStatus === 'UNPAID') && (
            <Select
              label="درج خودکار از حق‌المشاوره پرداخت‌نشده (اختیاری)"
              value={invConsultationId}
              onChange={(e) => {
                const cid = e.target.value;
                setInvConsultationId(cid);
                const found = consultations.find((c) => c.consultationId === cid);
                if (found) {
                  setInvType('CONSULTATION_FEE');
                  setInvTitle(`حق‌المشاوره حقوقی — ${found.clientName}`);
                  setInvClientName(found.clientName);
                  setInvClientId(found.clientId ?? '');
                  setInvLineItems([
                    {
                      title: 'حق‌المشاوره تخصصی حقوقی',
                      quantity: 1,
                      unitPriceRaw: String(found.feeAmount),
                    },
                  ]);
                }
              }}
              options={[
                { value: '', label: '— انتخاب نشده —' },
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
              label="عنوان صورتحساب"
              placeholder="مثلاً: پیش‌پرداخت قرارداد وکالت پرونده ملکی"
              required
              value={invTitle}
              onChange={(e) => setInvTitle(e.target.value)}
            />
            <Select
              label="نوع صورتحساب"
              value={invType}
              onChange={(e) => setInvType(e.target.value as InvoiceType)}
              options={INVOICE_TYPES.map((t) => ({
                value: t,
                label: INVOICE_TYPE_LABELS_FA[t],
              }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="اتصال به پرونده (اختیاری)"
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
                { value: '', label: '— بدون اتصال به پرونده —' },
                ...matters.map((m) => ({
                  value: m.matterId,
                  label: `${m.internalRef} — ${m.title}`,
                })),
              ]}
            />
            <Select
              label="انتخاب موکل ثبت‌شده (اختیاری)"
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
                { value: '', label: '— ورود دستی نام موکل —' },
                ...clients.map((c) => ({
                  value: c.clientId,
                  label: c.fullName,
                })),
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="نام کامل موکل / طرف حساب"
              required
              value={invClientName}
              onChange={(e) => setInvClientName(e.target.value)}
            />
            <Select
              label="حساب پورتال موکل جهت نمایش و پرداخت آنلاین"
              value={invPortalUid}
              onChange={(e) => setInvPortalUid(e.target.value)}
              options={[
                { value: '', label: '— فقط داخلی دفتر (بدون نمایش در پورتال) —' },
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
                ردیف‌های صورتحساب ({currencyLabel})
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
                  + افزودن ردیف
                </Button>
              )}
            </div>
            {invLineItems.map((li, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-6 min-w-0">
                  <Input
                    label={idx === 0 ? 'شرح ردیف' : `شرح ردیف ${toPersianDigits(idx + 1)}`}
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
                    label="تعداد"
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
                    label={`مبلغ واحد (${currencyLabel})`}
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
                      aria-label="حذف ردیف"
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
              label={`تخفیف (${currencyLabel})`}
              dir="ltr"
              className="text-end font-mono tabular-nums"
              value={invDiscountRaw}
              onChange={(e) => setInvDiscountRaw(e.target.value)}
            />
            <Input
              label="مالیات (درصد ۰ تا ۲۵)"
              dir="ltr"
              className="text-end font-mono tabular-nums"
              value={invTaxPercent}
              onChange={(e) => setInvTaxPercent(e.target.value)}
            />
            <Input
              label="تعداد اقساط (۰=نقدی)"
              dir="ltr"
              className="text-end font-mono tabular-nums"
              value={invInstallmentCount}
              onChange={(e) => setInvInstallmentCount(e.target.value)}
            />
            <Input
              label="تاریخ سررسید (میلادی)"
              dir="ltr"
              className="text-end font-mono tabular-nums"
              required
              value={invDueDateGregorian}
              onChange={(e) => setInvDueDateGregorian(e.target.value)}
            />
          </div>

          {invoiceLiveTotals && (
            <div className="rounded-md bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42] p-3 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span>جمع ردیف‌ها: {formatMoney(invoiceLiveTotals.subtotalAmount, currencyUnit)}</span>
              <span>مالیات: {formatMoney(invoiceLiveTotals.taxAmount, currencyUnit)}</span>
              <span className="font-semibold text-sm text-[#8C6623] dark:text-[#D1AA63]">
                مبلغ نهایی: {formatMoney(invoiceLiveTotals.totalAmount, currencyUnit)}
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
            <span>صدور فوری صورتحساب (در غیر این صورت به‌صورت پیش‌نویس مخفی ذخیره می‌شود)</span>
          </label>

          <Textarea
            label="توضیحات (اختیاری)"
            value={invNotes}
            onChange={(e) => setInvNotes(e.target.value)}
          />
        </form>
      </Dialog>

      {/* Modal: Record Manual Payment */}
      <Dialog
        open={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title="ثبت دریافت وجه دستی"
        description={
          selectedInvoice
            ? `صورتحساب ${selectedInvoice.invoiceNumber} — حداکثر مانده: ${formatMoney(
                Math.max(0, selectedInvoice.totalAmount - selectedInvoice.paidAmount),
                currencyUnit,
              )}`
            : ''
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaymentModalOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="manual-payment-form" loading={busyAction}>
              ثبت در دفترکل
            </Button>
          </>
        }
      >
        <form id="manual-payment-form" onSubmit={handleRecordManualPayment} className="flex flex-col gap-4">
          <Select
            label="روش پرداخت"
            value={payMethod}
            onChange={(e) =>
              setPayMethod(e.target.value as Exclude<PaymentMethod, 'SANDBOX_GATEWAY'>)
            }
            options={[
              { value: 'BANK_TRANSFER', label: PAYMENT_METHOD_LABELS_FA.BANK_TRANSFER },
              { value: 'CARD_POS', label: PAYMENT_METHOD_LABELS_FA.CARD_POS },
              { value: 'CASH', label: PAYMENT_METHOD_LABELS_FA.CASH },
            ]}
          />
          {selectedInvoiceInstallments.some((i) => i.status !== 'PAID' && i.status !== 'WAIVED') && (
            <Select
              label="تخصیص به قسط مشخص (اختیاری)"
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
                { value: '', label: '— پرداخت عمومی صورتحساب —' },
                ...selectedInvoiceInstallments
                  .filter((i) => i.status !== 'PAID' && i.status !== 'WAIVED')
                  .map((i) => ({
                    value: i.installmentId,
                    label: `${i.title} (${formatMoney(i.amount - i.paidAmount, currencyUnit)})`,
                  })),
              ]}
            />
          )}
          <Input
            label={`مبلغ دریافتی (${currencyLabel})`}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            required
            value={payAmountRaw}
            onChange={(e) => setPayAmountRaw(e.target.value)}
          />
          <Input
            label="شماره پیگیری بانکی / شماره قبض"
            dir="ltr"
            className="text-end font-mono"
            required
            value={payTrackingRef}
            onChange={(e) => setPayTrackingRef(e.target.value)}
          />
          <Textarea
            label="توضیحات تکمیلی"
            value={payNotes}
            onChange={(e) => setPayNotes(e.target.value)}
          />
        </form>
      </Dialog>

      {/* Modal: Sandbox Gateway Test */}
      <Dialog
        open={sandboxModalOpen}
        onClose={() => setSandboxModalOpen(false)}
        title="آزمون درگاه پرداخت آزمایشی (Sandbox)"
        description="این درگاه صرفاً برای آزمون چرخه صدور نشست امضاشده HMAC و تایید تراکنش استفاده می‌شود و هیچ وجه واقعی کسر یا جابه‌جا نمی‌شود."
        footer={
          <>
            <Button variant="ghost" onClick={() => setSandboxModalOpen(false)}>
              بستن
            </Button>
            <Button
              variant="danger"
              loading={busyAction}
              onClick={() => void handleSandboxTestPayment('FAIL')}
            >
              شبیه‌سازی تراکنش ناموفق
            </Button>
            <Button
              loading={busyAction}
              onClick={() => void handleSandboxTestPayment('SUCCEED')}
            >
              شبیه‌سازی پرداخت موفق
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Input
            label={`مبلغ آزمون (${currencyLabel})`}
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
        title="ثبت استرداد وجه رسمی"
        description="استرداد وجه بدون حذف پرداخت‌های قبلی و با درج ردیف بستانکار/بدهکار معکوس در دفترکل ثبت می‌شود."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRefundModalOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="refund-form" variant="danger" loading={busyAction}>
              ثبت استرداد وجه
            </Button>
          </>
        }
      >
        <form id="refund-form" onSubmit={handleRecordRefund} className="flex flex-col gap-4">
          <Input
            label={`مبلغ استرداد (${currencyLabel})`}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            required
            value={refundAmountRaw}
            onChange={(e) => setRefundAmountRaw(e.target.value)}
          />
          <Input
            label="شناسه پیگیری حواله استرداد"
            dir="ltr"
            className="text-end font-mono"
            required
            value={refundTrackingRef}
            onChange={(e) => setRefundTrackingRef(e.target.value)}
          />
          <Textarea
            label="علت استرداد"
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
        title="ثبت هزینه جدید پرونده یا دفتر"
        description={`تمامی مبالغ بر حسب ${currencyLabel} (${currencyUnit}) ثبت و هم‌زمان در دفترکل درج می‌شوند.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setExpenseModalOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="create-expense-form" loading={busyAction}>
              ثبت هزینه
            </Button>
          </>
        }
      >
        <form id="create-expense-form" onSubmit={handleCreateExpense} className="flex flex-col gap-4">
          <Input
            label="عنوان هزینه"
            placeholder="مثلاً: تمبر و هزینه دادرسی دادخواست بدوی"
            required
            value={expTitle}
            onChange={(e) => setExpTitle(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="دسته‌بندی هزینه"
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
              options={EXPENSE_CATEGORIES.map((c) => ({
                value: c,
                label: EXPENSE_CATEGORY_LABELS_FA[c],
              }))}
            />
            <Select
              label="پرونده مرتبط (اختیاری)"
              value={expMatterId}
              onChange={(e) => setExpMatterId(e.target.value)}
              options={[
                { value: '', label: '— هزینه عمومی دفتر —' },
                ...matters.map((m) => ({
                  value: m.matterId,
                  label: `${m.internalRef} — ${m.title}`,
                })),
              ]}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label={`مبلغ (${currencyLabel})`}
              dir="ltr"
              className="text-end font-mono tabular-nums"
              required
              value={expAmountRaw}
              onChange={(e) => setExpAmountRaw(e.target.value)}
            />
            <Input
              label="تاریخ هزینه (میلادی)"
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
            <span>این هزینه قابل مطالبه از موکل است (امکان تبدیل به صورتحساب)</span>
          </label>
          <Textarea
            label="توضیحات (اختیاری)"
            value={expNotes}
            onChange={(e) => setExpNotes(e.target.value)}
          />
        </form>
      </Dialog>

      {DeleteConfirmModal}
    </div>
  );
}
