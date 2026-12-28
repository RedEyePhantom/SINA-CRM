import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  FileCheck2,
  Gavel,
  History,
  Lock,
  Pin,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { hasPermission, isStaffRoleList } from '../../../shared/auth/roles.ts';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import {
  ALLOWED_MATTER_TRANSITIONS,
  requiresTransitionReason,
} from '../../../shared/matters/matterStateMachine.ts';
import {
  MATTER_CATEGORIES,
  MATTER_EVENT_TYPES,
  MATTER_PARTY_ROLES,
  MATTER_PRIORITIES,
  MATTER_STATUSES,
  PROCEEDING_STAGES,
  PROCEEDING_STATUSES,
  caseReferenceSchema,
  createMatterSchema,
  getMatterCategoryLabel,
  getMatterEventTypeLabel,
  getMatterPartyRoleLabel,
  getMatterPriorityLabel,
  getMatterStatusLabel,
  getProceedingStageLabel,
  getProceedingStatusLabel,
  matterEventSchema,
  matterNoteSchema,
  matterPartySchema,
  proceedingSchema,
  type MatterCategory,
  type MatterEventType,
  type MatterPartyRole,
  type MatterPriority,
  type MatterStatus,
  type ProceedingStage,
  type ProceedingStatus,
} from '../../../shared/matters/matterTypes.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import { useFirmCrm } from '../crm/useFirmCrm.ts';
import { useFirmDocuments } from '../documents/useFirmDocuments.ts';
import { useFirmFinance } from '../finance/useFirmFinance.ts';
import { useFirmSchedule } from '../schedule/useFirmSchedule.ts';
import {
  addCaseReference,
  addMatterParty,
  addMatterProceeding,
  addMatterTimelineEvent,
  createMatterInternalNote,
  createMatterWorkspace,
  generateDefaultInternalRef,
  getTodayJalaliYmd,
  promoteTemporaryMatter,
  toggleMatterInternalNotePin,
  transitionMatterStatus,
  updateMatterTeamAndPortal,
  type MatterDoc,
} from './matterService.ts';
import { useFirmMatters } from './useFirmMatters.ts';

function matterStatusTone(status: MatterStatus): StatusTone {
  if (status === 'ACTIVE') return 'success';
  if (status === 'CLOSED' || status === 'ARCHIVED') return 'neutral';
  if (status === 'SUSPENDED') return 'danger';
  if (status === 'PENDING_CLIENT' || status === 'PENDING_COURT' || status === 'APPEAL') {
    return 'warning';
  }
  return 'info';
}

function matterPriorityTone(priority: MatterPriority): StatusTone {
  if (priority === 'URGENT') return 'danger';
  if (priority === 'HIGH') return 'warning';
  if (priority === 'NORMAL') return 'info';
  return 'neutral';
}

function proceedingStatusTone(status: ProceedingStatus): StatusTone {
  if (status === 'OPEN') return 'info';
  if (status === 'DECIDED') return 'success';
  if (status === 'STAYED') return 'warning';
  return 'neutral';
}

