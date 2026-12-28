import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileText,
  FlaskConical,
  Receipt,
  ShieldCheck,
} from 'lucide-react';
import { hasPermission } from '../../../shared/auth/roles.ts';
import {
  getInstallmentStatusLabel,
  getInvoiceStatusLabel,
  getInvoiceTypeLabel,
  getPaymentEntryKindLabel,
  getPaymentMethodLabel,
  summarizeFirmFinance,
  type InvoiceStatus,
} from '../../../shared/finance/financeTypes.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import {
  executeSandboxGatewayPayment,
  type InvoiceDoc,
  type InvoiceInstallmentDoc,
} from './financeService.ts';
import { useFirmFinance } from './useFirmFinance.ts';

function portalInvoiceTone(status: InvoiceStatus): StatusTone {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID' || status === 'ISSUED') return 'info';
  if (status === 'OVERDUE') return 'danger';
  if (status === 'REFUNDED') return 'warning';
  return 'neutral';
}

export function PortalInvoicesSection() {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { loading, invoices, installments, payments } = useFirmFinance('portal');
  const { notify } = useToast();
  const { locale, isEn, t, formatMoney, getCurrencyLabel, formatDate, formatDigits } = useI18n();

  const roles = activeMembership?.roles ?? [];
  const hasPortalFinanceAccess =
    hasPermission(roles, 'finance.portal.own') || hasPermission(roles, 'finance.read');

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    invoice: InvoiceDoc;
    installment: InvoiceInstallmentDoc | null;
    amount: number;
  } | null>(null);
  const [busyPay, setBusyPay] = useState(false);

  const summary = useMemo(
    () => summarizeFirmFinance({ invoices, expenses: [], installments }),
    [invoices, installments],
  );

  const selectedInvoice = useMemo(() => {
    if (!selectedInvoiceId) return invoices[0] ?? null;
    return invoices.find((inv) => inv.invoiceId === selectedInvoiceId) ?? invoices[0] ?? null;
  }, [invoices, selectedInvoiceId]);

  const selectedInstallments = useMemo(() => {
    if (!selectedInvoice) return [];
    return installments
      .filter((inst) => inst.invoiceId === selectedInvoice.invoiceId)
      .sort((a, b) => a.installmentNumber - b.installmentNumber);
  }, [installments, selectedInvoice]);

  const selectedPayments = useMemo(() => {
    if (!selectedInvoice) return [];
    return payments.filter((p) => p.invoiceId === selectedInvoice.invoiceId);
  }, [payments, selectedInvoice]);

  if (!activeFirm || !user || !activeMembership) {
    return <LoadingState label={t('finance.loadingPortal')} />;
  }

  if (!hasPortalFinanceAccess) {
    return (
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
        <EmptyState
          icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
          title={t('finance.portalRestrictedTitle')}
          description={t('finance.portalRestrictedDesc')}
        />
      </div>
    );
  }

  if (loading) {
    return <LoadingState label={t('finance.loadingPortalInvoices')} />;
  }

  const currencyUnit = activeFirm.currencyUnit;
  const currencyLabel = getCurrencyLabel(currencyUnit);
  const actorName =
    profile?.displayName ?? user.displayName ?? user.email ?? t('finance.portalDefaultActorName');

  const formatInstallmentLabel = (inst: InvoiceInstallmentDoc, totalCount: number) => {
    if (isEn && /^قسط\s/.test(inst.title.trim())) {
      return t('finance.installmentTitlePattern', {
        number: inst.installmentNumber,
        total: totalCount,
      });
    }
    return formatDigits(inst.title);
  };

  const formatRecordDueDate = (gregorian?: string, jalali?: string) => {
    if (isEn && gregorian) return formatDate(gregorian);
    return formatDigits(jalali ?? gregorian ?? '');
  };

  const handleConfirmSandboxPayment = async (simulateOutcome: 'SUCCEED' | 'FAIL') => {
    if (!checkoutTarget) return;
    setBusyPay(true);
    try {
      const result = await executeSandboxGatewayPayment(
        user,
        activeFirm,
        firmMemberships,
        actorName,
        roles,
        checkoutTarget.invoice,
        checkoutTarget.installment,
        checkoutTarget.amount,
        simulateOutcome,
      );
      setCheckoutTarget(null);
      if (result.status === 'VERIFIED_SANDBOX') {
        notify({
          tone: 'success',
          title: t('finance.toastSandboxSuccessPortal'),
          description: t('finance.toastSandboxTracking', {
            ref: result.trackingRef ?? t('finance.trackingRecorded'),
          }),
        });
      } else {
        notify({
          tone: 'warning',
          title: t('finance.toastSandboxFailTitlePortal'),
          description: localizeValidationMessage(
            result.detailFa,
            locale,
            t('finance.toastSandboxFailTitlePortal'),
          ),
        });
      }
    } catch (err) {
      notify({
        tone: 'error',
        title: t('finance.errSandboxPortalTitle'),
        description: localizeErrorMessage(err, locale, 'common.actionFailed'),
      });
    } finally {
      setBusyPay(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('finance.portalTitle')}
              </h2>
              <StatusBadge tone="warning" label={t('finance.portalSandboxBadge')} />
            </div>
            <p className="mt-1 text-xs text-[#526071] dark:text-[#94A3B8] leading-relaxed">
              {t('finance.portalDesc')}
            </p>
          </div>
          <StatusBadge
            tone="info"
            label={t('finance.portalCurrencyBadge', { currencyLabel })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
          <div className="p-4">
            <p className="text-xs text-[#526071] dark:text-[#94A3B8]">{t('finance.portalKpiInvoiced')}</p>
            <p className="mt-1 text-base font-bold text-[#0F172A] dark:text-[#F4EFE6] tabular-nums">
              {formatMoney(summary.totalInvoiced, currencyUnit)}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[#526071] dark:text-[#94A3B8]">{t('finance.portalKpiPaid')}</p>
            <p className="mt-1 text-base font-bold text-[#14533C] dark:text-[#6EE7B7] tabular-nums">
              {formatMoney(summary.totalCollected, currencyUnit)}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-[#526071] dark:text-[#94A3B8]">{t('finance.portalKpiOutstanding')}</p>
            <p className="mt-1 text-base font-bold text-[#8C6623] dark:text-[#D1AA63] tabular-nums">
              {formatMoney(summary.totalOutstanding, currencyUnit)}
            </p>
          </div>
        </div>
      </section>

      {invoices.length === 0 ? (
        <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
          <EmptyState
            icon={<FileText className="h-5 w-5" aria-hidden="true" />}
            title={t('finance.portalEmptyTitle')}
            description={t('finance.portalEmptyDesc')}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 flex flex-col rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-4 min-w-0">
            <h3 className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] px-1 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              {t('finance.portalListHeading', { count: invoices.length })}
            </h3>
            <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
              {invoices.map((inv) => {
                const isSelected = selectedInvoice?.invoiceId === inv.invoiceId;
                const rem = Math.max(0, inv.totalAmount - inv.paidAmount);
                return (
                  <button
                    key={inv.invoiceId}
                    type="button"
                    onClick={() => setSelectedInvoiceId(inv.invoiceId)}
                    className={`w-full text-start px-3 py-3.5 transition-colors cursor-pointer rounded-md ${
                      isSelected
                        ? 'bg-[#FAF3E4] dark:bg-[#1A2333]'
                        : 'hover:bg-[#F7F4EC] dark:hover:bg-[#162032]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-mono text-xs font-bold text-[#0F172A] dark:text-[#D1AA63]">
                          {inv.invoiceNumber}
                        </span>
                        <TestDataBadge id={inv.invoiceId} />
                      </div>
                      <StatusBadge
                        tone={portalInvoiceTone(inv.status)}
                        label={getInvoiceStatusLabel(inv.status, locale)}
                      />
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] truncate">
                      {inv.title}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-[#526071] dark:text-[#94A3B8] tabular-nums">
                      <span>
                        {t('finance.portalDueLabel', {
                          date: formatRecordDueDate(inv.dueDateGregorian, inv.dueDateJalali),
                        })}
                      </span>
                      <span className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                        {formatMoney(inv.totalAmount, inv.currencyUnit)}
                      </span>
                    </div>
                    {rem > 0 && ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status) && (
                      <p className="mt-1 text-[11px] text-[#8C6623] dark:text-[#D1AA63] tabular-nums">
                        {t('finance.portalRemainingLine', {
                          amount: formatMoney(rem, inv.currencyUnit),
                        })}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {selectedInvoice && (
            <div className="lg:col-span-7 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-5 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-sm bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42]">
                      {selectedInvoice.invoiceNumber}
                    </span>
                    <TestDataBadge id={selectedInvoice.invoiceId} />
                    <StatusBadge
                      tone={portalInvoiceTone(selectedInvoice.status)}
                      label={getInvoiceStatusLabel(selectedInvoice.status, locale)}
                    />
                  </div>
                  <h3 className="mt-2 text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {selectedInvoice.title}
                  </h3>
                  <p className="mt-1 text-xs text-[#526071] dark:text-[#94A3B8]">
                    {t('finance.portalDetailMeta', {
                      type: getInvoiceTypeLabel(selectedInvoice.invoiceType, locale),
                      issued:
                        isEn && selectedInvoice.createdAt
                          ? formatDate(selectedInvoice.createdAt.toDate())
                          : formatDigits(selectedInvoice.issuedDateJalali),
                      due: formatRecordDueDate(
                        selectedInvoice.dueDateGregorian,
                        selectedInvoice.dueDateJalali,
                      ),
                    })}
                  </p>
                </div>

                {['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(selectedInvoice.status) &&
                  selectedInvoice.totalAmount - selectedInvoice.paidAmount > 0 && (
                    <Button
                      size="sm"
                      icon={<FlaskConical className="h-4 w-4" aria-hidden="true" />}
                      onClick={() =>
                        setCheckoutTarget({
                          invoice: selectedInvoice,
                          installment: null,
                          amount: Math.max(
                            1,
                            selectedInvoice.totalAmount - selectedInvoice.paidAmount,
                          ),
                        })
                      }
                    >
                      {t('finance.portalPayRemainingBtn')}
                    </Button>
                  )}
              </div>

              <div className="overflow-x-auto rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                <table className="w-full text-xs">
                  <thead className="bg-[#F7F4EC] dark:bg-[#0D1420] text-[#526071] dark:text-[#94A3B8]">
                    <tr>
                      <th className="px-3 py-2.5 text-start font-medium">{t('finance.colItemDesc')}</th>
                      <th className="px-3 py-2.5 text-center font-medium">{t('finance.colItemQty')}</th>
                      <th className="px-3 py-2.5 text-end font-medium">{t('finance.colItemUnitPrice')}</th>
                      <th className="px-3 py-2.5 text-end font-medium">{t('finance.portalColTotal')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                    {selectedInvoice.lineItems.map((li, idx) => (
                      <tr key={`${li.title}_${idx}`}>
                        <td className="px-3 py-2.5">{li.title}</td>
                        <td className="px-3 py-2.5 text-center tabular-nums">
                          {formatDigits(li.quantity)}
                        </td>
                        <td className="px-3 py-2.5 text-end tabular-nums">
                          {formatMoney(li.unitPrice, selectedInvoice.currencyUnit)}
                        </td>
                        <td className="px-3 py-2.5 text-end font-semibold tabular-nums">
                          {formatMoney(li.lineTotal, selectedInvoice.currencyUnit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedInstallments.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-2">
                    {t('finance.portalInstallmentsHeading')}
                  </h4>
                  <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                    {selectedInstallments.map((inst) => {
                      const instRemaining = Math.max(0, inst.amount - inst.paidAmount);
                      const canPayInstallment =
                        ['PENDING', 'OVERDUE'].includes(inst.status) &&
                        ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(selectedInvoice.status) &&
                        instRemaining > 0 &&
                        instRemaining <= selectedInvoice.totalAmount - selectedInvoice.paidAmount;
                      return (
                        <div
                          key={inst.installmentId}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                              {formatInstallmentLabel(inst, selectedInstallments.length)}
                            </span>
                            <span className="ms-2 text-[#526071] dark:text-[#94A3B8]">
                              {t('finance.dueLabel', {
                                date: formatRecordDueDate(inst.dueDateGregorian, inst.dueDateJalali),
                              })}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-bold tabular-nums">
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
                            {canPayInstallment && (
                              <Button
                                size="sm"
                                variant="outline"
                                icon={<CreditCard className="h-3.5 w-3.5" aria-hidden="true" />}
                                onClick={() =>
                                  setCheckoutTarget({
                                    invoice: selectedInvoice,
                                    installment: inst,
                                    amount: instRemaining,
                                  })
                                }
                              >
                                {t('finance.portalPayInstallmentBtn')}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <h4 className="text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-2">
                  {t('finance.portalPaymentsHeading')}
                </h4>
                {selectedPayments.length === 0 ? (
                  <p className="text-xs text-[#526071] dark:text-[#94A3B8]">
                    {t('finance.portalNoPaymentsYet')}
                  </p>
                ) : (
                  <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                    {selectedPayments.map((pay) => (
                      <div
                        key={pay.paymentId}
                        className="flex flex-wrap items-center justify-between gap-2 bg-[#F7F4EC] dark:bg-[#0D1420] px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Receipt className="h-3.5 w-3.5 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
                          <span>{getPaymentEntryKindLabel(pay.entryKind, locale)}</span>
                          <span>· {getPaymentMethodLabel(pay.paymentMethod, locale)}</span>
                          <TestDataBadge id={pay.paymentId} />
                          <span className="font-mono text-[#526071] dark:text-[#94A3B8]">
                            ({pay.trackingRef})
                          </span>
                        </div>
                        <div className="flex items-center gap-3 tabular-nums">
                          <span className="text-[#526071] dark:text-[#94A3B8]">
                            {isEn && pay.createdAt
                              ? formatDate(pay.createdAt.toDate())
                              : formatDigits(pay.paidDateJalali)}
                          </span>
                          <span className="font-bold">
                            {formatMoney(pay.amount, pay.currencyUnit)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sandbox Checkout Confirmation Modal */}
      <Dialog
        open={Boolean(checkoutTarget)}
        onClose={() => !busyPay && setCheckoutTarget(null)}
        title={t('finance.portalCheckoutTitle')}
        description={t('finance.portalCheckoutDesc')}
        footer={
          <>
            <Button variant="ghost" disabled={busyPay} onClick={() => setCheckoutTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={busyPay}
              onClick={() => void handleConfirmSandboxPayment('FAIL')}
            >
              {t('finance.btnSimFail')}
            </Button>
            <Button
              loading={busyPay}
              icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void handleConfirmSandboxPayment('SUCCEED')}
            >
              {t('finance.portalConfirmSandboxPayBtn')}
            </Button>
          </>
        }
      >
        {checkoutTarget && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="rounded-md bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42] p-3.5 flex flex-col gap-2">
              <div className="flex justify-between">
                <span className="text-[#526071] dark:text-[#94A3B8]">
                  {t('finance.portalCheckoutInvNum')}
                </span>
                <span className="font-mono font-bold">{checkoutTarget.invoice.invoiceNumber}</span>
              </div>
              {checkoutTarget.installment && (
                <div className="flex justify-between">
                  <span className="text-[#526071] dark:text-[#94A3B8]">
                    {t('finance.portalCheckoutFor')}
                  </span>
                  <span className="font-medium">
                    {formatInstallmentLabel(
                      checkoutTarget.installment,
                      selectedInstallments.length || 1,
                    )}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#DFD9CB] dark:border-[#222E42]">
                <span className="text-[#526071] dark:text-[#94A3B8]">
                  {t('finance.portalCheckoutAmount')}
                </span>
                <span className="font-bold text-sm text-[#14533C] dark:text-[#6EE7B7] tabular-nums">
                  {formatMoney(checkoutTarget.amount, checkoutTarget.invoice.currencyUnit)}
                </span>
              </div>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
