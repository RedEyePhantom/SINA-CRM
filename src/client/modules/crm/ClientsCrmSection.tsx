import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CheckSquare,
  CreditCard,
  FlaskConical,
  MessageSquare,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { isTestDataId } from '../../../shared/admin/dataLifecycle.ts';
import { hasPermission, isStaffRoleList } from '../../../shared/auth/roles.ts';
import {
  CLIENT_LIFECYCLE_STAGES,
  clientRecordSchema,
  findDuplicateClientMatch,
  getClientLifecycleLabel,
  getConflictReviewLabel,
  getConsultationStatusLabel,
  type ClientLifecycleStage,
} from '../../../shared/crm/crmTypes.ts';
import { getInvoiceStatusLabel } from '../../../shared/finance/financeTypes.ts';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import { getMatterStatusLabel } from '../../../shared/matters/matterTypes.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { ErrorState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { seedIsolatedTestData } from '../admin/dataManagementService.ts';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import { useFirmFinance } from '../finance/useFirmFinance.ts';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import {
  createClientRecord,
  runFirmConflictCheck,
  updateClientFullRecord,
  type ClientRecordDoc,
} from './crmService.ts';
import { useFirmCrm } from './useFirmCrm.ts';

interface ClientsCrmSectionProps {
  onOpenConflictsTab?: () => void;
  autoOpenCreateSignal?: number;
}

function lifecycleTone(stage: ClientLifecycleStage): StatusTone {
  if (stage === 'ACTIVE_CLIENT') return 'success';
  if (stage === 'DECLINED' || stage === 'ARCHIVED') return 'danger';
  if (
    stage === 'CONFLICT_CHECK' ||
    stage === 'CONSULTATION_PENDING' ||
    stage === 'ENGAGEMENT_PENDING'
  ) {
    return 'warning';
  }
  return 'info';
}

