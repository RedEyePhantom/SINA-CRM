import React, { useState } from 'react';
import { Shield, Trash2, UserPlus, Users } from 'lucide-react';
import {
  ASSIGNABLE_FIRM_ROLES,
  createInvitationSchema,
  getRoleLabel,
  getRolePermissions,
  hasPermission,
  SYSTEM_ROLES,
  type AssignableFirmRole,
  type SystemRole,
} from '../../../shared/auth/roles.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import {
  revokeFirmInvitation,
  sendFirmInvitation,
  updateMemberRoleAndStatus,
  type FirmMembershipDoc,
  type InvitationDoc,
} from './identityService.ts';

export function TeamSection() {
  const {
    user,
    activeFirm,
    activeMembership,
    firmMemberships,
    firmInvitations,
  } = useAuth();
  const { notify } = useToast();
  const { locale, t, formatDateTime } = useI18n();
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete();

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<AssignableFirmRole>('LAWYER');
  const [inviteError, setInviteError] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);

  const [editingMember, setEditingMember] = useState<FirmMembershipDoc | null>(null);
  const [nextRole, setNextRole] = useState<SystemRole>('LAWYER');
  const [nextStatus, setNextStatus] = useState<'ACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [savingMember, setSavingMember] = useState(false);
  const [showMatrix, setShowMatrix] = useState(false);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const canManageTeam = hasPermission(activeMembership.roles, 'firm.members.manage');
  const separator = t('common.listSeparator');

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createInvitationSchema.safeParse({
      inviteeEmail: inviteEmail,
      role: inviteRole,
    });
    if (!parsed.success) {
      setInviteError(
        parsed.error.issues[0]?.message
          ? localizeValidationMessage(parsed.error.issues[0].message, locale)
          : t('team.invalidInvite'),
      );
      return;
    }
    setInviteError(undefined);
    setSending(true);
    try {
      await sendFirmInvitation(activeFirm, user.uid, parsed.data);
      notify({
        tone: 'success',
        title: t('team.inviteSentTitle'),
        description: t('team.inviteSentDesc', { email: parsed.data.inviteeEmail }),
      });
      setInviteEmail('');
    } catch {
      notify({
        tone: 'error',
        title: t('team.inviteErrorTitle'),
        description: t('team.inviteErrorDesc'),
      });
    } finally {
      setSending(false);
    }
  };

  const handleSaveMember = async () => {
    if (!editingMember) return;
    setSavingMember(true);
    try {
      const targetRoles: SystemRole[] =
        editingMember.uid === activeFirm.ownerUid ? ['FIRM_OWNER'] : [nextRole];
      await updateMemberRoleAndStatus(
        activeFirm,
        user.uid,
        editingMember.uid,
        targetRoles,
        nextStatus,
      );
      notify({
        tone: 'success',
        title: t('team.memberUpdatedTitle'),
      });
      setEditingMember(null);
    } catch {
      notify({
        tone: 'error',
        title: t('team.memberUpdateErrorTitle'),
        description: t('team.memberUpdateErrorDesc'),
      });
    } finally {
      setSavingMember(false);
    }
  };

  const memberColumns: ColumnDef<FirmMembershipDoc>[] = [
    {
      key: 'name',
      header: t('team.colMember'),
      sortValue: (m) => m.memberDisplayName,
      render: (m) => (
        <div>
          <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{m.memberDisplayName}</p>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] font-mono">{m.memberEmail}</p>
        </div>
      ),
    },
    {
      key: 'roles',
      header: t('team.colRoles'),
      render: (m) => (
        <span className="text-xs">
          {m.roles.map((r) => getRoleLabel(r, locale)).join(separator)}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('team.colStatus'),
      render: (m) => (
        <StatusBadge
          tone={m.status === 'ACTIVE' ? 'success' : 'danger'}
          label={m.status === 'ACTIVE' ? t('team.statusActive') : t('team.statusSuspended')}
        />
      ),
    },
    {
      key: 'joined',
      header: t('team.colJoined'),
      render: (m) =>
        m.joinedAt ? (
          <span className="text-xs tabular-nums">{formatDateTime(m.joinedAt.toDate())}</span>
        ) : (
          '—'
        ),
    },
    {
      key: 'actions',
      header: t('team.colActions'),
      align: 'end',
      render: (m) =>
        canManageTeam && m.uid !== activeFirm.ownerUid ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setEditingMember(m);
              setNextRole(m.roles[0] ?? 'LAWYER');
              setNextStatus(m.status);
            }}
          >
            {t('team.editRoleBtn')}
          </Button>
        ) : (
          <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">—</span>
        ),
    },
  ];

  const inviteColumns: ColumnDef<InvitationDoc>[] = [
    {
      key: 'email',
      header: t('team.colInvitedEmail'),
      render: (inv) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs">{inv.inviteeEmail}</span>
          <TestDataBadge id={inv.invitationId} />
        </div>
      ),
    },
    {
      key: 'roles',
      header: t('team.colProposedRole'),
      render: (inv) => (
        <span className="text-xs">
          {inv.roles.map((r) => getRoleLabel(r, locale)).join(separator)}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('team.colStatus'),
      render: (inv) => (
        <StatusBadge
          tone={
            inv.status === 'ACCEPTED'
              ? 'success'
              : inv.status === 'REVOKED'
                ? 'danger'
                : 'warning'
          }
          label={
            inv.status === 'ACCEPTED'
              ? t('team.inviteAccepted')
              : inv.status === 'REVOKED'
                ? t('team.inviteRevoked')
                : t('team.invitePending')
          }
        />
      ),
    },
    {
      key: 'actions',
      header: t('team.colAction'),
      align: 'end',
      render: (inv) =>
        canManageTeam && inv.status !== 'ACCEPTED' ? (
          <div className="inline-flex items-center gap-2">
            {inv.status === 'PENDING' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void revokeFirmInvitation(activeFirm, user.uid, inv.invitationId).then(() => {
                    notify({ tone: 'info', title: t('team.inviteRevokedToast') });
                  });
                }}
              >
                {t('team.revokeInviteBtn')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                requestDelete({
                  resourceType: 'INVITATION',
                  collectionPath: 'invitations',
                  docId: inv.invitationId,
                  title: inv.inviteeEmail,
                  subtitle: inv.roles.map((r) => getRoleLabel(r, locale)).join(separator),
                  record: inv as unknown as Record<string, unknown>,
                })
              }
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />}
              aria-label={t('team.deleteInviteAria', { email: inv.inviteeEmail })}
            >
              {t('common.delete')}
            </Button>
          </div>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Users className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('team.headerTitle', { firm: activeFirm.name })}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {t('team.currentRoleLabel')}{' '}
              {activeMembership.roles.map((r) => getRoleLabel(r, locale)).join(separator)}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowMatrix((prev) => !prev)}
          icon={<Shield className="h-4 w-4" aria-hidden="true" />}
        >
          {showMatrix ? t('team.closeMatrixBtn') : t('team.openMatrixBtn')}
        </Button>
      </div>

      {showMatrix && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-3">
            {t('team.matrixTitle')}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {SYSTEM_ROLES.map((role) => (
              <div
                key={role}
                className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3.5 text-xs min-w-0"
              >
                <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {getRoleLabel(role, locale)}
                </p>
                <p className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  {role}
                </p>
                <p className="mt-2 text-[#334155] dark:text-[#CBD5E1]">
                  {getRolePermissions(role).join(' · ') || t('team.matrixRestricted')}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {canManageTeam && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
          <div className="flex items-center gap-2 mb-4">
            <UserPlus className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('team.inviteSectionTitle')}
            </h3>
          </div>
          <form onSubmit={(e) => void handleSendInvite(e)} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="min-w-0">
              <Input
                label={t('team.inviteEmailLabel')}
                type="email"
                dir="ltr"
                className="text-end"
                placeholder="colleague@example.com"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                error={inviteError}
              />
            </div>
            <div className="min-w-0">
              <Select
                label={t('team.inviteRoleLabel')}
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as AssignableFirmRole)}
                options={ASSIGNABLE_FIRM_ROLES.map((r) => ({
                  value: r,
                  label: getRoleLabel(r, locale),
                }))}
              />
            </div>
            <Button type="submit" loading={sending}>
              {t('team.sendInviteBtn')}
            </Button>
          </form>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
          {t('team.membersTableTitle')}
        </h3>
        <DataTable
          columns={memberColumns}
          rows={firmMemberships}
          rowKey={(m) => m.uid}
          emptyTitle={t('team.membersEmptyTitle')}
          emptyDescription={t('team.membersEmptyDesc')}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
          {t('team.invitesTableTitle')}
        </h3>
        <DataTable
          columns={inviteColumns}
          rows={firmInvitations}
          rowKey={(inv) => inv.invitationId}
          emptyTitle={t('team.invitesEmptyTitle')}
          emptyDescription={t('team.invitesEmptyDesc')}
        />
      </section>

      <Dialog
        open={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={t('team.editMemberTitle', { name: editingMember?.memberDisplayName ?? '' })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditingMember(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={savingMember} onClick={() => void handleSaveMember()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Select
            label={t('team.newRoleLabel')}
            value={nextRole}
            onChange={(e) => setNextRole(e.target.value as SystemRole)}
            options={ASSIGNABLE_FIRM_ROLES.map((r) => ({
              value: r,
              label: getRoleLabel(r, locale),
            }))}
          />
          <Select
            label={t('team.membershipStatusLabel')}
            value={nextStatus}
            onChange={(e) => setNextStatus(e.target.value as 'ACTIVE' | 'SUSPENDED')}
            options={[
              { value: 'ACTIVE', label: t('team.membershipActiveOpt') },
              { value: 'SUSPENDED', label: t('team.membershipSuspendedOpt') },
            ]}
          />
        </div>
      </Dialog>
      {DeleteConfirmModal}
    </div>
  );
}
