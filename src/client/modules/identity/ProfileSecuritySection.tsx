import React, { useEffect, useState } from 'react';
import { Laptop, ShieldCheck, UserCog } from 'lucide-react';
import { updateProfileSchema } from '../../../shared/auth/roles.ts';
import { formatJalaliDateTime } from '../../../shared/localization/jalali.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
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
  } = useAuth();
  const { notify } = useToast();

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
        nextErrors[key] = issue.message;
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
        title: 'مشخصات حساب کاربری ذخیره شد',
        description: 'اطلاعات هویتی خصوصی در مجموعه مجزای مالک ذخیره شد.',
      });
    } catch {
      notify({
        tone: 'error',
        title: 'خطا در به‌روزرسانی پروفایل',
      });
    } finally {
      setSaving(false);
    }
  };

  const sessionColumns: ColumnDef<UserSessionDoc>[] = [
    {
      key: 'device',
      header: 'دستگاه / مرورگر',
      render: (s) => (
        <div className="flex items-center gap-2">
          <span className="font-medium">{s.deviceLabel}</span>
          {s.sessionId === currentSessionId && (
            <StatusBadge tone="info" label="نشست فعلی" />
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'وضعیت',
      render: (s) => (
        <StatusBadge
          tone={s.status === 'ACTIVE' ? 'success' : 'neutral'}
          label={s.status === 'ACTIVE' ? 'فعال' : 'لغوشده'}
        />
      ),
    },
    {
      key: 'lastActive',
      header: 'آخرین فعالیت',
      render: (s) =>
        s.lastActiveAt ? (
          <span className="text-xs tabular-nums">{formatJalaliDateTime(s.lastActiveAt.toDate())}</span>
        ) : (
          'در حال ثبت'
        ),
    },
    {
      key: 'actions',
      header: 'اقدام',
      align: 'end',
      render: (s) =>
        s.status === 'ACTIVE' ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const revokePromise =
                s.sessionId === currentSessionId
                  ? Promise.allSettled([
                      revokeServerSession(user, 'CURRENT_TOKEN'),
                      revokeSession(user.uid, s.sessionId),
                    ])
                  : revokeSession(user.uid, s.sessionId);
              void Promise.resolve(revokePromise).then(() => {
                notify({ tone: 'info', title: 'نشست انتخابی لغو شد' });
              });
            }}
          >
            لغو نشست
          </Button>
        ) : (
          '—'
        ),
    },
  ];

  const auditColumns: ColumnDef<AuditLogDoc>[] = [
    {
      key: 'time',
      header: 'زمان',
      render: (l) =>
        l.createdAt ? (
          <span className="text-xs tabular-nums">{formatJalaliDateTime(l.createdAt.toDate())}</span>
        ) : (
          '—'
        ),
    },
    {
      key: 'action',
      header: 'رویداد',
      render: (l) => <span className="font-mono text-xs">{l.action}</span>,
    },
    {
      key: 'summary',
      header: 'شرح',
      render: (l) => <span className="text-xs">{l.summary}</span>,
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
                پروفایل کاربری و اطلاعات هویتی خصوصی
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                ایمیل تاییدشده: <span className="font-mono">{user.email}</span>
              </p>
            </div>
          </div>
          {serverSession?.verified && (
            <div className="inline-flex items-center gap-1.5 text-xs text-[#14533C] dark:text-[#6EE7B7]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>توکن توسط سرور تایید شده است</span>
            </div>
          )}
        </div>

        <form onSubmit={(e) => void handleSaveProfile(e)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="min-w-0">
            <Input
              label="نام و نام خانوادگی نمایشی"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              error={errors.displayName}
            />
          </div>
          <div className="min-w-0">
            <Select
              label="محیط کار پیش‌فرض"
              value={workspacePreference}
              onChange={(e) => setWorkspacePreference(e.target.value as 'LAWYER' | 'CLIENT')}
              options={[
                { value: 'LAWYER', label: 'میز کار وکیل و موسسه' },
                { value: 'CLIENT', label: 'پورتال موکل' },
              ]}
            />
          </div>
          <div className="min-w-0">
            <Input
              label="شماره موبایل (محرمانه)"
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
              label="کد ملی (اختیاری - با کنترل رقم کنترلی)"
              placeholder="۰۰۷۹۴۲۱۷۹۲"
              dir="ltr"
              className="text-end font-mono tabular-nums"
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value)}
              error={errors.nationalId}
              hint="کد ملی صرفاً برای احراز داده‌های هویتی است و شناسه عمومی پرونده نیست."
            />
          </div>
          <div className="md:col-span-2 flex justify-end">
            <Button type="submit" loading={saving}>
              ذخیره پروفایل و اطلاعات خصوصی
            </Button>
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Laptop className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              نشست‌ها و دستگاه‌های متصل
            </h3>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void revokeServerSession(user, 'ALL_SESSIONS')
                .then(() => {
                  notify({
                    tone: 'warning',
                    title: 'تمام نشست‌های API کاربر در سرور لغو شد',
                    description: 'برای ادامه درخواست‌های سرور، ورود مجدد لازم خواهد بود.',
                  });
                })
                .catch(() => {
                  notify({ tone: 'error', title: 'خطا در لغو نشست‌های سرور' });
                });
            }}
          >
            لغو تمام نشست‌های سرور
          </Button>
        </div>
        <DataTable
          columns={sessionColumns}
          rows={sessions}
          rowKey={(s) => s.sessionId}
          emptyTitle="نشستی ثبت نشده است"
          emptyDescription="تاریخچه ورود و نشست‌های فعال شما در اینجا نمایش داده می‌شود."
        />
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
          تاریخچه امنیتی حساب شخصی
        </h3>
        <DataTable
          columns={auditColumns}
          rows={personalAuditLogs}
          rowKey={(l) => l.logId}
          emptyTitle="رویدادی ثبت نشده است"
          emptyDescription="تاریخچه ورود و تغییرات پروفایل در این جدول ثبت می‌شود."
        />
      </section>
    </div>
  );
}
