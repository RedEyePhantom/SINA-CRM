import React, { useState } from 'react';
import { Shield, Trash2, UserPlus, Users } from 'lucide-react';
import {
  ASSIGNABLE_FIRM_ROLES,
  createInvitationSchema,
  getRolePermissions,
  hasPermission,
  ROLE_LABELS_FA,
  SYSTEM_ROLES,
  type AssignableFirmRole,
  type SystemRole,
} from '../../../shared/auth/roles.ts';
import { formatJalaliDateTime } from '../../../shared/localization/jalali.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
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

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createInvitationSchema.safeParse({
      inviteeEmail: inviteEmail,
      role: inviteRole,
    });
    if (!parsed.success) {
      setInviteError(parsed.error.issues[0]?.message ?? 'اطلاعات دعوت‌نامه معتبر نیست.');
      return;
    }
    setInviteError(undefined);
    setSending(true);
    try {
      await sendFirmInvitation(activeFirm, user.uid, parsed.data);
      notify({
        tone: 'success',
        title: 'دعوت‌نامه ثبت شد',
        description: `کاربر با ایمیل ${parsed.data.inviteeEmail} پس از ورود می‌تواند دعوت را بپذیرد.`,
      });
      setInviteEmail('');
    } catch {
      notify({
        tone: 'error',
        title: 'خطا در ارسال دعوت‌نامه',
        description: 'سطح دسترسی مدیریت اعضا در سرور تایید نشد.',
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
        title: 'سطح دسترسی عضو به‌روزرسانی شد',
      });
      setEditingMember(null);
    } catch {
      notify({
        tone: 'error',
        title: 'خطا در ویرایش دسترسی',
        description: 'تغییر وضعیت مالک موسسه یا عملیات غیرمجاز مسدود شد.',
      });
    } finally {
      setSavingMember(false);
    }
  };

  const memberColumns: ColumnDef<FirmMembershipDoc>[] = [
    {
      key: 'name',
      header: 'عضو',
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
      header: 'نقش‌ها',
      render: (m) => (
        <span className="text-xs">
          {m.roles.map((r) => ROLE_LABELS_FA[r] ?? r).join('، ')}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'وضعیت',
      render: (m) => (
        <StatusBadge
          tone={m.status === 'ACTIVE' ? 'success' : 'danger'}
          label={m.status === 'ACTIVE' ? 'فعال' : 'معلق'}
        />
      ),
    },
    {
      key: 'joined',
      header: 'تاریخ عضویت',
      render: (m) =>
        m.joinedAt ? (
          <span className="text-xs tabular-nums">{formatJalaliDateTime(m.joinedAt.toDate())}</span>
        ) : (
          '—'
        ),
    },
    {
      key: 'actions',
      header: 'عملیات',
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
            تنظیم نقش
          </Button>
        ) : (
          <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">—</span>
        ),
    },
  ];

  const inviteColumns: ColumnDef<InvitationDoc>[] = [
    {
      key: 'email',
      header: 'ایمیل دعوت‌شده',
      render: (inv) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs">{inv.inviteeEmail}</span>
          <TestDataBadge id={inv.invitationId} />
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'نقش پیشنهادی',
      render: (inv) => (
        <span className="text-xs">
          {inv.roles.map((r) => ROLE_LABELS_FA[r] ?? r).join('، ')}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'وضعیت',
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
              ? 'پذیرفته‌شده'
              : inv.status === 'REVOKED'
                ? 'لغوشده'
                : 'در انتظار تایید'
          }
        />
      ),
    },
    {
      key: 'actions',
      header: 'اقدام',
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
                    notify({ tone: 'info', title: 'دعوت‌نامه لغو شد' });
                  });
                }}
              >
                لغو دعوت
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
                  subtitle: inv.roles.map((r) => ROLE_LABELS_FA[r] ?? r).join('، '),
                  record: inv as unknown as Record<string, unknown>,
                })
              }
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />}
              aria-label={`حذف دعوت‌نامه ${inv.inviteeEmail}`}
            >
              حذف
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
              مدیریت تیم، نقش‌ها و دعوت‌نامه‌های موسسه «{activeFirm.name}»
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              نقش فعلی شما: {activeMembership.roles.map((r) => ROLE_LABELS_FA[r] ?? r).join('، ')}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowMatrix((prev) => !prev)}
          icon={<Shield className="h-4 w-4" aria-hidden="true" />}
        >
          {showMatrix ? 'بستن ماتریس مجوزها' : 'مشاهده ماتریس نقش‌ها'}
        </Button>
      </div>

      {showMatrix && (
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-3">
            نقش‌های پایه و مجوزهای کنترل‌شده در سامانه
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {SYSTEM_ROLES.map((role) => (
              <div
                key={role}
                className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3.5 text-xs min-w-0"
              >
                <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {ROLE_LABELS_FA[role]}
                </p>
                <p className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  {role}
                </p>
                <p className="mt-2 text-[#334155] dark:text-[#CBD5E1]">
                  {getRolePermissions(role).join(' · ') || 'محدود'}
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
              دعوت همکار یا موکل جدید
            </h3>
          </div>
          <form onSubmit={(e) => void handleSendInvite(e)} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="min-w-0">
              <Input
                label="ایمیل کاربر دعوت‌شونده"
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
                label="نقش در موسسه"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as AssignableFirmRole)}
                options={ASSIGNABLE_FIRM_ROLES.map((r) => ({
                  value: r,
                  label: ROLE_LABELS_FA[r],
                }))}
              />
            </div>
            <Button type="submit" loading={sending}>
              ارسال دعوت‌نامه
            </Button>
          </form>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
          اعضای ثبت‌شده موسسه
        </h3>
        <DataTable
          columns={memberColumns}
          rows={firmMemberships}
          rowKey={(m) => m.uid}
          emptyTitle="عضوی یافت نشد"
          emptyDescription="در صورت داشتن نقش غیرمالک، صرفاً عضویت اختصاصی خودتان نمایش داده می‌شود."
        />
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
          دعوت‌نامه‌های ارسالی موسسه
        </h3>
        <DataTable
          columns={inviteColumns}
          rows={firmInvitations}
          rowKey={(inv) => inv.invitationId}
          emptyTitle="دعوت‌نامه‌ای ثبت نشده است"
          emptyDescription="دعوت‌نامه‌های ارسالی به همکاران و موکلین در این جدول نمایش داده می‌شوند."
        />
      </section>

      <Dialog
        open={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={`تنظیم دسترسی: ${editingMember?.memberDisplayName ?? ''}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditingMember(null)}>
              انصراف
            </Button>
            <Button loading={savingMember} onClick={() => void handleSaveMember()}>
              ذخیره تغییرات
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Select
            label="نقش جدید"
            value={nextRole}
            onChange={(e) => setNextRole(e.target.value as SystemRole)}
            options={ASSIGNABLE_FIRM_ROLES.map((r) => ({
              value: r,
              label: ROLE_LABELS_FA[r],
            }))}
          />
          <Select
            label="وضعیت عضویت"
            value={nextStatus}
            onChange={(e) => setNextStatus(e.target.value as 'ACTIVE' | 'SUSPENDED')}
            options={[
              { value: 'ACTIVE', label: 'فعال (مجاز به دسترسی)' },
              { value: 'SUSPENDED', label: 'معلق (قطع فوری دسترسی)' },
            ]}
          />
        </div>
      </Dialog>
      {DeleteConfirmModal}
    </div>
  );
}
