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
  DEFAULT_FIRM_SPECIALTIES_EN,
  departmentSchema,
  getDefaultFirmSpecialties,
  getWeekdayLabel,
  holidaySchema,
  practiceConfigSchema,
  WEEKDAY_CODES,
  type WeekdayCode,
} from '../../../shared/crm/crmTypes.ts';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Input, Select } from '../../design-system/Input.tsx';
import { StatusBadge } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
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
  const {
    locale,
    t,
    localizeError,
    formatMoney,
    formatDigits,
    getCurrencyLabel,
  } = useI18n();
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete();

  const [specialties, setSpecialties] = useState<string[]>(() => [
    ...getDefaultFirmSpecialties(locale),
  ]);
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

  useEffect(() => {
    if (practiceConfig) return;
    setSpecialties((prev) => {
      const faJoined = DEFAULT_FIRM_SPECIALTIES.join('|');
      const enJoined = DEFAULT_FIRM_SPECIALTIES_EN.join('|');
      const curJoined = prev.join('|');
      if (curJoined === faJoined || curJoined === enJoined) {
        return [...getDefaultFirmSpecialties(locale)];
      }
      return prev;
    });
  }, [locale, practiceConfig]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const canManage = hasPermission(activeMembership.roles, 'firm.settings.manage');

  const checklistItems = [
    { label: t('crm.practice.checkIdentity'), done: Boolean(activeFirm.name && activeFirm.currencyUnit) },
    { label: t('crm.practice.checkDepts'), done: departments.some((d) => d.status === 'ACTIVE') },
    { label: t('crm.practice.checkHours'), done: Boolean(practiceConfig) },
    { label: t('crm.practice.checkHolidays'), done: holidays.length > 0 },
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
        title: t('crm.practice.configValidationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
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
      notify({ tone: 'success', title: t('crm.practice.configSavedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.practice.configSaveErr'),
        description: localizeError(err),
      });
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
        title: t('crm.dept.validationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }
    setAddingDept(true);
    try {
      await createFirmDepartment(
        activeFirm,
        firmMemberships,
        user.uid,
        parsed.data,
        undefined,
        locale,
      );
      setDeptName('');
      setDeptCode('');
      notify({ tone: 'success', title: t('crm.dept.addedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.dept.addErr'),
        description: localizeError(err),
      });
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
        title: t('crm.holiday.validationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }
    setAddingHoliday(true);
    try {
      await createFirmHoliday(activeFirm, firmMemberships, user.uid, parsed.data);
      setHolidayTitle('');
      notify({ tone: 'success', title: t('crm.holiday.addedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.holiday.addErr'),
        description: localizeError(err),
      });
    } finally {
      setAddingHoliday(false);
    }
  };

  const deptColumns: ColumnDef<FirmDepartmentDoc>[] = [
    {
      key: 'name',
      header: t('crm.dept.colName'),
      render: (d) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{d.name}</span>
          <TestDataBadge id={d.departmentId} />
        </div>
      ),
    },
    { key: 'code', header: t('crm.dept.colCode'), render: (d) => <span className="font-mono text-xs">{d.code}</span> },
    {
      key: 'status',
      header: t('crm.dept.colStatus'),
      render: (d) => (
        <StatusBadge
          tone={d.status === 'ACTIVE' ? 'success' : 'neutral'}
          label={d.status === 'ACTIVE' ? t('crm.dept.statusActive') : t('crm.dept.statusArchived')}
        />
      ),
    },
    {
      key: 'actions',
      header: t('crm.dept.colAction'),
      align: 'end',
      render: (d) =>
        canManage ? (
          <div className="inline-flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void toggleFirmDepartmentStatus(activeFirm, user.uid, d)}
            >
              {d.status === 'ACTIVE' ? t('crm.dept.actionArchive') : t('crm.dept.actionActivate')}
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
                  subtitle: t('crm.dept.codeSubtitle', { code: d.code }),
                  record: d as unknown as Record<string, unknown>,
                  dependencyContext: { matters },
                })
              }
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B] dark:text-[#FCA5A5]" aria-hidden="true" />}
              aria-label={t('crm.dept.deleteAria', { name: d.name })}
            >
              {t('common.delete')}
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
      header: t('crm.holiday.colTitle'),
      render: (h) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{h.title}</span>
          <TestDataBadge id={h.holidayId} />
        </div>
      ),
    },
    {
      key: 'jalali',
      header: t('crm.holiday.colJalali'),
      render: (h) => <span className="font-mono text-xs tabular-nums">{formatDigits(h.jalaliDate)}</span>,
    },
    {
      key: 'gregorian',
      header: t('crm.holiday.colGregorian'),
      render: (h) => <span className="font-mono text-xs tabular-nums">{h.gregorianDate}</span>,
    },
    {
      key: 'recurring',
      header: t('crm.holiday.colRecurring'),
      render: (h) => (
        <StatusBadge
          tone={h.isRecurringAnnual ? 'info' : 'neutral'}
          label={h.isRecurringAnnual ? t('crm.holiday.recurringAnnual') : t('crm.holiday.recurringOnce')}
        />
      ),
    },
    {
      key: 'actions',
      header: t('common.delete'),
      align: 'end',
      render: (h) =>
        canManage ? (
          <button
            type="button"
            aria-label={t('crm.holiday.deleteAria', { title: h.title })}
            onClick={() =>
              requestDelete({
                resourceType: 'HOLIDAY',
                collectionPath: `firms/${activeFirm.firmId}/holidays`,
                docId: h.holidayId,
                title: h.title,
                subtitle: formatDigits(h.jalaliDate),
                record: h as unknown as Record<string, unknown>,
              })
            }
            className="text-[#991B1B] dark:text-[#FCA5A5] hover:underline inline-flex items-center gap-1 text-xs cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('common.delete')}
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
              {t('crm.practice.bannerTitle', { done: completedSteps })}
            </h3>
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
              {t('crm.practice.bannerDesc')}
            </p>
          </div>
          <StatusBadge
            tone={completedSteps === 4 ? 'success' : 'info'}
            label={completedSteps === 4 ? t('crm.practice.statusReady') : t('crm.practice.statusInProgress')}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-[#DFD9CB] dark:divide-[#222E42] rounded-[5px] border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] overflow-hidden">
          {checklistItems.map((item) => (
            <div
              key={item.label}
              className="flex items-center gap-2.5 px-3.5 py-2.5 text-xs min-w-0"
            >
              <CheckCircle2
                className={`h-4 w-4 shrink-0 ${
                  item.done ? 'text-[#14533C] dark:text-[#6EE7B7]' : 'text-[#526071] dark:text-[#9AA8BA]'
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
            {t('crm.practice.hoursTitle')}
          </h3>
        </div>

        <form onSubmit={(e) => void handleSaveConfig(e)} className="flex flex-col gap-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="min-w-0">
              <Input
                label={t('crm.practice.startHourLabel')}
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
                label={t('crm.practice.endHourLabel')}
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
                label={t('crm.practice.defaultFeeLabel', { currency: getCurrencyLabel(activeFirm.currencyUnit) })}
                type="number"
                dir="ltr"
                className="text-end font-mono tabular-nums"
                disabled={!canManage}
                value={defaultFee}
                onChange={(e) => setDefaultFee(e.target.value)}
                hint={t('crm.practice.defaultFeeHint', {
                  amount: formatMoney(Number(defaultFee || 0), activeFirm.currencyUnit),
                })}
              />
            </div>
            <div className="min-w-0">
              <Select
                label={t('crm.practice.thresholdLabel')}
                disabled={!canManage}
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                options={[
                  { value: '55', label: t('crm.practice.threshold55') },
                  { value: '65', label: t('crm.practice.threshold65') },
                  { value: '75', label: t('crm.practice.threshold75') },
                  { value: '85', label: t('crm.practice.threshold85') },
                ]}
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-2">
              {t('crm.practice.workingDaysLabel')}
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
                        : 'bg-[#F7F4EC] dark:bg-[#0D1420] text-[#414E61] dark:text-[#CBD5E1] border-[#DFD9CB] dark:border-[#222E42] hover:border-[#8C6623]'
                    }`}
                  >
                    {getWeekdayLabel(code, locale)}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-2">
              {t('crm.practice.specialtiesLabel', { count: specialties.length })}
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
                      aria-label={t('crm.practice.removeSpecAria', { spec })}
                      onClick={() => setSpecialties((prev) => prev.filter((s) => s !== spec))}
                      className="text-[#526071] hover:text-[#991B1B] dark:hover:text-[#FCA5A5] cursor-pointer"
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
                    label={t('crm.practice.addSpecLabel')}
                    placeholder={t('crm.practice.addSpecPlaceholder')}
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
                  {t('common.add')}
                </Button>
              </div>
            )}
          </div>

          {canManage && (
            <div className="flex justify-end">
              <Button type="submit" loading={savingConfig}>
                {t('crm.practice.saveConfigBtn')}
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
            {t('crm.dept.sectionTitle')}
          </h3>
        </div>
        {canManage && (
          <form onSubmit={(e) => void handleAddDepartment(e)} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="min-w-0">
              <Input
                label={t('crm.dept.nameLabel')}
                placeholder={t('crm.dept.namePlaceholder')}
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Input
                label={t('crm.dept.codeLabel')}
                dir="ltr"
                className="text-end font-mono"
                placeholder="CORP-ARB"
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
              />
            </div>
            <Button type="submit" loading={addingDept}>
              {t('crm.dept.addBtn')}
            </Button>
          </form>
        )}
        <DataTable
          columns={deptColumns}
          rows={departments}
          rowKey={(d) => d.departmentId}
          emptyTitle={t('crm.dept.emptyTitle')}
          emptyDescription={t('crm.dept.emptyDesc')}
        />
      </section>

      {/* Holidays */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex items-center gap-2">
          <CalendarOff className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            {t('crm.holiday.sectionTitle')}
          </h3>
        </div>
        {canManage && (
          <form onSubmit={(e) => void handleAddHoliday(e)} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="min-w-0">
              <Input
                label={t('crm.holiday.titleLabel')}
                placeholder={t('crm.holiday.titlePlaceholder')}
                value={holidayTitle}
                onChange={(e) => setHolidayTitle(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Input
                label={t('crm.holiday.jalaliLabel')}
                dir="ltr"
                className="text-end font-mono tabular-nums"
                placeholder="1405/01/01"
                value={holidayJalali}
                onChange={(e) => setHolidayJalali(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <Input
                label={t('crm.holiday.gregorianLabel')}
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
                <span>{t('crm.holiday.recurringLabel')}</span>
              </label>
              <Button type="submit" loading={addingHoliday}>
                {t('crm.holiday.addBtn')}
              </Button>
            </div>
          </form>
        )}
        <DataTable
          columns={holidayColumns}
          rows={holidays}
          rowKey={(h) => h.holidayId}
          emptyTitle={t('crm.holiday.emptyTitle')}
          emptyDescription={t('crm.holiday.emptyDesc')}
        />
      </section>
      {DeleteConfirmModal}
    </div>
  );
}