export function ClientsCrmSection({
  onOpenConflictsTab,
  autoOpenCreateSignal,
}: ClientsCrmSectionProps) {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const {
    loading,
    error: crmError,
    practiceConfig,
    clients,
    opposingParties,
    inquiries,
    consultations,
  } = useFirmCrm();
  const { matters } = useFirmMatters(null, 'staff');
  const { invoices } = useFirmFinance('staff');
  const { notify } = useToast();
  const { locale, t, localizeError, formatMoney, formatDateTime, formatDigits } = useI18n();
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete(() => setEditingClient(null));

  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | ClientLifecycleStage>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'REAL_ONLY' | 'TEST_ONLY'>('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [seedingSample, setSeedingSample] = useState(false);

  // Create form state
  const [fullName, setFullName] = useState('');
  const [clientType, setClientType] = useState<'NATURAL_PERSON' | 'LEGAL_ENTITY'>('NATURAL_PERSON');
  const [nationalId, setNationalId] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [address, setAddress] = useState('');
  const [category, setCategory] = useState(() => t('crm.clients.defaultCategory'));
  const [lifecycleStage, setLifecycleStage] = useState<ClientLifecycleStage>('LEAD');
  const [assignedLawyerUid, setAssignedLawyerUid] = useState('');
  const [followUpDateJalali, setFollowUpDateJalali] = useState('');
  const [internalNotes, setInternalNotes] = useState('');

  // Selected client detail/edit modal state
  const [editingClient, setEditingClient] = useState<ClientRecordDoc | null>(null);
  const [detailTab, setDetailTab] = useState<'profile' | 'relations'>('profile');
  const [editFullName, setEditFullName] = useState('');
  const [editClientType, setEditClientType] = useState<'NATURAL_PERSON' | 'LEGAL_ENTITY'>('NATURAL_PERSON');
  const [editNationalId, setEditNationalId] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editOrganization, setEditOrganization] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editStage, setEditStage] = useState<ClientLifecycleStage>('LEAD');
  const [editNotes, setEditNotes] = useState('');
  const [editFollowUp, setEditFollowUp] = useState('');
  const [editLawyerUid, setEditLawyerUid] = useState('');
  const [chkIdentity, setChkIdentity] = useState(false);
  const [chkConflict, setChkConflict] = useState(false);
  const [chkContact, setChkContact] = useState(false);
  const [chkEngagement, setChkEngagement] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [runningConflict, setRunningConflict] = useState(false);

  useEffect(() => {
    if (autoOpenCreateSignal && autoOpenCreateSignal > 0) {
      setCreateOpen(true);
    }
  }, [autoOpenCreateSignal]);

  useEffect(() => {
    setCategory((prev) => {
      const faDefault = 'موکل حقیقی';
      const enDefault = 'Individual Client';
      if (prev === faDefault || prev === enDefault) {
        return t('crm.clients.defaultCategory');
      }
      return prev;
    });
  }, [locale, t]);

  const staffLawyers = useMemo(
    () => firmMemberships.filter((m) => m.status === 'ACTIVE' && isStaffRoleList(m.roles)),
    [firmMemberships],
  );

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clients.filter((c) => {
      const isTest = isTestDataId(c.clientId);
      if (sourceFilter === 'REAL_ONLY' && isTest) return false;
      if (sourceFilter === 'TEST_ONLY' && !isTest) return false;
      if (stageFilter !== 'ALL' && c.lifecycleStage !== stageFilter) return false;
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        (c.nationalId ?? '').includes(toLatinDigits(q)) ||
        (c.mobile ?? '').includes(toLatinDigits(q)) ||
        (c.email ?? '').toLowerCase().includes(q) ||
        (c.organizationName ?? '').toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    });
  }, [clients, searchQuery, stageFilter, sourceFilter]);

  const testClientsCount = useMemo(
    () => clients.filter((c) => isTestDataId(c.clientId)).length,
    [clients],
  );

  const selectedClientMatters = useMemo(() => {
    if (!editingClient) return [];
    return matters.filter((m) => m.primaryClientId === editingClient.clientId);
  }, [editingClient, matters]);

  const selectedClientConsultations = useMemo(() => {
    if (!editingClient) return [];
    return consultations.filter(
      (c) => c.clientId === editingClient.clientId || c.clientName === editingClient.fullName,
    );
  }, [editingClient, consultations]);

  const selectedClientInvoices = useMemo(() => {
    if (!editingClient) return [];
    return invoices.filter(
      (inv) =>
        inv.clientId === editingClient.clientId || inv.clientName === editingClient.fullName,
    );
  }, [editingClient, invoices]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const canWrite = hasPermission(activeMembership.roles, 'crm.clients.write');
  const canRunConflict = hasPermission(activeMembership.roles, 'crm.conflicts.run');
  const canManageData = hasPermission(activeMembership.roles, 'firm.data.manage');

  const handleSeedQuickTestData = async () => {
    setSeedingSample(true);
    try {
      const actorName =
        profile?.displayName ?? user.displayName ?? user.email ?? t('crm.clients.defaultLawyerActor');
      const res = await seedIsolatedTestData({
        firm: activeFirm,
        actorUid: user.uid,
        actorName,
        memberships: firmMemberships,
        locale,
      });
      notify({
        tone: 'success',
        title: t('crm.clients.seedDoneTitle'),
        description: t('crm.clients.seedDoneDesc', { count: res.createdCount }),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.clients.seedErrTitle'),
        description: localizeError(err, 'crm.clients.seedErrDefault'),
      });
    } finally {
      setSeedingSample(false);
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = clientRecordSchema.safeParse({
      fullName,
      clientType,
      nationalId: toLatinDigits(nationalId).trim(),
      mobile: toLatinDigits(mobile).trim(),
      email,
      organizationName,
      address,
      category,
      lifecycleStage,
      internalNotes,
      followUpDateJalali: toLatinDigits(followUpDateJalali).trim(),
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('crm.clients.validationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }

    const dup = findDuplicateClientMatch(clients, {
      nationalId: parsed.data.nationalId,
      mobile: parsed.data.mobile,
    });
    if (dup) {
      notify({
        tone: 'error',
        title: t('crm.clients.dupTitle'),
        description: t('crm.clients.dupDesc', {
          field:
            dup.field === 'nationalId'
              ? t('crm.clients.dupFieldNid')
              : t('crm.clients.dupFieldMobile'),
          name: dup.client.fullName,
        }),
      });
      return;
    }

    const assignedLawyer = staffLawyers.find((m) => m.uid === assignedLawyerUid);
    setCreating(true);
    try {
      await createClientRecord(activeFirm, firmMemberships, user.uid, {
        ...parsed.data,
        assignedLawyerUid: assignedLawyer?.uid,
        assignedLawyerName: assignedLawyer?.memberDisplayName,
      });
      setCreateOpen(false);
      setFullName('');
      setNationalId('');
      setMobile('');
      setEmail('');
      setOrganizationName('');
      setAddress('');
      setFollowUpDateJalali('');
      setInternalNotes('');
      notify({ tone: 'success', title: t('crm.clients.createdToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.clients.createErr'),
        description: localizeError(err),
      });
    } finally {
      setCreating(false);
    }
  };

  const openEditDialog = (client: ClientRecordDoc) => {
    setEditingClient(client);
    setDetailTab('profile');
    setEditFullName(client.fullName);
    setEditClientType(client.clientType);
    setEditNationalId(client.nationalId ?? '');
    setEditMobile(client.mobile ?? '');
    setEditEmail(client.email ?? '');
    setEditOrganization(client.organizationName ?? '');
    setEditAddress(client.address ?? '');
    setEditCategory(client.category);
    setEditStage(client.lifecycleStage);
    setEditNotes(client.internalNotes ?? '');
    setEditFollowUp(client.followUpDateJalali ?? '');
    setEditLawyerUid(client.assignedLawyerUid ?? '');
    setChkIdentity(client.onboardingIdentityVerified);
    setChkConflict(client.onboardingConflictCleared);
    setChkContact(client.onboardingContactConfirmed);
    setChkEngagement(client.onboardingEngagementSigned);
  };

  const handleSaveClientChanges = async () => {
    if (!editingClient) return;
    const parsed = clientRecordSchema.safeParse({
      fullName: editFullName,
      clientType: editClientType,
      nationalId: toLatinDigits(editNationalId).trim(),
      mobile: toLatinDigits(editMobile).trim(),
      email: editEmail,
      organizationName: editOrganization,
      address: editAddress,
      category: editCategory,
      lifecycleStage: editStage,
      internalNotes: editNotes,
      followUpDateJalali: toLatinDigits(editFollowUp).trim(),
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('crm.clients.editValidationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }

    const dup = findDuplicateClientMatch(clients, {
      nationalId: parsed.data.nationalId,
      mobile: parsed.data.mobile,
      excludeClientId: editingClient.clientId,
    });
    if (dup) {
      notify({
        tone: 'error',
        title: t('crm.clients.editDupTitle'),
        description: t('crm.clients.editDupDesc', {
          field:
            dup.field === 'nationalId'
              ? t('crm.clients.dupFieldNid')
              : t('crm.clients.dupFieldMobile'),
          name: dup.client.fullName,
        }),
      });
      return;
    }

    const assignedLawyer = staffLawyers.find((m) => m.uid === editLawyerUid);
    setSavingEdit(true);
    try {
      await updateClientFullRecord(activeFirm, firmMemberships, user.uid, editingClient, {
        ...parsed.data,
        assignedLawyerUid: assignedLawyer?.uid ?? '',
        assignedLawyerName: assignedLawyer?.memberDisplayName ?? '',
        onboardingIdentityVerified: chkIdentity,
        onboardingConflictCleared: chkConflict,
        onboardingContactConfirmed: chkContact,
        onboardingEngagementSigned: chkEngagement,
      });
      setEditingClient(null);
      notify({ tone: 'success', title: t('crm.clients.updatedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.clients.updateErr'),
        description: localizeError(err),
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRunConflictForClient = async (client: ClientRecordDoc) => {
    setRunningConflict(true);
    try {
      const result = await runFirmConflictCheck(
        activeFirm,
        firmMemberships,
        user.uid,
        clients,
        opposingParties,
        inquiries,
        {
          subjectName: client.fullName,
          subjectNationalId: client.nationalId,
          subjectMobile: client.mobile,
          subjectEmail: client.email,
          relatedOrgName: client.organizationName,
          linkedClientId: client.clientId,
          thresholdPercent: practiceConfig?.conflictMatchThreshold ?? 65,
        },
      );
      setEditingClient(null);
      notify({
        tone: result.matchCount > 0 ? 'warning' : 'info',
        title: t('crm.clients.conflictRanToastTitle'),
        description: t('crm.clients.conflictRanToastDesc', { count: result.matchCount }),
      });
      onOpenConflictsTab?.();
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.clients.conflictRunErr'),
        description: localizeError(err),
      });
    } finally {
      setRunningConflict(false);
    }
  };

  const columns: ColumnDef<ClientRecordDoc>[] = [
    {
      key: 'name',
      header: t('crm.clients.colName'),
      sortValue: (c) => c.fullName,
      render: (c) => (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{c.fullName}</p>
            <TestDataBadge id={c.clientId} />
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
            {c.clientType === 'LEGAL_ENTITY' ? t('crm.clients.typeLegal') : t('crm.clients.typeNatural')}
            {c.organizationName ? ` · ${c.organizationName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: t('crm.clients.colContact'),
      render: (c) => (
        <div className="text-xs font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
          <p>{c.mobile ? formatDigits(c.mobile) : '—'}</p>
          <p className="text-[#64748B] dark:text-[#94A3B8]">
            {c.nationalId ? t('crm.clients.idPrefix', { id: formatDigits(c.nationalId) }) : t('crm.clients.noId')}
          </p>
        </div>
      ),
    },
    {
      key: 'stage',
      header: t('crm.clients.colStage'),
      render: (c) => (
        <StatusBadge
          tone={lifecycleTone(c.lifecycleStage)}
          label={getClientLifecycleLabel(c.lifecycleStage, locale)}
        />
      ),
    },
    {
      key: 'conflict',
      header: t('crm.clients.colConflict'),
      render: (c) => {
        if (c.conflictCheckStatus === 'NOT_RUN') {
          return <StatusBadge tone="neutral" label={t('crm.clients.conflictNotRun')} />;
        }
        const tone: StatusTone =
          c.conflictCheckStatus === 'CLEARED'
            ? 'success'
            : c.conflictCheckStatus === 'CONFIRMED_CONFLICT'
              ? 'danger'
              : 'warning';
        return (
          <StatusBadge
            tone={tone}
            label={getConflictReviewLabel(c.conflictCheckStatus, locale)}
          />
        );
      },
    },
    {
      key: 'checklist',
      header: t('crm.clients.colChecklist'),
      numeric: true,
      render: (c) => {
        const done = [
          c.onboardingIdentityVerified,
          c.onboardingConflictCleared,
          c.onboardingContactConfirmed,
          c.onboardingEngagementSigned,
        ].filter(Boolean).length;
        return (
          <span className="text-xs font-mono tabular-nums">
            {t('crm.clients.checklistFraction', { done })}
          </span>
        );
      },
    },
    {
      key: 'lawyer',
      header: t('crm.clients.colLawyer'),
      render: (c) => (
        <span className="text-xs text-[#475569] dark:text-[#CBD5E1]">
          {c.assignedLawyerName || t('crm.clients.unassignedLawyer')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('common.edit'),
      align: 'end',
      render: (c) => (
        <div className="inline-flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={() => openEditDialog(c)}>
            {t('crm.clients.detailsEditBtn')}
          </Button>
          {canWrite && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                requestDelete({
                  resourceType: 'CLIENT',
                  collectionPath: `firms/${activeFirm.firmId}/clients`,
                  docId: c.clientId,
                  title: c.fullName,
                  subtitle: c.mobile ? formatDigits(c.mobile) : c.category,
                  record: c as unknown as Record<string, unknown>,
                  dependencyContext: { matters, invoices, consultations },
                })
              }
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />}
              aria-label={t('crm.clients.deleteAria', { name: c.fullName })}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('crm.clients.title')}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {t('crm.clients.countSummary', { count: clients.length })}
              {testClientsCount > 0 && t('crm.clients.countTestSuffix', { count: testClientsCount })}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageData && testClientsCount === 0 && (
            <Button
              size="sm"
              variant="outline"
              loading={seedingSample}
              onClick={() => void handleSeedQuickTestData()}
              icon={<FlaskConical className="h-4 w-4" aria-hidden="true" />}
            >
              {t('crm.clients.seedTestBtn')}
            </Button>
          )}
          {canWrite && (
            <Button
              onClick={() => setCreateOpen(true)}
              icon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
            >
              {t('crm.clients.createBtn')}
            </Button>
          )}
        </div>
      </div>

      {crmError && (
        <ErrorState
          title={t('crm.clients.loadErrTitle')}
          description={localizeError(crmError)}
        />
      )}

      {/* Filters */}
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-4 flex flex-col gap-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div className="md:col-span-2">
            <Input
              label={t('crm.clients.searchLabel')}
              placeholder={t('crm.clients.searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <Select
            label={t('crm.clients.stageFilterLabel')}
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as 'ALL' | ClientLifecycleStage)}
            options={[
              { value: 'ALL', label: t('crm.clients.stageAll', { count: clients.length }) },
              ...CLIENT_LIFECYCLE_STAGES.map((stage) => ({
                value: stage,
                label: getClientLifecycleLabel(stage, locale),
              })),
            ]}
          />
          <Select
            label={t('crm.clients.sourceFilterLabel')}
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'ALL' | 'REAL_ONLY' | 'TEST_ONLY')}
            options={[
              { value: 'ALL', label: t('crm.clients.sourceAll', { count: clients.length }) },
              {
                value: 'REAL_ONLY',
                label: t('crm.clients.sourceReal', { count: clients.length - testClientsCount }),
              },
              {
                value: 'TEST_ONLY',
                label: t('crm.clients.sourceTest', { count: testClientsCount }),
              },
            ]}
          />
        </div>
      </section>

      <DataTable
        columns={columns}
        rows={filteredClients}
        rowKey={(c) => c.clientId}
        loading={loading}
        pageSize={10}
        emptyTitle={t('crm.clients.emptyTitle')}
        emptyDescription={
          clients.length === 0 ? t('crm.clients.emptyDescZero') : t('crm.clients.emptyDescFiltered')
        }
        emptyAction={
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {canWrite && (
              <Button onClick={() => setCreateOpen(true)} icon={<UserPlus className="h-4 w-4" />}>
                {t('crm.clients.createFirstBtn')}
              </Button>
            )}
            {canManageData && testClientsCount === 0 && (
              <Button
                variant="outline"
                loading={seedingSample}
                onClick={() => void handleSeedQuickTestData()}
                icon={<FlaskConical className="h-4 w-4" />}
              >
                {t('crm.clients.seedTestEmptyBtn')}
              </Button>
            )}
          </div>
        }
      />

      {/* Create Client Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="lg"
        title={t('crm.clients.createDialogTitle')}
        description={t('crm.clients.createDialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-client-form" loading={creating}>
              {t('crm.clients.createSubmitBtn')}
            </Button>
          </>
        }
      >
        <form id="create-client-form" onSubmit={(e) => void handleCreateClient(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label={t('crm.clients.fieldFullName')}
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
          <Select
            label={t('crm.clients.fieldClientType')}
            value={clientType}
            onChange={(e) => setClientType(e.target.value as 'NATURAL_PERSON' | 'LEGAL_ENTITY')}
            options={[
              { value: 'NATURAL_PERSON', label: t('crm.clients.typeNatural') },
              { value: 'LEGAL_ENTITY', label: t('crm.clients.typeLegalFull') },
            ]}
          />
          <Input
            label={t('crm.clients.fieldNationalId')}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            placeholder="0079421792"
            value={nationalId}
            onChange={(e) => setNationalId(e.target.value)}
          />
          <Input
            label={t('crm.clients.fieldMobile')}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            placeholder="09123456789"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
          />
          <Input
            label={t('crm.clients.fieldEmailOptional')}
            type="email"
            dir="ltr"
            className="text-end"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input
            label={t('crm.clients.fieldOrg')}
            value={organizationName}
            onChange={(e) => setOrganizationName(e.target.value)}
          />
          <Input
            label={t('crm.clients.fieldCategory')}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
          <Select
            label={t('crm.clients.fieldInitialStage')}
            value={lifecycleStage}
            onChange={(e) => setLifecycleStage(e.target.value as ClientLifecycleStage)}
            options={CLIENT_LIFECYCLE_STAGES.map((stage) => ({
              value: stage,
              label: getClientLifecycleLabel(stage, locale),
            }))}
          />
          <Select
            label={t('crm.clients.fieldLawyerOptional')}
            value={assignedLawyerUid}
            onChange={(e) => setAssignedLawyerUid(e.target.value)}
            options={[
              { value: '', label: t('crm.clients.unselectedOption') },
              ...staffLawyers.map((m) => ({
                value: m.uid,
                label: m.memberDisplayName,
              })),
            ]}
          />
          <Input
            label={t('crm.clients.fieldFollowUp')}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            placeholder="1405/02/15"
            value={followUpDateJalali}
            onChange={(e) => setFollowUpDateJalali(e.target.value)}
          />
          <div className="sm:col-span-2">
            <Input
              label={t('crm.clients.fieldAddressOptional')}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Textarea
              label={t('crm.clients.fieldInternalNotes')}
              value={internalNotes}
              onChange={(e) => setInternalNotes(e.target.value)}
            />
          </div>
        </form>
      </Dialog>

      {/* Edit Profile, Lifecycle, Checklist & Linked Records Dialog */}
      <Dialog
        open={Boolean(editingClient)}
        onClose={() => setEditingClient(null)}
        size="lg"
        title={t('crm.clients.editDialogTitle', { name: editingClient?.fullName ?? '' })}
        description={
          editingClient?.createdAt
            ? t('crm.clients.registeredAt', { date: formatDateTime(editingClient.createdAt.toDate()) })
            : undefined
        }
        footer={
          <>
            {canWrite && editingClient && (
              <Button
                variant="danger"
                size="sm"
                onClick={() =>
                  requestDelete({
                    resourceType: 'CLIENT',
                    collectionPath: `firms/${activeFirm.firmId}/clients`,
                    docId: editingClient.clientId,
                    title: editingClient.fullName,
                    subtitle: editingClient.mobile ? formatDigits(editingClient.mobile) : editingClient.category,
                    record: editingClient as unknown as Record<string, unknown>,
                    dependencyContext: { matters, invoices, consultations },
                  })
                }
                icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              >
                {t('crm.clients.deleteBtn')}
              </Button>
            )}
            {canRunConflict && editingClient && (
              <Button
                variant="outline"
                size="sm"
                loading={runningConflict}
                onClick={() => void handleRunConflictForClient(editingClient)}
                icon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
              >
                {t('crm.clients.runConflictBtn')}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setEditingClient(null)}>
              {t('common.close')}
            </Button>
            {canWrite && detailTab === 'profile' && (
              <Button size="sm" loading={savingEdit} onClick={() => void handleSaveClientChanges()}>
                {t('common.save')}
              </Button>
            )}
          </>
        }
      >
        {editingClient && (
          <div className="flex flex-col gap-5">
            {/* Dialog Tabs */}
            <div className="flex flex-wrap items-center gap-6 border-b border-[#DFD9CB] dark:border-[#222E42]" role="tablist" aria-label={t('crm.clients.tabsAria')}>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === 'profile'}
                onClick={() => setDetailTab('profile')}
                className={`pb-2.5 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
                  detailTab === 'profile'
                    ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                    : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
                }`}
              >
                {t('crm.clients.tabProfile')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === 'relations'}
                onClick={() => setDetailTab('relations')}
                className={`pb-2.5 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
                  detailTab === 'relations'
                    ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                    : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
                }`}
              >
                {t('crm.clients.tabRelations', {
                  count:
                    selectedClientMatters.length +
                    selectedClientConsultations.length +
                    selectedClientInvoices.length,
                })}
              </button>
            </div>

            {detailTab === 'profile' ? (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label={t('crm.clients.fieldFullName')}
                    required
                    disabled={!canWrite}
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                  />
                  <Select
                    label={t('crm.clients.fieldClientType')}
                    disabled={!canWrite}
                    value={editClientType}
                    onChange={(e) =>
                      setEditClientType(e.target.value as 'NATURAL_PERSON' | 'LEGAL_ENTITY')
                    }
                    options={[
                      { value: 'NATURAL_PERSON', label: t('crm.clients.typeNatural') },
                      { value: 'LEGAL_ENTITY', label: t('crm.clients.typeLegalFull') },
                    ]}
                  />
                  <Input
                    label={t('crm.clients.fieldNationalId')}
                    dir="ltr"
                    className="text-end font-mono tabular-nums"
                    disabled={!canWrite}
                    value={editNationalId}
                    onChange={(e) => setEditNationalId(e.target.value)}
                  />
                  <Input
                    label={t('crm.clients.fieldMobile')}
                    dir="ltr"
                    className="text-end font-mono tabular-nums"
                    disabled={!canWrite}
                    value={editMobile}
                    onChange={(e) => setEditMobile(e.target.value)}
                  />
                  <Input
                    label={t('crm.clients.fieldEmail')}
                    type="email"
                    dir="ltr"
                    className="text-end"
                    disabled={!canWrite}
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                  />
                  <Input
                    label={t('crm.clients.fieldOrg')}
                    disabled={!canWrite}
                    value={editOrganization}
                    onChange={(e) => setEditOrganization(e.target.value)}
                  />
                  <Input
                    label={t('crm.clients.fieldCategory')}
                    required
                    disabled={!canWrite}
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                  />
                  <Select
                    label={t('crm.clients.colStage')}
                    disabled={!canWrite}
                    value={editStage}
                    onChange={(e) => setEditStage(e.target.value as ClientLifecycleStage)}
                    options={CLIENT_LIFECYCLE_STAGES.map((stage) => ({
                      value: stage,
                      label: getClientLifecycleLabel(stage, locale),
                    }))}
                  />
                  <Select
                    label={t('crm.clients.fieldLawyer')}
                    disabled={!canWrite}
                    value={editLawyerUid}
                    onChange={(e) => setEditLawyerUid(e.target.value)}
                    options={[
                      { value: '', label: t('crm.clients.unselectedOption') },
                      ...staffLawyers.map((m) => ({
                        value: m.uid,
                        label: m.memberDisplayName,
                      })),
                    ]}
                  />
                  <Input
                    label={t('crm.clients.fieldFollowUpEdit')}
                    dir="ltr"
                    className="text-end font-mono tabular-nums"
                    placeholder="1405/02/20"
                    disabled={!canWrite}
                    value={editFollowUp}
                    onChange={(e) => setEditFollowUp(e.target.value)}
                  />
                  <div className="sm:col-span-2">
                    <Input
                      label={t('crm.clients.fieldAddress')}
                      disabled={!canWrite}
                      value={editAddress}
                      onChange={(e) => setEditAddress(e.target.value)}
                    />
                  </div>
                </div>

                <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-4">
                  <div className="flex items-center gap-2 mb-3 text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    <CheckSquare className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                    <span>{t('crm.clients.checklistTitle')}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canWrite}
                        checked={chkIdentity}
                        onChange={(e) => setChkIdentity(e.target.checked)}
                      />
                      <span>{t('crm.clients.chkIdentity')}</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canWrite}
                        checked={chkConflict}
                        onChange={(e) => setChkConflict(e.target.checked)}
                      />
                      <span>{t('crm.clients.chkConflict')}</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canWrite}
                        checked={chkContact}
                        onChange={(e) => setChkContact(e.target.checked)}
                      />
                      <span>{t('crm.clients.chkContact')}</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canWrite}
                        checked={chkEngagement}
                        onChange={(e) => setChkEngagement(e.target.checked)}
                      />
                      <span>{t('crm.clients.chkEngagement')}</span>
                    </label>
                  </div>
                </div>

                <Textarea
                  label={t('crm.clients.fieldInternalNotesPrivate')}
                  disabled={!canWrite}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                />

                <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <UserCheck className="h-4 w-4 text-[#14533C] dark:text-[#6EE7B7]" aria-hidden="true" />
                  <span>
                    {t('crm.clients.currentConflictStatus', {
                      status:
                        editingClient.conflictCheckStatus === 'NOT_RUN'
                          ? t('crm.clients.conflictNotRunLong')
                          : getConflictReviewLabel(editingClient.conflictCheckStatus, locale),
                    })}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-5 text-xs">
                <section className="flex flex-col gap-2">
                  <h3 className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-1.5">
                    <Briefcase className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                    <span>{t('crm.clients.relMattersTitle', { count: selectedClientMatters.length })}</span>
                  </h3>
                  {selectedClientMatters.length === 0 ? (
                    <p className="text-[#64748B] dark:text-[#94A3B8] rounded-md border border-dashed border-[#DFD9CB] dark:border-[#222E42] p-3">
                      {t('crm.clients.relMattersEmpty')}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                      {selectedClientMatters.map((m) => (
                        <div key={m.matterId} className="p-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{m.title}</p>
                            <p className="text-[#64748B] dark:text-[#94A3B8] mt-0.5 font-mono">
                              {t('crm.clients.relLawyerPrefix', {
                                ref: m.internalRef,
                                lawyer: m.leadLawyerName,
                              })}
                            </p>
                          </div>
                          <StatusBadge tone="info" label={getMatterStatusLabel(m.status, locale)} />
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="flex flex-col gap-2">
                  <h3 className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-1.5">
                    <MessageSquare className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                    <span>{t('crm.clients.relConsultsTitle', { count: selectedClientConsultations.length })}</span>
                  </h3>
                  {selectedClientConsultations.length === 0 ? (
                    <p className="text-[#64748B] dark:text-[#94A3B8] rounded-md border border-dashed border-[#DFD9CB] dark:border-[#222E42] p-3">
                      {t('crm.clients.relConsultsEmpty')}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                      {selectedClientConsultations.map((con) => (
                        <div key={con.consultationId} className="p-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                              {con.assignedLawyerName}
                            </p>
                            <p className="text-[#64748B] dark:text-[#94A3B8] font-mono mt-0.5">
                              {formatDigits(con.scheduledAtIso.replace('T', ' ').slice(0, 16))}
                            </p>
                          </div>
                          <StatusBadge
                            tone="neutral"
                            label={getConsultationStatusLabel(con.status, locale)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="flex flex-col gap-2">
                  <h3 className="font-semibold text-[#0F172A] dark:text-[#F4EFE6] inline-flex items-center gap-1.5">
                    <CreditCard className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                    <span>{t('crm.clients.relInvoicesTitle', { count: selectedClientInvoices.length })}</span>
                  </h3>
                  {selectedClientInvoices.length === 0 ? (
                    <p className="text-[#64748B] dark:text-[#94A3B8] rounded-md border border-dashed border-[#DFD9CB] dark:border-[#222E42] p-3">
                      {t('crm.clients.relInvoicesEmpty')}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                      {selectedClientInvoices.map((inv) => (
                        <div key={inv.invoiceId} className="p-3 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{inv.title}</p>
                            <p className="text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums mt-0.5">
                              {t('crm.clients.relInvoiceAmount', {
                                number: inv.invoiceNumber,
                                amount: formatMoney(inv.totalAmount, inv.currencyUnit),
                              })}
                            </p>
                          </div>
                          <StatusBadge
                            tone={inv.status === 'PAID' ? 'success' : 'warning'}
                            label={getInvoiceStatusLabel(inv.status, locale)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        )}
      </Dialog>
      {DeleteConfirmModal}
    </div>
  );
}