export function MattersSection({
  autoOpenCreateSignal,
}: {
  autoOpenCreateSignal?: number;
} = {}) {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { clients, departments } = useFirmCrm();
  const { invoices } = useFirmFinance('staff');
  const { tasks, deadlines } = useFirmSchedule('staff');
  const { documents } = useFirmDocuments(null, 'staff');
  const { notify } = useToast();
  const { locale, t, localizeError, formatDateTime, formatDigits } = useI18n();

  const [selectedMatterId, setSelectedMatterId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<
    'overview' | 'proceedings' | 'parties' | 'timeline' | 'notes'
  >('overview');

  const {
    loadingMatters,
    loadingDetails,
    matters,
    proceedings,
    caseReferences,
    parties,
    events,
    notes,
  } = useFirmMatters(selectedMatterId, 'staff');

  // List filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MatterStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MatterCategory>('ALL');
  const [tempFilter, setTempFilter] = useState<'ALL' | 'TEMP' | 'FORMAL'>('ALL');

  // Create Matter Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [creatingMatter, setCreatingMatter] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<MatterCategory>('CIVIL');
  const [newIsTemporary, setNewIsTemporary] = useState(true);
  const [newInternalRef, setNewInternalRef] = useState(() => generateDefaultInternalRef(true));
  const [newInitialStatus, setNewInitialStatus] = useState<'DRAFT' | 'INTAKE' | 'UNDER_REVIEW' | 'ACTIVE'>('INTAKE');
  const [newPriority, setNewPriority] = useState<MatterPriority>('NORMAL');
  const [newClientId, setNewClientId] = useState('');
  const [newClientName, setNewClientName] = useState('');
  const [newLeadLawyerUid, setNewLeadLawyerUid] = useState('');
  const [newJurisdiction, setNewJurisdiction] = useState('');
  const [newDepartmentName, setNewDepartmentName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPortalVisible, setNewPortalVisible] = useState(false);
  const [newPortalClientUid, setNewPortalClientUid] = useState('');

  // Status Transition Dialog
  const [transitionOpen, setTransitionOpen] = useState(false);
  const [nextStatus, setNextStatus] = useState<MatterStatus>('ACTIVE');
  const [transitionReason, setTransitionReason] = useState('');
  const [transitionClientVisible, setTransitionClientVisible] = useState(true);
  const [transitioning, setTransitioning] = useState(false);
  const [promoting, setPromoting] = useState(false);

  // Team & Portal Edit State
  const [editPriority, setEditPriority] = useState<MatterPriority>('NORMAL');
  const [editLeadUid, setEditLeadUid] = useState('');
  const [editAssignedUids, setEditAssignedUids] = useState<string[]>([]);
  const [editPortalVisible, setEditPortalVisible] = useState(false);
  const [editPortalUid, setEditPortalUid] = useState('');
  const [editJurisdiction, setEditJurisdiction] = useState('');
  const [editDept, setEditDept] = useState('');
  const [savingTeam, setSavingTeam] = useState(false);

  // Proceeding form
  const [procStage, setProcStage] = useState<ProceedingStage>('FIRST_INSTANCE');
  const [procTitle, setProcTitle] = useState('');
  const [procCourt, setProcCourt] = useState('');
  const [procBranch, setProcBranch] = useState('');
  const [procCity, setProcCity] = useState('');
  const [procStatus, setProcStatus] = useState<ProceedingStatus>('OPEN');
  const [procClientVisible, setProcClientVisible] = useState(true);
  const [savingProc, setSavingProc] = useState(false);

  // CaseReference form
  const [refProceedingId, setRefProceedingId] = useState('');
  const [refOfficialNo, setRefOfficialNo] = useState('');
  const [refArchiveNo, setRefArchiveNo] = useState('');
  const [refTrackingCode, setRefTrackingCode] = useState('');
  const [refCourt, setRefCourt] = useState('');
  const [refBranch, setRefBranch] = useState('');
  const [refIsPrimary, setRefIsPrimary] = useState(true);
  const [refClientVisible, setRefClientVisible] = useState(true);
  const [savingRef, setSavingRef] = useState(false);

  // Matter Party form
  const [partyName, setPartyName] = useState('');
  const [partyRole, setPartyRole] = useState<MatterPartyRole>('OPPOSING_PARTY');
  const [partyNationalId, setPartyNationalId] = useState('');
  const [partyNotes, setPartyNotes] = useState('');
  const [savingParty, setSavingParty] = useState(false);

  // Matter Timeline Event form
  const [evtType, setEvtType] = useState<MatterEventType>('FILING_SUBMITTED');
  const [evtTitle, setEvtTitle] = useState('');
  const [evtDescription, setEvtDescription] = useState('');
  const [evtDateJalali, setEvtDateJalali] = useState(() => getTodayJalaliYmd());
  const [evtClientVisible, setEvtClientVisible] = useState(false);
  const [savingEvent, setSavingEvent] = useState(false);

  // Internal Note form
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [notePinned, setNotePinned] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  const staffLawyers = useMemo(
    () =>
      firmMemberships.filter(
        (m) => m.status === 'ACTIVE' && isStaffRoleList(m.roles),
      ),
    [firmMemberships],
  );

  const portalClientMembers = useMemo(
    () =>
      firmMemberships.filter(
        (m) => m.status === 'ACTIVE' && m.roles.includes('CLIENT'),
      ),
    [firmMemberships],
  );

  const filteredMatters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matters.filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && m.category !== categoryFilter) return false;
      if (tempFilter === 'TEMP' && !m.isTemporary) return false;
      if (tempFilter === 'FORMAL' && m.isTemporary) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.internalRef.toLowerCase().includes(q) ||
        m.primaryClientName.toLowerCase().includes(q) ||
        m.leadLawyerName.toLowerCase().includes(q)
      );
    });
  }, [matters, searchQuery, statusFilter, categoryFilter, tempFilter]);

  const activeMatter = useMemo(
    () => matters.find((m) => m.matterId === selectedMatterId) ?? null,
    [matters, selectedMatterId],
  );

  const { requestDelete, DeleteConfirmModal } = useTrashableDelete((deleted) => {
    if (deleted.resourceType === 'MATTER' && selectedMatterId === deleted.docId) {
      setSelectedMatterId(null);
    }
  });

  useEffect(() => {
    if (
      autoOpenCreateSignal &&
      autoOpenCreateSignal > 0 &&
      user &&
      activeFirm &&
      activeMembership &&
      hasPermission(activeMembership.roles, 'matter.write')
    ) {
      setSelectedMatterId(null);
      setNewTitle('');
      setNewCategory('CIVIL');
      setNewIsTemporary(true);
      setNewInternalRef(generateDefaultInternalRef(true));
      setNewInitialStatus('INTAKE');
      setNewPriority('NORMAL');
      setNewClientId('');
      setNewClientName('');
      setNewLeadLawyerUid(staffLawyers[0]?.uid ?? user.uid);
      setNewJurisdiction('');
      setNewDepartmentName(departments.find((d) => d.status === 'ACTIVE')?.name ?? '');
      setNewDescription('');
      setNewPortalVisible(false);
      setNewPortalClientUid('');
      setCreateOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenCreateSignal]);

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const canWrite = hasPermission(activeMembership.roles, 'matter.write');
  const canTransition = hasPermission(activeMembership.roles, 'matter.transition');
  const canReadNotes = hasPermission(activeMembership.roles, 'matter.notes.read');
  const canWriteNotes = hasPermission(activeMembership.roles, 'matter.notes.write');
  const isAdminRole = activeMembership.roles.some((r) => r === 'FIRM_OWNER' || r === 'FIRM_ADMIN');
  const actorName = profile?.displayName ?? user.email ?? t('matters.defaultActor');

  const openMatterDetail = (matter: MatterDoc) => {
    setSelectedMatterId(matter.matterId);
    setDetailTab('overview');
    setEditPriority(matter.priority);
    setEditLeadUid(matter.leadLawyerUid);
    setEditAssignedUids(matter.assignedLawyerUids);
    setEditPortalVisible(matter.clientPortalVisible);
    setEditPortalUid(matter.linkedClientPortalUid ?? '');
    setEditJurisdiction(matter.jurisdiction ?? '');
    setEditDept(matter.departmentName ?? '');
  };

  const openCreateModal = () => {
    setNewTitle('');
    setNewCategory('CIVIL');
    setNewIsTemporary(true);
    setNewInternalRef(generateDefaultInternalRef(true));
    setNewInitialStatus('INTAKE');
    setNewPriority('NORMAL');
    setNewClientId('');
    setNewClientName('');
    setNewLeadLawyerUid(staffLawyers[0]?.uid ?? user.uid);
    setNewJurisdiction('');
    setNewDepartmentName(departments.find((d) => d.status === 'ACTIVE')?.name ?? '');
    setNewDescription('');
    setNewPortalVisible(false);
    setNewPortalClientUid('');
    setCreateOpen(true);
  };

  const handleCreateMatter = async (e: React.FormEvent) => {
    e.preventDefault();
    const leadMember = staffLawyers.find((m) => m.uid === (newLeadLawyerUid || user.uid));
    const leadName = leadMember?.memberDisplayName ?? actorName;
    const effectiveLeadUid = leadMember?.uid ?? user.uid;

    const parsed = createMatterSchema.safeParse({
      title: newTitle,
      category: newCategory,
      isTemporary: newIsTemporary,
      internalRef: newInternalRef,
      initialStatus: newInitialStatus,
      priority: newPriority,
      jurisdiction: newJurisdiction,
      departmentName: newDepartmentName,
      description: newDescription,
      primaryClientId: newClientId || undefined,
      primaryClientName: newClientName,
      leadLawyerUid: effectiveLeadUid,
      leadLawyerName: leadName,
      clientPortalVisible: newPortalVisible,
      linkedClientPortalUid: newPortalClientUid || undefined,
    });

    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('matters.createValidationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }

    setCreatingMatter(true);
    try {
      const createdId = await createMatterWorkspace(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        {
          ...parsed.data,
          assignedLawyerUids: [parsed.data.leadLawyerUid],
          assignedLawyerNames: [parsed.data.leadLawyerName],
        },
        undefined,
        locale,
      );
      setCreateOpen(false);
      notify({
        tone: 'success',
        title: t('matters.createdTitle'),
        description: t('matters.createdDesc', { ref: parsed.data.internalRef }),
      });
      setSelectedMatterId(createdId);
      setDetailTab('overview');
    } catch (err) {
      notify({
        tone: 'error',
        title: t('matters.createErrTitle'),
        description: localizeError(err, 'matters.createErrDefault'),
      });
    } finally {
      setCreatingMatter(false);
    }
  };

  const openTransitionDialog = (matter: MatterDoc) => {
    const allowed = ALLOWED_MATTER_TRANSITIONS[matter.status] ?? [];
    setNextStatus(allowed[0] ?? 'ACTIVE');
    setTransitionReason('');
    setTransitionClientVisible(matter.clientPortalVisible);
    setTransitionOpen(true);
  };

  const handleConfirmTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatter) return;
    setTransitioning(true);
    try {
      await transitionMatterStatus(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMembership.roles,
        activeMatter,
        nextStatus,
        transitionReason,
        transitionClientVisible,
        undefined,
        locale,
      );
      setTransitionOpen(false);
      notify({
        tone: 'success',
        title: t('matters.transDoneTitle'),
        description: t('matters.transDoneDesc', {
          status: getMatterStatusLabel(nextStatus, locale),
        }),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('matters.transErrTitle'),
        description: localizeError(err, 'matters.transErrDefault'),
      });
    } finally {
      setTransitioning(false);
    }
  };

  const handlePromoteFormal = async () => {
    if (!activeMatter || !activeMatter.isTemporary) return;
    setPromoting(true);
    try {
      await promoteTemporaryMatter(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMatter,
        undefined,
        locale,
      );
      notify({
        tone: 'success',
        title: t('matters.promoteDoneTitle'),
        description: t('matters.promoteDoneDesc'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('matters.promoteErrTitle'),
        description: localizeError(err),
      });
    } finally {
      setPromoting(false);
    }
  };

  const handleSaveTeamAndPortal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatter) return;

    const lead = staffLawyers.find((m) => m.uid === editLeadUid) ?? staffLawyers[0];
    if (!lead) return;

    const combinedUids = Array.from(new Set([lead.uid, ...editAssignedUids])).slice(0, 15);
    const combinedNames = combinedUids.map(
      (uid) =>
        staffLawyers.find((m) => m.uid === uid)?.memberDisplayName ??
        t('matters.defaultLawyerName'),
    );

    setSavingTeam(true);
    try {
      await updateMatterTeamAndPortal(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMatter,
        {
          priority: editPriority,
          leadLawyerUid: lead.uid,
          leadLawyerName: lead.memberDisplayName,
          assignedLawyerUids: combinedUids,
          assignedLawyerNames: combinedNames,
          clientPortalVisible: editPortalVisible,
          linkedClientPortalUid: editPortalUid || undefined,
          jurisdiction: editJurisdiction,
          departmentName: editDept,
        },
        undefined,
        locale,
      );
      notify({ tone: 'success', title: t('matters.teamSavedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('matters.teamErrTitle'),
        description: localizeError(err),
      });
    } finally {
      setSavingTeam(false);
    }
  };

  const handleAddProceeding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatter) return;

    const parsed = proceedingSchema.safeParse({
      stage: procStage,
      title: procTitle,
      courtName: procCourt,
      branchName: procBranch,
      city: procCity,
      status: procStatus,
      clientVisible: procClientVisible,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('matters.procValidationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }

    setSavingProc(true);
    try {
      const pid = await addMatterProceeding(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMatter,
        parsed.data,
        undefined,
        locale,
      );
      setProcTitle('');
      setProcCourt('');
      setProcBranch('');
      setProcCity('');
      setRefProceedingId(pid);
      notify({ tone: 'success', title: t('matters.procAddedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('matters.procErrTitle'),
        description: localizeError(err),
      });
    } finally {
      setSavingProc(false);
    }
  };

  const handleAddCaseReference = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatter) return;

    const targetProcId = refProceedingId || proceedings[0]?.proceedingId || '';
    const parsed = caseReferenceSchema.safeParse({
      proceedingId: targetProcId,
      officialCaseNumber: toLatinDigits(refOfficialNo),
      courtArchiveNumber: toLatinDigits(refArchiveNo),
      cmsTrackingCode: toLatinDigits(refTrackingCode),
      courtName: refCourt,
      branchName: refBranch,
      isPrimary: refIsPrimary,
      clientVisible: refClientVisible,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('matters.refValidationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('matters.refValidationDefault'),
        ),
      });
      return;
    }

    setSavingRef(true);
    try {
      await addCaseReference(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMatter,
        parsed.data,
        undefined,
        locale,
      );
      setRefOfficialNo('');
      setRefArchiveNo('');
      setRefTrackingCode('');
      setRefCourt('');
      setRefBranch('');
      notify({ tone: 'success', title: t('matters.refAddedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('matters.refErrTitle'),
        description: localizeError(err),
      });
    } finally {
      setSavingRef(false);
    }
  };

  const handleAddParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatter) return;

    const parsed = matterPartySchema.safeParse({
      fullName: partyName,
      partyRole,
      nationalId: toLatinDigits(partyNationalId),
      notes: partyNotes,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('matters.partyValidationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }

    setSavingParty(true);
    try {
      await addMatterParty(activeFirm, firmMemberships, user.uid, activeMatter, parsed.data);
      setPartyName('');
      setPartyNationalId('');
      setPartyNotes('');
      notify({ tone: 'success', title: t('matters.partyAddedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('matters.partyErrTitle'),
        description: localizeError(err),
      });
    } finally {
      setSavingParty(false);
    }
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatter) return;

    const parsed = matterEventSchema.safeParse({
      eventType: evtType,
      title: evtTitle,
      description: evtDescription,
      occurredDateJalali: toLatinDigits(evtDateJalali),
      clientVisible: evtClientVisible,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('matters.eventValidationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }

    setSavingEvent(true);
    try {
      await addMatterTimelineEvent(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMatter,
        parsed.data,
      );
      setEvtTitle('');
      setEvtDescription('');
      notify({ tone: 'success', title: t('matters.eventAddedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('matters.eventErrTitle'),
        description: localizeError(err),
      });
    } finally {
      setSavingEvent(false);
    }
  };

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatter) return;

    const parsed = matterNoteSchema.safeParse({
      title: noteTitle,
      content: noteContent,
      isPinned: notePinned,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('matters.noteValidationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }

    setSavingNote(true);
    try {
      await createMatterInternalNote(
        activeFirm,
        firmMemberships,
        user.uid,
        actorName,
        activeMatter,
        parsed.data,
      );
      setNoteTitle('');
      setNoteContent('');
      setNotePinned(false);
      notify({ tone: 'success', title: t('matters.noteAddedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('matters.noteErrTitle'),
        description: localizeError(err),
      });
    } finally {
      setSavingNote(false);
    }
  };

  const columns: ColumnDef<MatterDoc>[] = [
    {
      key: 'ref',
      header: t('matters.colRef'),
      sortValue: (row) => row.internalRef,
      render: (row) => (
        <div className="flex flex-col gap-1">
          <span className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            {row.internalRef}
          </span>
          <StatusBadge
            tone={row.isTemporary ? 'warning' : 'success'}
            label={row.isTemporary ? t('matters.typeTemp') : t('matters.typeFormal')}
          />
        </div>
      ),
    },
    {
      key: 'title',
      header: t('matters.colTitle'),
      sortValue: (row) => row.title,
      render: (row) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{row.title}</p>
            <TestDataBadge id={row.matterId} />
          </div>
          <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-0.5">
            {t('matters.clientLabel', {
              name: row.primaryClientName,
              category: getMatterCategoryLabel(row.category, locale),
            })}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: t('matters.colStatus'),
      sortValue: (row) => row.status,
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge
            tone={matterStatusTone(row.status)}
            label={getMatterStatusLabel(row.status, locale)}
          />
          <StatusBadge
            tone={matterPriorityTone(row.priority)}
            label={getMatterPriorityLabel(row.priority, locale)}
          />
        </div>
      ),
    },
    {
      key: 'lawyer',
      header: t('matters.colLawyer'),
      sortValue: (row) => row.leadLawyerName,
      render: (row) => (
        <div className="text-xs">
          <p className="text-[#0F172A] dark:text-[#F4EFE6]">{row.leadLawyerName}</p>
          <p className="text-[#526071] dark:text-[#9AA8BA] mt-0.5">
            {row.clientPortalVisible ? t('matters.portalVisibleYes') : t('matters.portalVisibleNo')}
          </p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: t('matters.colActions'),
      align: 'end',
      render: (row) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button size="sm" variant="outline" onClick={() => openMatterDetail(row)}>
            {t('matters.openMatterBtn')}
          </Button>
          {canWrite && (row.createdByUid === user.uid || isAdminRole) && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('matters.deleteMatterAria', { title: row.title })}
              className="text-[#991B1B] dark:text-[#FCA5A5]"
              icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() =>
                requestDelete({
                  resourceType: 'MATTER',
                  collectionPath: `firms/${activeFirm.firmId}/matters`,
                  docId: row.matterId,
                  title: `${row.internalRef} — ${row.title}`,
                  record: row as unknown as Record<string, unknown>,
                  dependencyContext: { invoices, tasks, deadlines, documents },
                })
              }
            >
              {t('common.delete')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  // --- Detail View ---
  if (activeMatter) {
    const allowedTransitions = ALLOWED_MATTER_TRANSITIONS[activeMatter.status] ?? [];
    const reasonRequired = requiresTransitionReason(activeMatter.status, nextStatus);

    return (
      <div className="flex flex-col gap-6">
        <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<ArrowRight className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />}
                  onClick={() => setSelectedMatterId(null)}
                >
                  {t('matters.backToList')}
                </Button>
                <span className="font-mono text-xs px-2.5 py-0.5 rounded-sm border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('matters.internalRefLabel', { ref: activeMatter.internalRef })}
                </span>
                <StatusBadge
                  tone={activeMatter.isTemporary ? 'warning' : 'success'}
                  label={activeMatter.isTemporary ? t('matters.typeTempLong') : t('matters.typeFormalLong')}
                />
                <StatusBadge
                  tone={matterStatusTone(activeMatter.status)}
                  label={getMatterStatusLabel(activeMatter.status, locale)}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {activeMatter.title}
                </h2>
                <TestDataBadge id={activeMatter.matterId} />
              </div>
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                {t('matters.detailMeta', {
                  client: activeMatter.primaryClientName,
                  category: getMatterCategoryLabel(activeMatter.category, locale),
                  lawyer: activeMatter.leadLawyerName,
                })}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canTransition && activeMatter.isTemporary && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={promoting}
                  icon={<FileCheck2 className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handlePromoteFormal()}
                >
                  {t('matters.promoteBtn')}
                </Button>
              )}
              {canTransition && allowedTransitions.length > 0 && (
                <Button
                  size="sm"
                  icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => openTransitionDialog(activeMatter)}
                >
                  {t('matters.transitionBtn')}
                </Button>
              )}
              {canWrite && (activeMatter.createdByUid === user.uid || isAdminRole) && (
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                  onClick={() =>
                    requestDelete({
                      resourceType: 'MATTER',
                      collectionPath: `firms/${activeFirm.firmId}/matters`,
                      docId: activeMatter.matterId,
                      title: `${activeMatter.internalRef} — ${activeMatter.title}`,
                      record: activeMatter as unknown as Record<string, unknown>,
                      dependencyContext: { invoices, tasks, deadlines, documents },
                    })
                  }
                >
                  {t('matters.deleteBtn')}
                </Button>
              )}
            </div>
          </div>

          {activeMatter.isTemporary && (
            <div className="mt-4 rounded-md border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] px-4 py-3 text-xs text-[#7D5A1D] dark:text-[#E5C17A]">
              {t('matters.tempBannerPrefix')}
              <strong>{t('matters.tempBannerStrong')}</strong>
              {t('matters.tempBannerMid')}
              <span className="font-mono font-semibold">{activeMatter.internalRef}</span>
              {t('matters.tempBannerSuffix')}
            </div>
          )}

          {/* Hairline Tab Strip */}
          <div
            role="tablist"
            aria-label={t('matters.tabsAria')}
            className="mt-6 flex flex-wrap items-center gap-6 border-b border-[#DFD9CB] dark:border-[#222E42]"
          >
            {(
              [
                ['overview', t('matters.tabOverview'), <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />],
                ['proceedings', t('matters.tabProceedings', { count: proceedings.length }), <Gavel className="h-3.5 w-3.5" aria-hidden="true" />],
                ['parties', t('matters.tabParties', { count: parties.length }), <Users className="h-3.5 w-3.5" aria-hidden="true" />],
                ['timeline', t('matters.tabTimeline', { count: events.length }), <History className="h-3.5 w-3.5" aria-hidden="true" />],
                ['notes', t('matters.tabNotes', { count: notes.length }), <Lock className="h-3.5 w-3.5" aria-hidden="true" />],
              ] as const
            ).map(([tabKey, label, icon]) => (
              <button
                key={tabKey}
                type="button"
                role="tab"
                aria-selected={detailTab === tabKey}
                onClick={() => setDetailTab(tabKey)}
                className={`inline-flex items-center gap-1.5 pb-2.5 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer whitespace-nowrap ${
                  detailTab === tabKey
                    ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                    : 'border-transparent text-[#526071] dark:text-[#9AA8BA] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
                }`}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Tab 1: Overview, Assignments & Portal Link */}
        {detailTab === 'overview' && (
          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6] mb-1">
              {t('matters.overviewTitle')}
            </h3>
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mb-5">
              {t('matters.overviewDesc')}
            </p>

            {activeMatter.description && (
              <div className="mb-5 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-4 text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                {activeMatter.description}
              </div>
            )}

            {activeMatter.lastTransitionReason && (
              <div className="mb-5 rounded-md border border-[#DFD9CB] dark:border-[#222E42] px-4 py-3 text-xs text-[#414E61] dark:text-[#CBD5E1]">
                <strong>{t('matters.lastReasonPrefix')}</strong> {activeMatter.lastTransitionReason}
              </div>
            )}

            <form onSubmit={handleSaveTeamAndPortal} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Select
                label={t('matters.fieldPriority')}
                value={editPriority}
                disabled={!canWrite}
                onChange={(e) => setEditPriority(e.target.value as MatterPriority)}
                options={MATTER_PRIORITIES.map((p) => ({
                  value: p,
                  label: getMatterPriorityLabel(p, locale),
                }))}
              />
              <Select
                label={t('matters.fieldLeadLawyer')}
                value={editLeadUid}
                disabled={!canWrite}
                onChange={(e) => setEditLeadUid(e.target.value)}
                options={staffLawyers.map((m) => ({
                  value: m.uid,
                  label: m.memberDisplayName,
                }))}
              />
              <Input
                label={t('matters.fieldJurisdiction')}
                value={editJurisdiction}
                disabled={!canWrite}
                onChange={(e) => setEditJurisdiction(e.target.value)}
                placeholder={t('matters.fieldJurisdictionPlaceholder')}
              />
              <Input
                label={t('matters.fieldDept')}
                value={editDept}
                disabled={!canWrite}
                onChange={(e) => setEditDept(e.target.value)}
                placeholder={t('matters.fieldDeptPlaceholder')}
              />

              <div className="md:col-span-2 flex flex-col gap-2 pt-2">
                <span className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('matters.assignedTeamLabel')}
                </span>
                <div className="flex flex-wrap gap-3">
                  {staffLawyers.map((member) => {
                    const checked = editAssignedUids.includes(member.uid);
                    return (
                      <label
                        key={member.uid}
                        className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          disabled={!canWrite}
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setEditAssignedUids((prev) => Array.from(new Set([...prev, member.uid])));
                            } else {
                              setEditAssignedUids((prev) => prev.filter((id) => id !== member.uid));
                            }
                          }}
                          className="accent-[#8C6623] dark:accent-[#D1AA63]"
                        />
                        <span>{member.memberDisplayName}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="md:col-span-2 rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-4 flex flex-col gap-3">
                <label className="inline-flex items-center gap-2 text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={editPortalVisible}
                    onChange={(e) => setEditPortalVisible(e.target.checked)}
                    className="accent-[#8C6623] dark:accent-[#D1AA63]"
                  />
                  <span>{t('matters.portalToggleLabel')}</span>
                </label>
                <Select
                  label={t('matters.portalAccountLabel')}
                  value={editPortalUid}
                  disabled={!canWrite}
                  onChange={(e) => setEditPortalUid(e.target.value)}
                  options={[
                    { value: '', label: t('matters.portalAccountNone') },
                    ...portalClientMembers.map((m) => ({
                      value: m.uid,
                      label: `${m.memberDisplayName} (${m.memberEmail})`,
                    })),
                  ]}
                />
                <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                  {t('matters.portalIsolationNote')}
                </p>
              </div>

              {canWrite && (
                <div className="md:col-span-2 flex justify-end">
                  <Button type="submit" loading={savingTeam}>
                    {t('matters.saveTeamBtn')}
                  </Button>
                </div>
              )}
            </form>
          </section>
        )}

        {/* Tab 2: Proceedings & CaseReferences */}
        {detailTab === 'proceedings' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5">
              <div>
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('matters.procTitle')}
                </h3>
                <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
                  {t('matters.procDesc')}
                </p>
              </div>

              {proceedings.length === 0 ? (
                <EmptyState
                  icon={<Gavel className="h-5 w-5" aria-hidden="true" />}
                  title={t('matters.procEmptyTitle')}
                  description={t('matters.procEmptyDesc')}
                />
              ) : (
                <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                  {proceedings.map((proc) => (
                    <div key={proc.proceedingId} className="py-3 flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-sm text-[#0F172A] dark:text-[#F4EFE6]">
                            {proc.title}
                          </span>
                          <TestDataBadge id={proc.proceedingId} />
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge
                            tone={proceedingStatusTone(proc.status)}
                            label={getProceedingStatusLabel(proc.status, locale)}
                          />
                          {canWrite && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t('matters.procDeleteAria', { title: proc.title })}
                              className="text-[#991B1B] dark:text-[#FCA5A5]"
                              icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                              onClick={() =>
                                requestDelete({
                                  resourceType: 'MATTER_PROCEEDING',
                                  collectionPath: `firms/${activeFirm.firmId}/matters/${activeMatter.matterId}/proceedings`,
                                  docId: proc.proceedingId,
                                  title: proc.title,
                                  record: proc as unknown as Record<string, unknown>,
                                  dependencyContext: { caseReferences },
                                })
                              }
                            >
                              {t('common.delete')}
                            </Button>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                        {t('matters.procMeta', {
                          stage: getProceedingStageLabel(proc.stage, locale),
                          court: proc.courtName,
                        })}
                        {proc.branchName ? t('matters.procBranchSuffix', { branch: proc.branchName }) : ''}
                        {proc.city ? ` (${proc.city})` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {canWrite && (
                <form
                  onSubmit={handleAddProceeding}
                  className="pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-col gap-3"
                >
                  <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                    {t('matters.procAddTitle')}
                  </p>
                  <Select
                    label={t('matters.procStageLabel')}
                    value={procStage}
                    onChange={(e) => setProcStage(e.target.value as ProceedingStage)}
                    options={PROCEEDING_STAGES.map((s) => ({
                      value: s,
                      label: getProceedingStageLabel(s, locale),
                    }))}
                  />
                  <Input
                    label={t('matters.procTitleLabel')}
                    required
                    value={procTitle}
                    onChange={(e) => setProcTitle(e.target.value)}
                    placeholder={t('matters.procTitlePlaceholder')}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label={t('matters.procCourtLabel')}
                      required
                      value={procCourt}
                      onChange={(e) => setProcCourt(e.target.value)}
                      placeholder={t('matters.procCourtPlaceholder')}
                    />
                    <Input
                      label={t('matters.procBranchLabel')}
                      value={procBranch}
                      onChange={(e) => setProcBranch(e.target.value)}
                      placeholder={t('matters.procBranchPlaceholder')}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label={t('matters.procCityLabel')}
                      value={procCity}
                      onChange={(e) => setProcCity(e.target.value)}
                      placeholder={t('matters.procCityPlaceholder')}
                    />
                    <Select
                      label={t('matters.procStatusLabel')}
                      value={procStatus}
                      onChange={(e) => setProcStatus(e.target.value as ProceedingStatus)}
                      options={PROCEEDING_STATUSES.map((st) => ({
                        value: st,
                        label: getProceedingStatusLabel(st, locale),
                      }))}
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={procClientVisible}
                      onChange={(e) => setProcClientVisible(e.target.checked)}
                      className="accent-[#8C6623] dark:accent-[#D1AA63]"
                    />
                    <span>{t('matters.procClientVisible')}</span>
                  </label>
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" loading={savingProc}>
                      {t('matters.procSubmitBtn')}
                    </Button>
                  </div>
                </form>
              )}
            </section>

            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5">
              <div>
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('matters.refTitle')}
                </h3>
                <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
                  {t('matters.refDesc', { internalRef: activeMatter.internalRef })}
                </p>
              </div>

              {caseReferences.length === 0 ? (
                <EmptyState
                  icon={<Scale className="h-5 w-5" aria-hidden="true" />}
                  title={t('matters.refEmptyTitle')}
                  description={t('matters.refEmptyDesc')}
                />
              ) : (
                <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                  {caseReferences.map((refItem) => (
                    <div key={refItem.referenceId} className="py-3 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                            {refItem.officialCaseNumber}
                          </span>
                          <TestDataBadge id={refItem.referenceId} />
                        </div>
                        <div className="flex items-center gap-2">
                          {refItem.isPrimary && (
                            <StatusBadge tone="success" label={t('matters.refPrimaryBadge')} />
                          )}
                          {canWrite && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t('matters.refDeleteAria', { num: refItem.officialCaseNumber })}
                              className="text-[#991B1B] dark:text-[#FCA5A5]"
                              icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                              onClick={() =>
                                requestDelete({
                                  resourceType: 'CASE_REFERENCE',
                                  collectionPath: `firms/${activeFirm.firmId}/matters/${activeMatter.matterId}/caseReferences`,
                                  docId: refItem.referenceId,
                                  title: refItem.officialCaseNumber,
                                  record: refItem as unknown as Record<string, unknown>,
                                })
                              }
                            >
                              {t('common.delete')}
                            </Button>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
                        {refItem.courtName}
                        {refItem.branchName ? ` — ${refItem.branchName}` : ''}
                        {refItem.courtArchiveNumber
                          ? t('matters.refArchiveSuffix', { archive: refItem.courtArchiveNumber })
                          : ''}
                        {refItem.cmsTrackingCode
                          ? t('matters.refTrackingSuffix', { tracking: refItem.cmsTrackingCode })
                          : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {canWrite && (
                <form
                  onSubmit={handleAddCaseReference}
                  className="pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-col gap-3"
                >
                  <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                    {t('matters.refAddTitle')}
                  </p>
                  <Select
                    label={t('matters.refProcLabel')}
                    value={refProceedingId || proceedings[0]?.proceedingId || ''}
                    onChange={(e) => setRefProceedingId(e.target.value)}
                    options={
                      proceedings.length > 0
                        ? proceedings.map((p) => ({
                            value: p.proceedingId,
                            label: `${p.title} (${p.courtName})`,
                          }))
                        : [{ value: '', label: t('matters.refProcEmptyOption') }]
                    }
                  />
                  <Input
                    label={t('matters.refOfficialLabel')}
                    required
                    dir="ltr"
                    className="text-end font-mono tabular-nums"
                    value={refOfficialNo}
                    onChange={(e) => setRefOfficialNo(e.target.value)}
                    placeholder="1405910002104512"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label={t('matters.refArchiveLabel')}
                      dir="ltr"
                      className="text-end font-mono tabular-nums"
                      value={refArchiveNo}
                      onChange={(e) => setRefArchiveNo(e.target.value)}
                      placeholder="050142"
                    />
                    <Input
                      label={t('matters.refTrackingLabel')}
                      dir="ltr"
                      className="text-end font-mono tabular-nums"
                      value={refTrackingCode}
                      onChange={(e) => setRefTrackingCode(e.target.value)}
                      placeholder="88421044"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label={t('matters.refCourtLabel')}
                      required
                      value={refCourt}
                      onChange={(e) => setRefCourt(e.target.value)}
                      placeholder={t('matters.refCourtPlaceholder')}
                    />
                    <Input
                      label={t('matters.refBranchLabel')}
                      value={refBranch}
                      onChange={(e) => setRefBranch(e.target.value)}
                      placeholder={t('matters.refBranchPlaceholder')}
                    />
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs text-[#334155] dark:text-[#CBD5E1]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={refIsPrimary}
                        onChange={(e) => setRefIsPrimary(e.target.checked)}
                        className="accent-[#8C6623] dark:accent-[#D1AA63]"
                      />
                      <span>{t('matters.refIsPrimaryLabel')}</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={refClientVisible}
                        onChange={(e) => setRefClientVisible(e.target.checked)}
                        className="accent-[#8C6623] dark:accent-[#D1AA63]"
                      />
                      <span>{t('matters.refClientVisibleLabel')}</span>
                    </label>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      loading={savingRef}
                      disabled={proceedings.length === 0}
                    >
                      {t('matters.refSubmitBtn')}
                    </Button>
                  </div>
                </form>
              )}
            </section>
          </div>
        )}

        {/* Tab 3: Matter Parties (Staff Only) */}
        {detailTab === 'parties' && (
          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5">
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('matters.partiesTitle')}
              </h3>
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
                {t('matters.partiesDesc')}
              </p>
            </div>

            {parties.length === 0 ? (
              <EmptyState title={t('matters.partiesEmptyTitle')} description={t('matters.partiesEmptyDesc')} />
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {parties.map((p) => (
                  <div key={p.partyId} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-medium text-sm text-[#0F172A] dark:text-[#F4EFE6]">
                          {p.fullName}
                        </p>
                        <TestDataBadge id={p.partyId} />
                      </div>
                      <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-0.5">
                        {p.nationalId
                          ? t('matters.partyNationalId', { nid: formatDigits(p.nationalId) })
                          : t('matters.partyNoNationalId')}
                        {p.notes ? ` · ${p.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge
                        tone={p.partyRole === 'OPPOSING_PARTY' ? 'danger' : 'info'}
                        label={getMatterPartyRoleLabel(p.partyRole, locale)}
                      />
                      {canWrite && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('matters.partyDeleteAria', { name: p.fullName })}
                          className="text-[#991B1B] dark:text-[#FCA5A5]"
                          icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                          onClick={() =>
                            requestDelete({
                              resourceType: 'MATTER_PARTY',
                              collectionPath: `firms/${activeFirm.firmId}/matters/${activeMatter.matterId}/parties`,
                              docId: p.partyId,
                              title: p.fullName,
                              record: p as unknown as Record<string, unknown>,
                            })
                          }
                        >
                          {t('common.delete')}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {canWrite && (
              <form
                onSubmit={handleAddParty}
                className="pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                <Input
                  label={t('matters.partyNameLabel')}
                  required
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  placeholder={t('matters.partyNamePlaceholder')}
                />
                <Select
                  label={t('matters.partyRoleLabel')}
                  value={partyRole}
                  onChange={(e) => setPartyRole(e.target.value as MatterPartyRole)}
                  options={MATTER_PARTY_ROLES.map((r) => ({
                    value: r,
                    label: getMatterPartyRoleLabel(r, locale),
                  }))}
                />
                <Input
                  label={t('matters.partyNidLabel')}
                  dir="ltr"
                  className="text-end font-mono tabular-nums"
                  value={partyNationalId}
                  onChange={(e) => setPartyNationalId(e.target.value)}
                  placeholder={t('matters.partyNidPlaceholder')}
                />
                <Input
                  label={t('matters.partyNotesLabel')}
                  value={partyNotes}
                  onChange={(e) => setPartyNotes(e.target.value)}
                  placeholder={t('matters.partyNotesPlaceholder')}
                />
                <div className="md:col-span-2 flex justify-end">
                  <Button type="submit" size="sm" loading={savingParty}>
                    {t('matters.partySubmitBtn')}
                  </Button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* Tab 4: Timeline & Status History */}
        {detailTab === 'timeline' && (
          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5">
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('matters.timelineTitle')}
              </h3>
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
                {t('matters.timelineDesc')}
              </p>
            </div>

            {loadingDetails && events.length === 0 ? (
              <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">{t('matters.timelineLoading')}</p>
            ) : events.length === 0 ? (
              <EmptyState title={t('matters.timelineEmptyTitle')} description={t('matters.timelineEmptyDesc')} />
            ) : (
              <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                {events.map((evt) => (
                  <div key={evt.eventId} className="py-3.5 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm text-[#0F172A] dark:text-[#F4EFE6]">
                          {evt.title}
                        </span>
                        <StatusBadge
                          tone={evt.clientVisible ? 'success' : 'neutral'}
                          label={evt.clientVisible ? t('matters.eventVisibleClient') : t('matters.eventInternalOnly')}
                        />
                      </div>
                      <span className="font-mono text-xs text-[#526071] dark:text-[#9AA8BA]">
                        {formatDigits(evt.occurredDateJalali)}
                      </span>
                    </div>
                    <p className="text-xs text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
                      {evt.description}
                    </p>
                    <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                      {t('matters.eventMeta', {
                        type: getMatterEventTypeLabel(evt.eventType, locale),
                        actor: evt.actorName,
                      })}
                      {evt.createdAt ? ` · ${formatDateTime(evt.createdAt.toDate())}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {canWrite && (
              <form
                onSubmit={handleAddEvent}
                className="pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                <Select
                  label={t('matters.eventTypeLabel')}
                  value={evtType}
                  onChange={(e) => setEvtType(e.target.value as MatterEventType)}
                  options={MATTER_EVENT_TYPES.filter((et) => et !== 'STATUS_CHANGE').map((et) => ({
                    value: et,
                    label: getMatterEventTypeLabel(et, locale),
                  }))}
                />
                <Input
                  label={t('matters.eventDateLabel')}
                  dir="ltr"
                  className="text-end font-mono tabular-nums"
                  required
                  value={evtDateJalali}
                  onChange={(e) => setEvtDateJalali(e.target.value)}
                />
                <Input
                  label={t('matters.eventTitleLabel')}
                  required
                  value={evtTitle}
                  onChange={(e) => setEvtTitle(e.target.value)}
                  placeholder={t('matters.eventTitlePlaceholder')}
                />
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={evtClientVisible}
                      onChange={(e) => setEvtClientVisible(e.target.checked)}
                      className="accent-[#8C6623] dark:accent-[#D1AA63]"
                    />
                    <span>{t('matters.eventClientVisibleLabel')}</span>
                  </label>
                </div>
                <div className="md:col-span-2">
                  <Textarea
                    label={t('matters.eventDescLabel')}
                    required
                    value={evtDescription}
                    onChange={(e) => setEvtDescription(e.target.value)}
                    placeholder={t('matters.eventDescPlaceholder')}
                  />
                </div>
                <div className="md:col-span-2 flex justify-end">
                  <Button type="submit" size="sm" loading={savingEvent}>
                    {t('matters.eventSubmitBtn')}
                  </Button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* Tab 5: Strictly Staff-Only Internal Notes */}
        {detailTab === 'notes' && (
          <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5">
            <div className="rounded-md border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] px-4 py-3 flex items-start gap-2.5 text-xs text-[#7D5A1D] dark:text-[#E5C17A]">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong>{t('matters.notesConfidentialTitle')}</strong> {t('matters.notesConfidentialDesc')}
              </span>
            </div>

            {!canReadNotes ? (
              <EmptyState
                icon={<Lock className="h-5 w-5" aria-hidden="true" />}
                title={t('matters.notesRestrictedTitle')}
                description={t('matters.notesRestrictedDesc')}
              />
            ) : (
              <>
                {notes.length === 0 ? (
                  <EmptyState
                    title={t('matters.notesEmptyTitle')}
                    description={t('matters.notesEmptyDesc')}
                  />
                ) : (
                  <div className="flex flex-col divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                    {notes.map((note) => (
                      <div key={note.noteId} className="py-3.5 flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-[#0F172A] dark:text-[#F4EFE6]">
                              {note.title}
                            </span>
                            <TestDataBadge id={note.noteId} />
                            {note.isPinned && (
                              <StatusBadge tone="warning" label={t('matters.notePinnedBadge')} />
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {canWriteNotes && (
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={<Pin className="h-3.5 w-3.5" aria-hidden="true" />}
                                onClick={() =>
                                  void toggleMatterInternalNotePin(
                                    activeFirm,
                                    activeMatter.matterId,
                                    note,
                                  )
                                }
                              >
                                {note.isPinned ? t('matters.noteUnpin') : t('matters.notePin')}
                              </Button>
                            )}
                            {canWrite && (note.authorUid === user.uid || isAdminRole) && (
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={t('matters.noteDeleteAria', { title: note.title })}
                                className="text-[#991B1B] dark:text-[#FCA5A5]"
                                icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                                onClick={() =>
                                  requestDelete({
                                    resourceType: 'MATTER_NOTE',
                                    collectionPath: `firms/${activeFirm.firmId}/matters/${activeMatter.matterId}/notes`,
                                    docId: note.noteId,
                                    title: note.title,
                                    record: note as unknown as Record<string, unknown>,
                                  })
                                }
                              >
                                {t('common.delete')}
                              </Button>
                            )}
                          </div>
                        </div>
                        <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed whitespace-pre-line">
                          {note.content}
                        </p>
                        <p className="text-[11px] text-[#526071] dark:text-[#9AA8BA]">
                          {t('matters.noteAuthor', { author: note.authorName })}
                          {note.createdAt ? ` · ${formatDateTime(note.createdAt.toDate())}` : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {canWriteNotes && (
                  <form
                    onSubmit={handleAddInternalNote}
                    className="pt-4 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-col gap-3"
                  >
                    <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                      {t('matters.noteAddTitle')}
                    </p>
                    <Input
                      label={t('matters.noteTitleLabel')}
                      required
                      value={noteTitle}
                      onChange={(e) => setNoteTitle(e.target.value)}
                      placeholder={t('matters.noteTitlePlaceholder')}
                    />
                    <Textarea
                      label={t('matters.noteContentLabel')}
                      required
                      value={noteContent}
                      onChange={(e) => setNoteContent(e.target.value)}
                      placeholder={t('matters.noteContentPlaceholder')}
                    />
                    <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={notePinned}
                        onChange={(e) => setNotePinned(e.target.checked)}
                        className="accent-[#8C6623] dark:accent-[#D1AA63]"
                      />
                      <span>{t('matters.notePinCheckbox')}</span>
                    </label>
                    <div className="flex justify-end">
                      <Button type="submit" size="sm" loading={savingNote}>
                        {t('matters.noteSubmitBtn')}
                      </Button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>
        )}

        {/* Transition Modal */}
        <Dialog
          open={transitionOpen}
          onClose={() => setTransitionOpen(false)}
          title={t('matters.transDialogTitle')}
          description={t('matters.transDialogDesc', {
            status: getMatterStatusLabel(activeMatter.status, locale),
          })}
          footer={
            <>
              <Button variant="ghost" onClick={() => setTransitionOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" form="matter-transition-form" loading={transitioning}>
                {t('matters.transSubmitBtn')}
              </Button>
            </>
          }
        >
          <form id="matter-transition-form" onSubmit={handleConfirmTransition} className="flex flex-col gap-4">
            <Select
              label={t('matters.transNextLabel')}
              value={nextStatus}
              onChange={(e) => setNextStatus(e.target.value as MatterStatus)}
              options={allowedTransitions.map((st) => ({
                value: st,
                label: getMatterStatusLabel(st, locale),
              }))}
            />
            <Textarea
              label={reasonRequired ? t('matters.transReasonRequired') : t('matters.transReasonOptional')}
              required={reasonRequired}
              value={transitionReason}
              onChange={(e) => setTransitionReason(e.target.value)}
              placeholder={t('matters.transReasonPlaceholder')}
            />
            <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={transitionClientVisible}
                onChange={(e) => setTransitionClientVisible(e.target.checked)}
                className="accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <span>{t('matters.transClientVisible')}</span>
            </label>
          </form>
        </Dialog>
        {DeleteConfirmModal}
      </div>
    );
  }

  // --- List View ---
  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('matters.titleCount', { count: matters.length })}
            </h2>
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA] mt-1">
              {t('matters.subtitle')}
            </p>
          </div>
          {canWrite && (
            <Button
              size="sm"
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={openCreateModal}
            >
              {t('matters.newBtn')}
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-5 mb-5">
          <div className="relative">
            <Search
              className="h-4 w-4 text-[#526071] dark:text-[#9AA8BA] absolute top-3 start-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label={t('matters.searchAria')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('matters.searchPlaceholder')}
              className="w-full min-h-[42px] ps-9 pe-3 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-sm text-[#0F172A] dark:text-[#F4EFE6] placeholder:text-[#526071]/70 focus:outline-none focus:border-[#8C6623] focus:ring-2 focus:ring-[#8C6623]/20"
            />
          </div>
          <Select
            label=""
            aria-label={t('matters.statusFilterAria')}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | MatterStatus)}
            options={[
              { value: 'ALL', label: t('matters.statusFilterAll') },
              ...MATTER_STATUSES.map((st) => ({
                value: st,
                label: getMatterStatusLabel(st, locale),
              })),
            ]}
          />
          <Select
            label=""
            aria-label={t('matters.categoryFilterAria')}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | MatterCategory)}
            options={[
              { value: 'ALL', label: t('matters.categoryFilterAll') },
              ...MATTER_CATEGORIES.map((cat) => ({
                value: cat,
                label: getMatterCategoryLabel(cat, locale),
              })),
            ]}
          />
          <Select
            label=""
            aria-label={t('matters.tempFilterAria')}
            value={tempFilter}
            onChange={(e) => setTempFilter(e.target.value as 'ALL' | 'TEMP' | 'FORMAL')}
            options={[
              { value: 'ALL', label: t('matters.tempFilterAll') },
              { value: 'TEMP', label: t('matters.tempFilterTemp') },
              { value: 'FORMAL', label: t('matters.tempFilterFormal') },
            ]}
          />
        </div>

        <DataTable
          columns={columns}
          rows={filteredMatters}
          rowKey={(row) => row.matterId}
          loading={loadingMatters}
          emptyTitle={t('matters.emptyTitle')}
          emptyDescription={t('matters.emptyDesc')}
        />
      </section>

      {/* Create Matter Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="lg"
        title={t('matters.createDialogTitle')}
        description={t('matters.createDialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-matter-form" loading={creatingMatter}>
              {t('matters.createSubmitBtn')}
            </Button>
          </>
        }
      >
        <form id="create-matter-form" onSubmit={handleCreateMatter} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <Input
              label={t('matters.createTitleLabel')}
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t('matters.createTitlePlaceholder')}
            />
          </div>
          <Select
            label={t('matters.createCategoryLabel')}
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MatterCategory)}
            options={MATTER_CATEGORIES.map((cat) => ({
              value: cat,
              label: getMatterCategoryLabel(cat, locale),
            }))}
          />
          <Select
            label={t('matters.createKindLabel')}
            value={newIsTemporary ? 'TEMP' : 'FORMAL'}
            onChange={(e) => {
              const temp = e.target.value === 'TEMP';
              setNewIsTemporary(temp);
              setNewInternalRef(generateDefaultInternalRef(temp));
            }}
            options={[
              { value: 'TEMP', label: t('matters.createKindTemp') },
              { value: 'FORMAL', label: t('matters.createKindFormal') },
            ]}
          />
          <Input
            label={t('matters.createInternalRefLabel')}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            required
            value={newInternalRef}
            onChange={(e) => setNewInternalRef(e.target.value.toUpperCase())}
          />
          <Select
            label={t('matters.createInitialStatusLabel')}
            value={newInitialStatus}
            onChange={(e) =>
              setNewInitialStatus(
                e.target.value as 'DRAFT' | 'INTAKE' | 'UNDER_REVIEW' | 'ACTIVE',
              )
            }
            options={[
              { value: 'DRAFT', label: getMatterStatusLabel('DRAFT', locale) },
              { value: 'INTAKE', label: getMatterStatusLabel('INTAKE', locale) },
              { value: 'UNDER_REVIEW', label: getMatterStatusLabel('UNDER_REVIEW', locale) },
              { value: 'ACTIVE', label: getMatterStatusLabel('ACTIVE', locale) },
            ]}
          />
          <Select
            label={t('matters.createCrmClientLabel')}
            value={newClientId}
            onChange={(e) => {
              const cid = e.target.value;
              setNewClientId(cid);
              const found = clients.find((c) => c.clientId === cid);
              if (found) {
                setNewClientName(found.fullName);
              }
            }}
            options={[
              { value: '', label: t('matters.createCrmClientPlaceholder') },
              ...clients.map((c) => ({
                value: c.clientId,
                label: `${c.fullName} (${c.category})`,
              })),
            ]}
          />
          <Input
            label={t('matters.createClientNameLabel')}
            required
            value={newClientName}
            onChange={(e) => setNewClientName(e.target.value)}
            placeholder={t('matters.createClientNamePlaceholder')}
          />
          <Select
            label={t('matters.fieldLeadLawyer')}
            value={newLeadLawyerUid}
            onChange={(e) => setNewLeadLawyerUid(e.target.value)}
            options={staffLawyers.map((m) => ({
              value: m.uid,
              label: m.memberDisplayName,
            }))}
          />
          <Select
            label={t('matters.createPriorityLabel')}
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value as MatterPriority)}
            options={MATTER_PRIORITIES.map((p) => ({
              value: p,
              label: getMatterPriorityLabel(p, locale),
            }))}
          />
          <Input
            label={t('matters.createJurisdictionOptional')}
            value={newJurisdiction}
            onChange={(e) => setNewJurisdiction(e.target.value)}
            placeholder={t('matters.createJurisdictionPlaceholder')}
          />
          <Input
            label={t('matters.createDeptOptional')}
            value={newDepartmentName}
            onChange={(e) => setNewDepartmentName(e.target.value)}
            placeholder={t('matters.createDeptPlaceholder')}
          />
          <div className="md:col-span-2">
            <Textarea
              label={t('matters.createDescLabel')}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder={t('matters.createDescPlaceholder')}
            />
          </div>
          <div className="md:col-span-2 flex flex-col gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={newPortalVisible}
                onChange={(e) => setNewPortalVisible(e.target.checked)}
                className="accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <span>{t('matters.createPortalVisibleLabel')}</span>
            </label>
            {newPortalVisible && (
              <Select
                label={t('matters.createPortalAccountLabel')}
                value={newPortalClientUid}
                onChange={(e) => setNewPortalClientUid(e.target.value)}
                options={[
                  { value: '', label: t('matters.createPortalAccountPlaceholder') },
                  ...portalClientMembers.map((m) => ({
                    value: m.uid,
                    label: `${m.memberDisplayName} (${m.memberEmail})`,
                  })),
                ]}
              />
            )}
          </div>
        </form>
      </Dialog>
      {DeleteConfirmModal}
    </div>
  );
}
