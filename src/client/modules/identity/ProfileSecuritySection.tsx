import React, { useEffect, useState } from 'react';
import { Laptop, ShieldCheck, UserCog } from 'lucide-react';
import { updateProfileSchema } from '../../../shared/auth/roles.ts';
import {
  formatAuditSummaryForLocale,
  formatDeviceLabelForLocale,
} from '../../../shared/localization/formatPersistedText.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import {
  revokeServerSession,
  revokeSession,
  updateUserProfileAndPii,
  type AuditLogDoc,
  type UserSessionDoc,
} from './identityService.ts';

export function ProfileSecuritySection() {
  const {
    user,
    serverSession,
    profile,
    privateInfo,
    sessions,
    currentSessionId,
    personalAuditLogs,
    markCurrentSessionRevoked,
  } = useAuth();
  const { notify } = useToast();
  const { locale, t, formatDateTime } = useI18n();

  const [displayName, setDisplayName] = useState('');
  const [workspacePreference, setWorkspacePreference] = useState<'LAWYER' | 'CLIENT'>('LAWYER');
  const [mobile, setMobile] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setWorkspacePreference(profile.workspacePreference);
    }
    if (privateInfo) {
      setMobile(privateInfo.mobile ?? '');
      setNationalId(privateInfo.nationalId ?? '');
    }
  }, [profile, privateInfo]);

  if (!user) {
    return null;
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = updateProfileSchema.safeParse({
      displayName,
      workspacePreference,
      mobile,
      nationalId,
    });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'displayName');
        nextErrors[key] = localizeValidationMessage(issue.message, locale);
      }
      setErrors(nextErrors);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await updateUserProfileAndPii(user.uid, parsed.data);
      notify({
        tone: 'success',
        title: t('profile.savedTitle'),
        description: t('profile.savedDesc'),
      });
    } catch {
      notify({
        tone: 'error',
        title: t('profile.saveErrorTitle'),
      });
    } finally {
      setSaving(false);
    }
  };

  const sessionColumns: ColumnDef<UserSessionDoc>[] = [
    {
      key: 'device',
      header: t('profile.sessionDeviceCol'),
      render: (s) => (
        <div className="flex items-center gap-2">
          <span className="font-medium">{formatDeviceLabelForLocale(s.deviceLabel, locale)}</span>
          {s.sessionId === currentSessionId && (
            <StatusBadge tone="info" label={t('profile.sessionCurrentBadge')} />
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: t('profile.sessionStatusCol'),
      render: (s) => (
        <StatusBadge
          tone={s.status === 'ACTIVE' ? 'success' : 'neutral'}
          label={s.status === 'ACTIVE' ? t('profile.sessionActive') : t('profile.sessionRevoked')}
        />
      ),
    },
    {
      key: 'lastActive',
      header: t('profile.sessionLastActiveCol'),
      render: (s) =>
        s.lastActiveAt ? (
          <span className="text-xs tabular-nums">{formatDateTime(s.lastActiveAt.toDate())}</span>
        ) : (
          t('settings.recording')
        ),
    },
    {
      key: 'actions',
      header: t('profile.sessionActionCol'),
      align: 'end',
      render: (s) =>
        s.status === 'ACTIVE' ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const revokePromise =
                s.sessionId === currentSessionId
                  ? (() => {
                      markCurrentSessionRevoked();
                      return Promise.allSettled([
                        revokeServerSession(user, 'CURRENT_TOKEN'),
                        revokeSession(user.uid, s.sessionId),
                      ]);
                    })()
                  : revokeSession(user.uid, s.sessionId);
              void Promise.resolve(revokePromise).then(() => {
                notify({ tone: 'info', title: t('profile.sessionRevokedToast') });
              });
            }}
          >
            {t('profile.sessionRevokeBtn')}
          </Button>
        ) : (
          '—'
        ),
    },
  ];

  const auditColumns: ColumnDef<AuditLogDoc>[] = [
    {
      key: 'time',
      header: t('profile.auditTimeCol'),
      render: (l) =>
        l.createdAt ? (
          <span className="text-xs tabular-nums">{formatDateTime(l.createdAt.toDate())}</span>
        ) : (
          '—'
        ),
    },
    {
      key: 'action',
      header: t('profile.auditEventCol'),
      render: (l) => <span className="font-mono text-xs">{l.action}</span>,
    },
    {
      key: 'summary',
      header: t('settings.auditColSummary'),
      render: (l) => <span className="text-xs">{formatAuditSummaryForLocale(l, locale)}</span>,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserCog className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('profile.sectionTitle')}
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                {t('profile.verifiedEmailLabel')} <span className="font-mono">{user.email}</span>
              </p>
            </div>
          </div>
          {serverSession?.verified && (
            <div className="inline-flex items-center gap-1.5 text-xs text-[#14533C] dark:text-[#6EE7B7]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{t('profile.serverVerifiedBadge')}</span>
            </div>
          )}
        </div>

        <form onSubmit={(e) => void handleSaveProfile(e)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="min-w-0">
            <Input
              label={t('profile.displayNameLabel')}
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              error={errors.displayName}
            />
          </div>
          <div className="min-w-0">
            <Select
              label={t('profile.workspacePrefLabel')}
              value={workspacePreference}
              onChange={(e) => setWorkspacePreference(e.target.value as 'LAWYER' | 'CLIENT')}
              options={[
                { value: 'LAWYER', label: t('profile.workspacePrefLawyer') },
                { value: 'CLIENT', label: t('profile.workspacePrefClient') },
              ]}
            />
          </div>
          <div className="min-w-0">
            <Input
              label={t('profile.mobileLabel')}
              placeholder="09123456789"
              dir="ltr"
              className="text-end font-mono tabular-nums"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              error={errors.mobile}
            />
          </div>
          <div className="min-w-0">
            <Input
              label={t('profile.nationalIdLabel')}
              placeholder="0079421792"
              dir="ltr"
              className="text-end font-mono tabular-nums"
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value)}
              error={errors.nationalId}
              hint={t('profile.nationalIdHint')}
            />
          </div>
          <div className="md:col-span-2 flex justify-end">
            <Button type="submit" loading={saving}>
              {t('profile.saveBtn')}
            </Button>
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Laptop className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('profile.sessionsTitle')}
            </h3>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void revokeServerSession(user, 'ALL_SESSIONS')
                .then(() => {
                  markCurrentSessionRevoked();
                  notify({
                    tone: 'warning',
                    title: t('profile.revokeAllTitle'),
                    description: t('profile.revokeAllDesc'),
                  });
                })
                .catch(() => {
                  notify({ tone: 'error', title: t('profile.revokeAllErr') });
                });
            }}
          >
            {t('profile.revokeAllBtn')}
          </Button>
        </div>
        <DataTable
          columns={sessionColumns}
          rows={sessions}
          rowKey={(s) => s.sessionId}
          emptyTitle={t('profile.sessionsEmptyTitle')}
          emptyDescription={t('profile.sessionsEmptyDesc')}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
          {t('profile.personalAuditTitle')}
        </h3>
        <DataTable
          columns={auditColumns}
          rows={personalAuditLogs}
          rowKey={(l) => l.logId}
          emptyTitle={t('profile.personalAuditEmptyTitle')}
          emptyDescription={t('profile.personalAuditEmptyDesc')}
        />
      </section>
    </div>
  );
}
