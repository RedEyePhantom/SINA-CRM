import React, { useEffect, useState } from 'react';
import {
  Building,
  CalendarOff,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
} from 'lucide-react';
import { hasPermission } from '../../../shared/auth/roles.ts';
import {
  DEFAULT_FIRM_SPECIALTIES,
  departmentSchema,
  holidaySchema,
  practiceConfigSchema,
  WEEKDAY_CODES,
  WEEKDAY_LABELS_FA,
  type WeekdayCode,
} from '../../../shared/crm/crmTypes.ts';
import { formatMoney, getCurrencyLabel } from '../../../shared/localization/currency.ts';
import { toLatinDigits, toPersianDigits } from '../../../shared/localization/jalali.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import {
  createFirmDepartment,
  createFirmHoliday,
  saveFirmPracticeConfig,
  toggleFirmDepartmentStatus,
  type FirmDepartmentDoc,
  type FirmHolidayDoc,
} from './crmService.ts';
import { useFirmCrm } from './useFirmCrm.ts';

export function PracticeSetupSection() {
  const { user, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { practiceConfig, departments, holidays } = useFirmCrm();
  const { matters } = useFirmMatters(null, 'staff');
  const { notify } = useToast();
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete();

  const [specialties, setSpecialties] = useState<string[]>([...DEFAULT_FIRM_SPECIALTIES]);
  const [newSpecialty, setNewSpecialty] = useState('');
  const [startHour, setStartHour] = useState('09:00');
  const [endHour, setEndHour] = useState('17:00');
  const [workingDays, setWorkingDays] = useState<WeekdayCode[]>(['SAT', 'SUN', 'MON', 'TUE', 'WED']);
  const [defaultFee, setDefaultFee] = useState('1500000');
  const [threshold, setThreshold] = useState('65');
  const [savingConfig, setSavingConfig] = useState(false);

  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [addingDept, setAddingDept] = useState(false);

  const [holidayTitle, setHolidayTitle] = useState('');
  const [holidayJalali, setHolidayJalali] = useState('1405/01/01');
  const [holidayGregorian, setHolidayGregorian] = useState('2026-03-21');
  const [holidayRecurring, setHolidayRecurring] = useState(true);
  const [addingHoliday, setAddingHoliday] = useState(false);

  useEffect(() => {
    if (practiceConfig) {
      setSpecialties(practiceConfig.specialties);
      setStartHour(practiceConfig.startHour);
      setEndHour(practiceConfig.endHour);
      setWorkingDays(practiceConfig.workingDays);
      setDefaultFee(String(practiceConfig.defaultConsultationFee));
      setThreshold(String(practiceConfig.conflictMatchThreshold));
    }
  }, [practiceConfig]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const canManage = hasPermission(activeMembership.roles, 'firm.settings.manage');

  const checklistItems = [
    { label: 'هویت و واحد پولی موسسه', done: Boolean(activeFirm.name && activeFirm.currencyUnit) },
    { label: 'دپارتمان‌های تخصصی', done: departments.some((d) => d.status === 'ACTIVE') },
    { label: 'ساعات کاری، حق‌المشاوره و تخصص‌ها', done: Boolean(practiceConfig) },
    { label: 'تقویم تعطیلات رسمی جلالی', done: holidays.length > 0 },
  ];
  const completedSteps = checklistItems.filter((c) => c.done).length;

  const toggleDay = (day: WeekdayCode) => {
    if (!canManage) return;
    setWorkingDays((prev) =>
      prev.includes(day) ? (prev.length > 1 ? prev.filter((d) => d !== day) : prev) : [...prev, day],
    );
  };

  const handleAddSpecialty = () => {
    const trimmed = newSpecialty.trim();
    if (trimmed.length < 2 || specialties.includes(trimmed) || specialties.length >= 25) return;
    setSpecialties((prev) => [...prev, trimmed]);
    setNewSpecialty('');
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = practiceConfigSchema.safeParse({
      specialties,
      startHour,
      endHour,
      workingDays,
      defaultConsultationFee: Number(toLatinDigits(defaultFee) || 0),
      conflictMatchThreshold: Number(threshold || 65),
    });

    if (!parsed.success) {
      notify({
        tone: 'error',
        title: 'خطا در پیکربندی عملیاتی',
        description: parsed.error.issues[0]?.message ?? 'ورودی‌ها را بررسی کنید.',
      });
      return;
    }

    setSavingConfig(true);
    try {
      await saveFirmPracticeConfig(
        activeFirm,
        firmMemberships,
        user.uid,
        Boolean(practiceConfig),
        {
          ...parsed.data,
          onboardingCompleted: departments.length > 0,
        },
      );
      notify({ tone: 'success', title: 'پیکربندی تخصصی و عملیاتی موسسه ذخیره شد' });
    } catch {
      notify({ tone: 'error', title: 'خطا در ذخیره پیکربندی عملیاتی' });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = departmentSchema.safeParse({ name: deptName, code: deptCode });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: 'خطای فرم دپارتمان',
        description: parsed.error.issues[0]?.message,
      });
      return;
    }
    setAddingDept(true);
    try {
      await createFirmDepartment(activeFirm, firmMemberships, user.uid, parsed.data);
      setDeptName('');
      setDeptCode('');
      notify({ tone: 'success', title: 'دپارتمان جدید اضافه شد' });
    } catch {
      notify({ tone: 'error', title: 'خطا در ثبت دپارتمان' });
    } finally {
      setAddingDept(false);
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = holidaySchema.safeParse({
      title: holidayTitle,
      jalaliDate: toLatinDigits(holidayJalali).trim(),
      gregorianDate: holidayGregorian,
      isRecurringAnnual: holidayRecurring,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: 'خطای فرم تعطیلات',
        description: parsed.error.issues[0]?.message,
      });
      return;
    }
    setAddingHoliday(true);
    try {
      await createFirmHoliday(activeFirm, firmMemberships, user.uid, parsed.data);
      setHolidayTitle('');
      notify({ tone: 'success', title: 'تعطیل رسمی در تقویم موسسه ثبت شد' });
    } catch {
      notify({ tone: 'error', title: 'خطا در ثبت تعطیلات' });
    } finally {
      setAddingHoliday(false);
    }
  };

  const deptColumns: ColumnDef<FirmDepartmentDoc>[] = [
    {
      key: 'name',
      header: 'عنوان دپارتمان',
      render: (d) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{d.name}</span>
          <TestDataBadge id={d.departmentId} />
        </div>
      ),
    },
    { key: 'code', header: 'کد یکتا', render: (d) => <span className="font-mono text-xs">{d.code}</span> },
    {
      key: 'status',
      header: 'وضعیت',
      render: (d) => (
        <StatusBadge tone={d.status === 'ACTIVE' ? 'success' : 'neutral'} label={d.status === 'ACTIVE' ? 'فعال' : 'بایگانی'} />
      ),
    },
    {
      key: 'actions',
      header: 'اقدام',
      align: 'end',
      render: (d) =>
        canManage ? (
          <div className="inline-flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void toggleFirmDepartmentStatus(activeFirm, user.uid, d)}
            >
              {d.status === 'ACTIVE' ? 'بایگانی' : 'فعال‌سازی'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                requestDelete({
                  resourceType: 'DEPARTMENT',
                  collectionPath: `firms/${activeFirm.firmId}/departments`,
                  docId: d.departmentId,
                  title: d.name,
                  subtitle: `کد: ${d.code}`,
                  record: d as unknown as Record<string, unknown>,
                  dependencyContext: { matters },
                })
              }
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />}
              aria-label={`حذف دپارتمان ${d.name}`}
            >
              حذف
            </Button>
          </div>
        ) : (
          '—'
        ),
    },
  ];

  const holidayColumns: ColumnDef<FirmHolidayDoc>[] = [
    {
      key: 'title',
      header: 'مناسبت / عنوان',
      render: (h) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{h.title}</span>
          <TestDataBadge id={h.holidayId} />
        </div>
      ),
    },
    { key: 'jalali', header: 'تاریخ جلالی', render: (h) => <span className="font-mono text-xs tabular-nums">{toPersianDigits(h.jalaliDate)}</span> },
    { key: 'gregorian', header: 'معادل میلادی', render: (h) => <span className="font-mono text-xs tabular-nums">{h.gregorianDate}</span> },
    {
      key: 'recurring',
      header: 'تکرار',
      render: (h) => <StatusBadge tone={h.isRecurringAnnual ? 'info' : 'neutral'} label={h.isRecurringAnnual ? 'سالانه' : 'مقطعی'} />,
    },
    {
      key: 'actions',
      header: 'حذف',
      align: 'end',
      render: (h) =>
        canManage ? (
          <button
            type="button"
            aria-label={`حذف ${h.title}`}
            onClick={() =>
              requestDelete({
                resourceType: 'HOLIDAY',
                collectionPath: `firms/${activeFirm.firmId}/holidays`,
                docId: h.holidayId,
                title: h.title,
                subtitle: toPersianDigits(h.jalaliDate),
                record: h as unknown as Record<string, unknown>,
              })
            }
            className="text-[#991B1B] dark:text-[#FCA5A5] hover:underline inline-flex items-center gap-1 text-xs cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            حذف
          </button>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Guided Setup Progress Banner */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              راهنمای راه‌اندازی گام‌به‌گام موسسه ({toPersianDigits(completedSteps)} از ۴ تکمیل)
            </h3>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              پیش از پذیرش موکل و زمان‌بندی مشاوره، دپارتمان‌ها، ساعات کاری، تعرفه و حساسیت تعارض منافع را تنظیم کنید.
            </p>
          </div>
          <StatusBadge
            tone={completedSteps === 4 ? 'success' : 'info'}
            label={completedSteps === 4 ? 'آماده بهره‌برداری کامل' : 'در حال تکمیل راه‌اندازی'}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] overflow-hidden">
          {checklistItems.map((item) => (
            <div
              key={item.label}
              className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs min-w-0"
            >
              <CheckCircle2
                className={`h-4 w-4 shrink-0 ${
                  item.done ? 'text-[#14533C] dark:text-[#6EE7B7]' : 'text-[#94A3B8] dark:text-[#64748B]'
                }`}
                aria-hidden="true"
              />
              <span className="text-[#334155] dark:text-[#CBD5E1]">{item.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Practice Configuration: Working hours, Fee, Specialties, Conflict Threshold */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6">
        <div className="flex items-center gap-2 mb-5">
          <Clock className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            ساعات کاری، تخصص‌ها و حساسیت پایش تعارض منافع
          </h3>
        </div>

        <form onSubmit={(e) => void handleSaveConfig(e)} className="flex flex-col gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="min-w-0">
              <Input
                label="شروع ساعت کاری"
                type="time"
                dir="ltr"
                className="text-end font-mono"
                disabled={!canManage}
                value={startHour}
                onChange={(e) => setStartHour(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Input
                label="پایان ساعت کاری"
                type="time"
                dir="ltr"
                className="text-end font-mono"
                disabled={!canManage}
                value={endHour}
                onChange={(e) => setEndHour(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Input
                label={`حق‌المشاوره پیش‌فرض (${getCurrencyLabel(activeFirm.currencyUnit)})`}
                type="number"
                dir="ltr"
                className="text-end font-mono tabular-nums"
                disabled={!canManage}
                value={defaultFee}
                onChange={(e) => setDefaultFee(e.target.value)}
                hint={`نمایش: ${formatMoney(Number(defaultFee || 0), activeFirm.currencyUnit)}`}
              />
            </div>
            <div className="min-w-0">
              <Select
                label="آستانه تشابه اسمی تعارض منافع"
                disabled={!canManage}
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                options={[
                  { value: '55', label: '۵۵٪ (حساسیت بالا - هشدار بیشتر)' },
                  { value: '65', label: '۶۵٪ (استاندارد پیشنهادی)' },
                  { value: '75', label: '۷۵٪ (متوسط)' },
                  { value: '85', label: '۸۵٪ (سخت‌گیرانه نزدیک به دقیق)' },
                ]}
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-2">
              روزهای کاری هفته موسسه
            </p>
            <div className="flex flex-wrap gap-2">
              {WEEKDAY_CODES.map((code) => {
                const active = workingDays.includes(code);
                return (
                  <button
                    key={code}
                    type="button"
                    disabled={!canManage}
                    onClick={() => toggleDay(code)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F172A] text-[#FDFCF9] border-[#0F172A] dark:bg-[#D1AA63] dark:text-[#090E17] dark:border-[#D1AA63]'
                        : 'bg-[#F7F4EC] dark:bg-[#0D1420] text-[#475569] dark:text-[#CBD5E1] border-[#DFD9CB] dark:border-[#222E42] hover:border-[#8C6623]'
                    }`}
                  >
                    {WEEKDAY_LABELS_FA[code]}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-2">
              حوزه‌های تخصصی فعال ({toPersianDigits(specialties.length)})
            </p>
            <div className="flex flex-wrap gap-2 mb-3">
              {specialties.map((spec) => (
                <span
                  key={spec}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] px-2.5 py-1 text-xs text-[#0F172A] dark:text-[#F4EFE6]"
                >
                  <span>{spec}</span>
                  {canManage && specialties.length > 1 && (
                    <button
                      type="button"
                      aria-label={`حذف تخصص ${spec}`}
                      onClick={() => setSpecialties((prev) => prev.filter((s) => s !== spec))}
                      className="text-[#64748B] hover:text-[#991B1B] dark:hover:text-[#FCA5A5] cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
            {canManage && (
              <div className="flex flex-wrap items-end gap-2 max-w-md">
                <div className="min-w-0 w-full sm:flex-1">
                  <Input
                    label="افزودن تخصص جدید"
                    placeholder="مثلاً: مالکیت فکری و استارتاپ‌ها"
                    value={newSpecialty}
                    onChange={(e) => setNewSpecialty(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleAddSpecialty}
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                >
                  افزودن
                </Button>
              </div>
            )}
          </div>

          {canManage && (
            <div className="flex justify-end">
              <Button type="submit" loading={savingConfig}>
                ذخیره تنظیمات عملیاتی موسسه
              </Button>
            </div>
          )}
        </form>
      </section>

      {/* Departments */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex items-center gap-2">
          <Building className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            دپارتمان‌های حقوقی موسسه
          </h3>
        </div>
        {canManage && (
          <form onSubmit={(e) => void handleAddDepartment(e)} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="min-w-0">
              <Input
                label="نام دپارتمان"
                placeholder="مثلاً: دعاوی تجاری و داوری"
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Input
                label="کد انگلیسی"
                dir="ltr"
                className="text-end font-mono"
                placeholder="CORP-ARB"
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
              />
            </div>
            <Button type="submit" loading={addingDept}>
              ثبت دپارتمان
            </Button>
          </form>
        )}
        <DataTable
          columns={deptColumns}
          rows={departments}
          rowKey={(d) => d.departmentId}
          emptyTitle="هنوز دپارتمانی تعریف نشده است"
          emptyDescription="تعریف دپارتمان‌ها به دسته‌بندی پرونده‌ها و ارجاع تخصصی مشاوره‌ها کمک می‌کند."
        />
      </section>

      {/* Holidays */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex items-center gap-2">
          <CalendarOff className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            تعطیلات رسمی و غیرکاری موسسه (تقویم جلالی)
          </h3>
        </div>
        {canManage && (
          <form onSubmit={(e) => void handleAddHoliday(e)} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="min-w-0">
              <Input
                label="عنوان تعطیلی"
                placeholder="مثلاً: عید نوروز"
                value={holidayTitle}
                onChange={(e) => setHolidayTitle(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Input
                label="تاریخ جلالی"
                dir="ltr"
                className="text-end font-mono tabular-nums"
                placeholder="1405/01/01"
                value={holidayJalali}
                onChange={(e) => setHolidayJalali(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Input
                label="معادل میلادی"
                type="date"
                dir="ltr"
                className="text-end font-mono tabular-nums"
                value={holidayGregorian}
                onChange={(e) => setHolidayGregorian(e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between gap-2 min-w-0">
              <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={holidayRecurring}
                  onChange={(e) => setHolidayRecurring(e.target.checked)}
                />
                <span>تکرار سالانه</span>
              </label>
              <Button type="submit" loading={addingHoliday}>
                افزودن تعطیل
              </Button>
            </div>
          </form>
        )}
        <DataTable
          columns={holidayColumns}
          rows={holidays}
          rowKey={(h) => h.holidayId}
          emptyTitle="تعطیل اختصاصی ثبت نشده است"
          emptyDescription="ثبت تعطیلات رسمی در محاسبه زمان‌بندی مشاوره و مهلت‌های فازهای بعدی لحاظ می‌شود."
        />
      </section>
      {DeleteConfirmModal}
    </div>
  );
}
