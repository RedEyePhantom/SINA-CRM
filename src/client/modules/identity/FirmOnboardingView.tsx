import React, { useState } from 'react';
import { Building2, CheckCircle2, Mail } from 'lucide-react';
import { createFirmSchema, getRoleLabel } from '../../../shared/auth/roles.ts';
import type { CurrencyUnit } from '../../../shared/localization/currency.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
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
  const { locale, t, formatDigits } = useI18n();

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

  const displayName = profile?.displayName ?? user.displayName ?? t('onboarding.defaultOwnerName');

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
        nextErrors[key] = localizeValidationMessage(issue.message, locale);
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
        title: t('onboarding.firmCreatedTitle'),
        description: t('onboarding.firmCreatedDesc', { name: parsed.data.name }),
      });
      setName('');
      setSlug('');
      onCompleted?.();
    } catch {
      notify({
        tone: 'error',
        title: t('onboarding.firmCreateErrorTitle'),
        description: t('onboarding.firmCreateErrorDesc'),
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
        title: t('onboarding.inviteAcceptedTitle'),
        description: t('onboarding.inviteAcceptedDesc', { firm: invite.firmName }),
      });
      onCompleted?.();
    } catch {
      notify({
        tone: 'error',
        title: t('onboarding.inviteErrorTitle'),
        description: t('onboarding.inviteErrorDesc'),
      });
    } finally {
      setAcceptingId(null);
    }
  };

  const separator = t('common.listSeparator');

  return (
    <div className="flex flex-col gap-6 max-w-4xl mx-auto">
      {pendingInvitations.length > 0 && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <Mail className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('onboarding.pendingInvitesTitle')}
              </h2>
            </div>
            <StatusBadge
              tone="info"
              label={t('onboarding.pendingInvitesCount', {
                count: formatDigits(pendingInvitations.length),
              })}
            />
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
                    {t('onboarding.proposedRole')}{' '}
                    {invite.roles.map((r) => getRoleLabel(r, locale)).join(separator)}
                  </p>
                </div>
                <Button
                  size="sm"
                  loading={acceptingId === invite.invitationId}
                  onClick={() => void handleAcceptInvite(invite)}
                  icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                >
                  {t('onboarding.acceptInviteBtn')}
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
              {t('onboarding.createFirmTitle')}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {t('onboarding.createFirmDesc')}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleCreateFirm(e)} className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="min-w-0">
            <Input
              label={t('onboarding.firmNameLabel')}
              placeholder={t('onboarding.firmNamePlaceholder')}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={errors.name}
            />
          </div>
          <div className="min-w-0">
            <Input
              label={t('onboarding.slugLabel')}
              placeholder="sina-law-firm"
              dir="ltr"
              className="text-end font-mono"
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              error={errors.slug}
              hint={t('onboarding.slugHint')}
            />
          </div>
          <div className="min-w-0">
            <Select
              label={t('onboarding.firmTypeLabel')}
              value={firmType}
              onChange={(e) =>
                setFirmType(e.target.value as 'LAW_FIRM' | 'SOLO_PRACTICE' | 'LEGAL_INSTITUTE')
              }
              options={[
                { value: 'LAW_FIRM', label: t('onboarding.firmTypeLawFirm') },
                { value: 'SOLO_PRACTICE', label: t('onboarding.firmTypeSolo') },
                { value: 'LEGAL_INSTITUTE', label: t('onboarding.firmTypeInstitute') },
              ]}
            />
          </div>
          <div className="min-w-0">
            <Select
              label={t('onboarding.currencyLabel')}
              value={currencyUnit}
              onChange={(e) => setCurrencyUnit(e.target.value as CurrencyUnit)}
              options={[
                { value: 'IRT', label: t('onboarding.currencyIrtHint') },
                { value: 'IRR', label: t('onboarding.currencyIrrHint') },
              ]}
              hint={t('onboarding.currencyLockHint')}
            />
          </div>
          <div className="md:col-span-2 flex justify-end">
            <Button type="submit" loading={submitting}>
              {t('onboarding.submitCreateFirm')}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
