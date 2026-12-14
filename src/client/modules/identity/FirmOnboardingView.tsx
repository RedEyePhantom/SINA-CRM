import React, { useState } from 'react';
import { Building2, CheckCircle2, Mail } from 'lucide-react';
import { createFirmSchema, ROLE_LABELS_FA } from '../../../shared/auth/roles.ts';
import type { CurrencyUnit } from '../../../shared/localization/currency.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import {
  acceptFirmInvitation,
  createFirmWorkspace,
  type InvitationDoc,
} from './identityService.ts';

interface FirmOnboardingViewProps {
  onCompleted?: () => void;
}

export function FirmOnboardingView({ onCompleted }: FirmOnboardingViewProps) {
  const { user, profile, pendingInvitations, setActiveFirmId } = useAuth();
  const { notify } = useToast();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [firmType, setFirmType] = useState<'LAW_FIRM' | 'SOLO_PRACTICE' | 'LEGAL_INSTITUTE'>('LAW_FIRM');
  const [currencyUnit, setCurrencyUnit] = useState<CurrencyUnit>('IRT');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);

  if (!user) {
    return null;
  }

  const displayName = profile?.displayName ?? user.displayName ?? 'مدیر موسسه';

  const handleCreateFirm = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createFirmSchema.safeParse({
      name,
      slug,
      firmType,
      currencyUnit,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'name');
        nextErrors[key] = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const firmId = await createFirmWorkspace(user, displayName, parsed.data);
      setActiveFirmId(firmId);
      notify({
        tone: 'success',
        title: 'فضای کاری موسسه ایجاد شد',
        description: `موسسه «${parsed.data.name}» با نقش مالک موسسه فعال گردید.`,
      });
      setName('');
      setSlug('');
      onCompleted?.();
    } catch {
      notify({
        tone: 'error',
        title: 'خطا در ایجاد موسسه',
        description: 'لطفاً شناسه یکتا و دسترسی خود را بررسی کرده و دوباره تلاش کنید.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptInvite = async (invite: InvitationDoc) => {
    setAcceptingId(invite.invitationId);
    try {
      await acceptFirmInvitation(user, displayName, invite);
      setActiveFirmId(invite.firmId);
      notify({
        tone: 'success',
        title: 'عضویت در موسسه تایید شد',
        description: `به موسسه «${invite.firmName}» پیوستید.`,
      });
      onCompleted?.();
    } catch {
      notify({
        tone: 'error',
        title: 'خطا در پذیرش دعوت‌نامه',
        description: 'امکان پذیرش دعوت‌نامه وجود نداشت. ممکن است لغو شده باشد.',
      });
    } finally {
      setAcceptingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6 max-w-4xl mx-auto">
      {pendingInvitations.length > 0 && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <Mail className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                دعوت‌نامه‌های در انتظار تایید شما
              </h2>
            </div>
            <StatusBadge tone="info" label={`${pendingInvitations.length} دعوت‌نامه`} />
          </div>
          <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
            {pendingInvitations.map((invite) => (
              <div
                key={invite.invitationId}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {invite.firmName}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                    نقش پیشنهادی:{' '}
                    {invite.roles.map((r) => ROLE_LABELS_FA[r] ?? r).join('، ')}
                  </p>
                </div>
                <Button
                  size="sm"
                  loading={acceptingId === invite.invitationId}
                  onClick={() => void handleAcceptInvite(invite)}
                  icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                >
                  پذیرش و ورود به موسسه
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
        <div className="flex items-center gap-3 mb-5">
          <div className="h-10 w-10 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-[#8C6623] dark:text-[#D1AA63] flex items-center justify-center shrink-0">
            <Building2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              ایجاد فضای کاری موسسه حقوقی یا دفتر وکالت
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              هر موسسه مستاجر مستقل با داده‌ها و دسترسی‌های ایزوله است.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleCreateFirm(e)} className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="min-w-0">
            <Input
              label="نام موسسه یا دفتر وکالت"
              placeholder="مثلاً: موسسه حقوقی دادآفرین سینا"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={errors.name}
            />
          </div>
          <div className="min-w-0">
            <Input
              label="شناسه یکتای انگلیسی (Slug)"
              placeholder="sina-law-firm"
              dir="ltr"
              className="text-end font-mono"
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              error={errors.slug}
              hint="فقط حروف کوچک انگلیسی، عدد و خط تیره"
            />
          </div>
          <div className="min-w-0">
            <Select
              label="ساختار حقوقی"
              value={firmType}
              onChange={(e) =>
                setFirmType(e.target.value as 'LAW_FIRM' | 'SOLO_PRACTICE' | 'LEGAL_INSTITUTE')
              }
              options={[
                { value: 'LAW_FIRM', label: 'موسسه حقوقی چندوکیله' },
                { value: 'SOLO_PRACTICE', label: 'دفتر وکالت مستقل (تک‌وکیل)' },
                { value: 'LEGAL_INSTITUTE', label: 'نهاد / مرکز حقوقی' },
              ]}
            />
          </div>
          <div className="min-w-0">
            <Select
              label="واحد پولی رسمی موسسه"
              value={currencyUnit}
              onChange={(e) => setCurrencyUnit(e.target.value as CurrencyUnit)}
              options={[
                { value: 'IRT', label: 'تومان (IRT) — یکپارچه در کل موسسه' },
                { value: 'IRR', label: 'ریال (IRR) — یکپارچه در کل موسسه' },
              ]}
              hint="برای جلوگیری از خطای مالی، ریال و تومان با هم ترکیب نمی‌شوند."
            />
          </div>
          <div className="md:col-span-2 flex justify-end">
            <Button type="submit" loading={submitting}>
              ایجاد موسسه و شروع کار
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
