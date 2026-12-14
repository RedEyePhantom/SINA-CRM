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
import { formatJalaliDateTime, toLatinDigits, toPersianDigits } from '../../../shared/localization/jalali.ts';
import {
  ALLOWED_MATTER_TRANSITIONS,
  requiresTransitionReason,
} from '../../../shared/matters/matterStateMachine.ts';
import {
  MATTER_CATEGORIES,
  MATTER_CATEGORY_LABELS_FA,
  MATTER_EVENT_TYPES,
  MATTER_EVENT_TYPE_LABELS_FA,
  MATTER_PARTY_ROLES,
  MATTER_PARTY_ROLE_LABELS_FA,
  MATTER_PRIORITIES,
  MATTER_PRIORITY_LABELS_FA,
  MATTER_STATUSES,
  MATTER_STATUS_LABELS_FA,
  PROCEEDING_STAGES,
  PROCEEDING_STAGE_LABELS_FA,
  PROCEEDING_STATUSES,
  PROCEEDING_STATUS_LABELS_FA,
  caseReferenceSchema,
  createMatterSchema,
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
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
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
  const actorName = profile?.displayName ?? user.email ?? 'همکار موسسه';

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
        title: 'خطای اعتبارسنجی فرم پرونده',
        description: parsed.error.issues[0]?.message ?? 'ورودی‌ها را بررسی کنید.',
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
      );
      setCreateOpen(false);
      notify({
        tone: 'success',
        title: 'پرونده جدید با موفقیت تشکیل شد',
        description: `کد داخلی: ${parsed.data.internalRef}`,
      });
      setSelectedMatterId(createdId);
      setDetailTab('overview');
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ایجاد پرونده',
        description: err instanceof Error ? err.message : 'ثبت پرونده ناموفق بود.',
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
      );
      setTransitionOpen(false);
      notify({
        tone: 'success',
        title: 'وضعیت پرونده تغییر یافت',
        description: `وضعیت جدید: ${MATTER_STATUS_LABELS_FA[nextStatus]}`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'انتقال وضعیت نامعتبر',
        description: err instanceof Error ? err.message : 'خطا در تغییر وضعیت پرونده.',
      });
    } finally {
      setTransitioning(false);
    }
  };

  const handlePromoteFormal = async () => {
    if (!activeMatter || !activeMatter.isTemporary) return;
    setPromoting(true);
    try {
      await promoteTemporaryMatter(activeFirm, firmMemberships, user.uid, actorName, activeMatter);
      notify({
        tone: 'success',
        title: 'پرونده به حالت رسمی ارتقا یافت',
        description: 'اکنون می‌توانید دادرسی‌ها و شماره‌های رسمی دادگستری را ثبت کنید.',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ارتقای پرونده',
        description: err instanceof Error ? err.message : 'عملیات ناموفق بود.',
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
      (uid) => staffLawyers.find((m) => m.uid === uid)?.memberDisplayName ?? 'وکیل موسسه',
    );

    setSavingTeam(true);
    try {
      await updateMatterTeamAndPortal(activeFirm, firmMemberships, user.uid, actorName, activeMatter, {
        priority: editPriority,
        leadLawyerUid: lead.uid,
        leadLawyerName: lead.memberDisplayName,
        assignedLawyerUids: combinedUids,
        assignedLawyerNames: combinedNames,
        clientPortalVisible: editPortalVisible,
        linkedClientPortalUid: editPortalUid || undefined,
        jurisdiction: editJurisdiction,
        departmentName: editDept,
      });
      notify({ tone: 'success', title: 'انتساب تیم و تنظیمات پورتال ذخیره شد' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ذخیره تنظیمات پرونده',
        description: err instanceof Error ? err.message : 'عملیات ناموفق بود.',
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
        title: 'خطای اعتبارسنجی دادرسی',
        description: parsed.error.issues[0]?.message ?? 'ورودی‌ها را بررسی کنید.',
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
      );
      setProcTitle('');
      setProcCourt('');
      setProcBranch('');
      setProcCity('');
      setRefProceedingId(pid);
      notify({ tone: 'success', title: 'مرحله دادرسی جدید ثبت شد' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ثبت دادرسی',
        description: err instanceof Error ? err.message : 'عملیات ناموفق بود.',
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
        title: 'خطای اعتبارسنجی شماره رسمی',
        description: parsed.error.issues[0]?.message ?? 'لطفاً ابتدا یک دادرسی انتخاب و شماره رسمی معتبر وارد کنید.',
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
      );
      setRefOfficialNo('');
      setRefArchiveNo('');
      setRefTrackingCode('');
      setRefCourt('');
      setRefBranch('');
      notify({ tone: 'success', title: 'شماره پرونده رسمی با موفقیت ثبت شد' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ثبت شماره رسمی',
        description: err instanceof Error ? err.message : 'عملیات ناموفق بود.',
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
        title: 'خطای اعتبارسنجی اصحاب دعوا',
        description: parsed.error.issues[0]?.message ?? 'ورودی‌ها را بررسی کنید.',
      });
      return;
    }

    setSavingParty(true);
    try {
      await addMatterParty(activeFirm, firmMemberships, user.uid, activeMatter, parsed.data);
      setPartyName('');
      setPartyNationalId('');
      setPartyNotes('');
      notify({ tone: 'success', title: 'شخص جدید به پرونده افزوده شد' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ثبت طرف دعوا',
        description: err instanceof Error ? err.message : 'عملیات ناموفق بود.',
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
        title: 'خطای اعتبارسنجی رویداد',
        description: parsed.error.issues[0]?.message ?? 'ورودی‌ها را بررسی کنید.',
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
      notify({ tone: 'success', title: 'رویداد در خط زمانی پرونده ثبت شد' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ثبت رویداد',
        description: err instanceof Error ? err.message : 'عملیات ناموفق بود.',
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
        title: 'خطای اعتبارسنجی یادداشت داخلی',
        description: parsed.error.issues[0]?.message ?? 'ورودی‌ها را بررسی کنید.',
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
      notify({ tone: 'success', title: 'یادداشت محرمانه داخلی ذخیره شد' });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'خطا در ذخیره یادداشت',
        description: err instanceof Error ? err.message : 'عملیات ناموفق بود.',
      });
    } finally {
      setSavingNote(false);
    }
  };

  const columns: ColumnDef<MatterDoc>[] = [
    {
      key: 'ref',
      header: 'کد داخلی / نوع',
      sortValue: (row) => row.internalRef,
      render: (row) => (
        <div className="flex flex-col gap-1">
          <span className="font-mono text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            {row.internalRef}
          </span>
          <StatusBadge
            tone={row.isTemporary ? 'warning' : 'success'}
            label={row.isTemporary ? 'پرونده موقت' : 'پرونده رسمی'}
          />
        </div>
      ),
    },
    {
      key: 'title',
      header: 'عنوان پرونده و موکل',
      sortValue: (row) => row.title,
      render: (row) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{row.title}</p>
            <TestDataBadge id={row.matterId} />
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
            موکل: {row.primaryClientName} · {MATTER_CATEGORY_LABELS_FA[row.category]}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'وضعیت و اولویت',
      sortValue: (row) => row.status,
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone={matterStatusTone(row.status)} label={MATTER_STATUS_LABELS_FA[row.status]} />
          <StatusBadge
            tone={matterPriorityTone(row.priority)}
            label={MATTER_PRIORITY_LABELS_FA[row.priority]}
          />
        </div>
      ),
    },
    {
      key: 'lawyer',
      header: 'وکیل مسئول',
      sortValue: (row) => row.leadLawyerName,
      render: (row) => (
        <div className="text-xs">
          <p className="text-[#0F172A] dark:text-[#F4EFE6]">{row.leadLawyerName}</p>
          <p className="text-[#64748B] dark:text-[#94A3B8] mt-0.5">
            {row.clientPortalVisible ? 'قابل مشاهده در پورتال موکل' : 'محدود به تیم داخلی'}
          </p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'عملیات',
      align: 'end',
      render: (row) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button size="sm" variant="outline" onClick={() => openMatterDetail(row)}>
            گشودن پرونده
          </Button>
          {canWrite && (row.createdByUid === user.uid || isAdminRole) && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`حذف پرونده ${row.title}`}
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
              حذف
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
                  icon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setSelectedMatterId(null)}
                >
                  بازگشت به فهرست پرونده‌ها
                </Button>
                <span className="font-mono text-xs px-2.5 py-0.5 rounded-sm border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-[#0F172A] dark:text-[#F4EFE6]">
                  کد داخلی: {activeMatter.internalRef}
                </span>
                <StatusBadge
                  tone={activeMatter.isTemporary ? 'warning' : 'success'}
                  label={activeMatter.isTemporary ? 'پرونده موقت داخلی' : 'پرونده رسمی ثبت‌شده'}
                />
                <StatusBadge
                  tone={matterStatusTone(activeMatter.status)}
                  label={MATTER_STATUS_LABELS_FA[activeMatter.status]}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {activeMatter.title}
                </h2>
                <TestDataBadge id={activeMatter.matterId} />
              </div>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                موکل اصلی: {activeMatter.primaryClientName} · دسته‌بندی:{' '}
                {MATTER_CATEGORY_LABELS_FA[activeMatter.category]} · وکیل مسئول:{' '}
                {activeMatter.leadLawyerName}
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
                  تبدیل به پرونده رسمی
                </Button>
              )}
              {canTransition && allowedTransitions.length > 0 && (
                <Button
                  size="sm"
                  icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => openTransitionDialog(activeMatter)}
                >
                  تغییر وضعیت حقوقی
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
                  حذف پرونده
                </Button>
              )}
            </div>
          </div>

          {activeMatter.isTemporary && (
            <div className="mt-4 rounded-md border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] px-4 py-3 text-xs text-[#7D5A1D] dark:text-[#E5C17A]">
              این پرونده در وضعیت <strong>موقت</strong> قرار دارد و هنوز به شماره پرونده رسمی دادگستری متصل نشده است. کد{' '}
              <span className="font-mono font-semibold">{activeMatter.internalRef}</span> صرفاً شناسه ارجاع داخلی موسسه است.
            </div>
          )}

          {/* Hairline Tab Strip */}
          <div
            role="tablist"
            aria-label="بخش‌های پرونده"
            className="mt-6 flex flex-wrap items-center gap-6 border-b border-[#DFD9CB] dark:border-[#222E42]"
          >
            {(
              [
                ['overview', 'مشخصات و تیم وکلا', <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />],
                ['proceedings', `دادرسی و شماره‌های رسمی (${toPersianDigits(proceedings.length)})`, <Gavel className="h-3.5 w-3.5" aria-hidden="true" />],
                ['parties', `اصحاب دعوا (${toPersianDigits(parties.length)})`, <Users className="h-3.5 w-3.5" aria-hidden="true" />],
                ['timeline', `خط زمانی و سابقه وضعیت (${toPersianDigits(events.length)})`, <History className="h-3.5 w-3.5" aria-hidden="true" />],
                ['notes', `یادداشت‌های محرمانه داخلی (${toPersianDigits(notes.length)})`, <Lock className="h-3.5 w-3.5" aria-hidden="true" />],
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
                    : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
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
              ساختار مدیریتی، وکلای منتسب و تنظیمات پورتال موکل
            </h3>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mb-5">
              تفکیک دقیق موکل، پرونده داخلی، تیم وکلا و مجوز نمایش خلاصه پرونده برای حساب کاربری موکل.
            </p>

            {activeMatter.description && (
              <div className="mb-5 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-4 text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                {activeMatter.description}
              </div>
            )}

            {activeMatter.lastTransitionReason && (
              <div className="mb-5 rounded-md border border-[#DFD9CB] dark:border-[#222E42] px-4 py-3 text-xs text-[#475569] dark:text-[#CBD5E1]">
                <strong>آخرین دلیل ثبت‌شده برای تغییر وضعیت:</strong> {activeMatter.lastTransitionReason}
              </div>
            )}

            <form onSubmit={handleSaveTeamAndPortal} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Select
                label="اولویت پرونده"
                value={editPriority}
                disabled={!canWrite}
                onChange={(e) => setEditPriority(e.target.value as MatterPriority)}
                options={MATTER_PRIORITIES.map((p) => ({
                  value: p,
                  label: MATTER_PRIORITY_LABELS_FA[p],
                }))}
              />
              <Select
                label="وکیل مسئول پرونده"
                value={editLeadUid}
                disabled={!canWrite}
                onChange={(e) => setEditLeadUid(e.target.value)}
                options={staffLawyers.map((m) => ({
                  value: m.uid,
                  label: m.memberDisplayName,
                }))}
              />
              <Input
                label="حوزه قضایی / شهر"
                value={editJurisdiction}
                disabled={!canWrite}
                onChange={(e) => setEditJurisdiction(e.target.value)}
                placeholder="مثلاً: دادگستری استان تهران"
              />
              <Input
                label="دپارتمان تخصصی"
                value={editDept}
                disabled={!canWrite}
                onChange={(e) => setEditDept(e.target.value)}
                placeholder="مثلاً: دعاوی تجاری و قراردادها"
              />

              <div className="md:col-span-2 flex flex-col gap-2 pt-2">
                <span className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                  اعضای تیم حقوقی منتسب به این پرونده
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
                  <span>نمایش وضعیت کلی و رویدادهای عمومی پرونده در پورتال موکل</span>
                </label>
                <Select
                  label="حساب کاربری موکل متصل در پورتال (اختیاری)"
                  value={editPortalUid}
                  disabled={!canWrite}
                  onChange={(e) => setEditPortalUid(e.target.value)}
                  options={[
                    { value: '', label: 'بدون اتصال به حساب کاربری موکل' },
                    ...portalClientMembers.map((m) => ({
                      value: m.uid,
                      label: `${m.memberDisplayName} (${m.memberEmail})`,
                    })),
                  ]}
                />
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  یادداشت‌های محرمانه داخلی و فهرست اصحاب دعوای داخلی هرگز در پورتال موکل نمایش داده نمی‌شوند.
                </p>
              </div>

              {canWrite && (
                <div className="md:col-span-2 flex justify-end">
                  <Button type="submit" loading={savingTeam}>
                    ذخیره تنظیمات تیم و پورتال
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
                  مراحل دادرسی و مراجع رسیدگی (Proceeding)
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  هر پرونده حقوقی می‌تواند هم‌زمان یا متوالی دارای چند مرحله دادرسی (دادسرا، بدوی، تجدیدنظر، اجرای احکام) باشد.
                </p>
              </div>

              {proceedings.length === 0 ? (
                <EmptyState
                  icon={<Gavel className="h-5 w-5" aria-hidden="true" />}
                  title="مرحله دادرسی ثبت نشده است"
                  description="برای ثبت شماره پرونده رسمی دادگاه، ابتدا حداقل یک مرحله دادرسی ایجاد کنید."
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
                            label={PROCEEDING_STATUS_LABELS_FA[proc.status]}
                          />
                          {canWrite && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`حذف مرحله دادرسی ${proc.title}`}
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
                              حذف
                            </Button>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                        مرحله: {PROCEEDING_STAGE_LABELS_FA[proc.stage]} · مرجع: {proc.courtName}
                        {proc.branchName ? ` — شعبه ${proc.branchName}` : ''}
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
                    افزودن مرحله دادرسی جدید
                  </p>
                  <Select
                    label="مرحله رسیدگی"
                    value={procStage}
                    onChange={(e) => setProcStage(e.target.value as ProceedingStage)}
                    options={PROCEEDING_STAGES.map((s) => ({
                      value: s,
                      label: PROCEEDING_STAGE_LABELS_FA[s],
                    }))}
                  />
                  <Input
                    label="عنوان دادرسی"
                    required
                    value={procTitle}
                    onChange={(e) => setProcTitle(e.target.value)}
                    placeholder="مثلاً: رسیدگی بدوی مطالبه وجه قرارداد"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="نام دادگاه / مرجع"
                      required
                      value={procCourt}
                      onChange={(e) => setProcCourt(e.target.value)}
                      placeholder="مجتمع قضایی شهید بهشتی"
                    />
                    <Input
                      label="شعبه"
                      value={procBranch}
                      onChange={(e) => setProcBranch(e.target.value)}
                      placeholder="شعبه ۱۲ حقوقی"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="شهر"
                      value={procCity}
                      onChange={(e) => setProcCity(e.target.value)}
                      placeholder="تهران"
                    />
                    <Select
                      label="وضعیت دادرسی"
                      value={procStatus}
                      onChange={(e) => setProcStatus(e.target.value as ProceedingStatus)}
                      options={PROCEEDING_STATUSES.map((st) => ({
                        value: st,
                        label: PROCEEDING_STATUS_LABELS_FA[st],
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
                    <span>قابل مشاهده برای موکل در پورتال</span>
                  </label>
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" loading={savingProc}>
                      ثبت مرحله دادرسی
                    </Button>
                  </div>
                </form>
              )}
            </section>

            <section className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5">
              <div>
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  شماره‌های رسمی پرونده دادگستری (CaseReference)
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  متمایز از کد ارجاع داخلی موسسه ({activeMatter.internalRef})؛ شامل شماره پرونده ۱۶ رقمی، شماره بایگانی و کد رهگیری ثنا.
                </p>
              </div>

              {caseReferences.length === 0 ? (
                <EmptyState
                  icon={<Scale className="h-5 w-5" aria-hidden="true" />}
                  title="شماره رسمی ثبت نشده است"
                  description="پس از تشکیل پرونده در مرجع قضایی، شماره کلاسه و بایگانی را به دادرسی مربوط متصل کنید."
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
                          {refItem.isPrimary && <StatusBadge tone="success" label="شماره اصلی" />}
                          {canWrite && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`حذف شماره پرونده ${refItem.officialCaseNumber}`}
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
                              حذف
                            </Button>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                        {refItem.courtName}
                        {refItem.branchName ? ` — ${refItem.branchName}` : ''}
                        {refItem.courtArchiveNumber ? ` · بایگانی: ${refItem.courtArchiveNumber}` : ''}
                        {refItem.cmsTrackingCode ? ` · رهگیری: ${refItem.cmsTrackingCode}` : ''}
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
                    ثبت شماره رسمی جدید
                  </p>
                  <Select
                    label="دادرسی مرتبط"
                    value={refProceedingId || proceedings[0]?.proceedingId || ''}
                    onChange={(e) => setRefProceedingId(e.target.value)}
                    options={
                      proceedings.length > 0
                        ? proceedings.map((p) => ({
                            value: p.proceedingId,
                            label: `${p.title} (${p.courtName})`,
                          }))
                        : [{ value: '', label: 'ابتدا یک مرحله دادرسی ایجاد کنید' }]
                    }
                  />
                  <Input
                    label="شماره پرونده دادگستری"
                    required
                    dir="ltr"
                    className="text-end font-mono tabular-nums"
                    value={refOfficialNo}
                    onChange={(e) => setRefOfficialNo(e.target.value)}
                    placeholder="1405910002104512"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="شماره بایگانی شعبه"
                      dir="ltr"
                      className="text-end font-mono tabular-nums"
                      value={refArchiveNo}
                      onChange={(e) => setRefArchiveNo(e.target.value)}
                      placeholder="050142"
                    />
                    <Input
                      label="کد رهگیری ثنا"
                      dir="ltr"
                      className="text-end font-mono tabular-nums"
                      value={refTrackingCode}
                      onChange={(e) => setRefTrackingCode(e.target.value)}
                      placeholder="88421044"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="نام مرجع صادرکننده"
                      required
                      value={refCourt}
                      onChange={(e) => setRefCourt(e.target.value)}
                      placeholder="دادگاه عمومی حقوقی تهران"
                    />
                    <Input
                      label="شعبه"
                      value={refBranch}
                      onChange={(e) => setRefBranch(e.target.value)}
                      placeholder="شعبه ۱۲"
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
                      <span>شماره ارجاع اصلی</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={refClientVisible}
                        onChange={(e) => setRefClientVisible(e.target.checked)}
                        className="accent-[#8C6623] dark:accent-[#D1AA63]"
                      />
                      <span>نمایش برای موکل در پورتال</span>
                    </label>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      loading={savingRef}
                      disabled={proceedings.length === 0}
                    >
                      ثبت شماره رسمی دادگستری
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
                اصحاب دعوا، طرف‌های مقابل و اشخاص مرتبط (محدود به تیم موسسه)
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                شناسه‌های ملی و یادداشت‌های طرفین دعوا صرفاً برای کارکنان مجاز موسسه نمایش داده می‌شود.
              </p>
            </div>

            {parties.length === 0 ? (
              <EmptyState title="شخصی ثبت نشده است" description="طرفین دعوا و گواهان پرونده را در فرم زیر ثبت کنید." />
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
                      <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {p.nationalId ? `شناسه ملی: ${toPersianDigits(p.nationalId)}` : 'بدون شناسه ملی'}
                        {p.notes ? ` · ${p.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge
                        tone={p.partyRole === 'OPPOSING_PARTY' ? 'danger' : 'info'}
                        label={MATTER_PARTY_ROLE_LABELS_FA[p.partyRole]}
                      />
                      {canWrite && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`حذف ${p.fullName}`}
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
                          حذف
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
                  label="نام شخص یا نهاد"
                  required
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  placeholder="نام کامل طرف دعوا یا سازمان"
                />
                <Select
                  label="نقش در پرونده"
                  value={partyRole}
                  onChange={(e) => setPartyRole(e.target.value as MatterPartyRole)}
                  options={MATTER_PARTY_ROLES.map((r) => ({
                    value: r,
                    label: MATTER_PARTY_ROLE_LABELS_FA[r],
                  }))}
                />
                <Input
                  label="شناسه ملی (اختیاری)"
                  dir="ltr"
                  className="text-end font-mono tabular-nums"
                  value={partyNationalId}
                  onChange={(e) => setPartyNationalId(e.target.value)}
                  placeholder="۱۰ رقمی"
                />
                <Input
                  label="یادداشت حقوقی طرف دعوا (اختیاری)"
                  value={partyNotes}
                  onChange={(e) => setPartyNotes(e.target.value)}
                  placeholder="مثلاً: دارای وکیل معارض یا نماینده قانونی"
                />
                <div className="md:col-span-2 flex justify-end">
                  <Button type="submit" size="sm" loading={savingParty}>
                    افزودن به اصحاب دعوا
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
                خط زمانی وقایع و تاریخچه تغییر وضعیت (تغییرناپذیر)
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                تمام تغییرات وضعیت پرونده به همراه دلیل مستند و رویدادهای قضایی به‌صورت ثبت‌قطعی و زمان‌بندی جلالی نگهداری می‌شوند.
              </p>
            </div>

            {loadingDetails && events.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">در حال بارگذاری رویدادها...</p>
            ) : events.length === 0 ? (
              <EmptyState title="رویدادی ثبت نشده است" description="اولین اقدام حقوقی یا لایحه پرونده را در فرم زیر ثبت کنید." />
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
                          label={evt.clientVisible ? 'قابل رویت برای موکل' : 'داخلی'}
                        />
                      </div>
                      <span className="font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
                        {toPersianDigits(evt.occurredDateJalali)}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                      {evt.description}
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      نوع رویداد: {MATTER_EVENT_TYPE_LABELS_FA[evt.eventType]} · ثبت‌کننده: {evt.actorName}
                      {evt.createdAt ? ` · ${formatJalaliDateTime(evt.createdAt.toDate())}` : ''}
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
                  label="نوع رویداد خط زمانی"
                  value={evtType}
                  onChange={(e) => setEvtType(e.target.value as MatterEventType)}
                  options={MATTER_EVENT_TYPES.filter((t) => t !== 'STATUS_CHANGE').map((t) => ({
                    value: t,
                    label: MATTER_EVENT_TYPE_LABELS_FA[t],
                  }))}
                />
                <Input
                  label="تاریخ وقوع (شمسی YYYY/MM/DD)"
                  dir="ltr"
                  className="text-end font-mono tabular-nums"
                  required
                  value={evtDateJalali}
                  onChange={(e) => setEvtDateJalali(e.target.value)}
                />
                <Input
                  label="عنوان رویداد"
                  required
                  value={evtTitle}
                  onChange={(e) => setEvtTitle(e.target.value)}
                  placeholder="مثلاً: تقدیم لایحه دفاعیه مرحله بدوی"
                />
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={evtClientVisible}
                      onChange={(e) => setEvtClientVisible(e.target.checked)}
                      className="accent-[#8C6623] dark:accent-[#D1AA63]"
                    />
                    <span>نمایش این رویداد در پورتال موکل</span>
                  </label>
                </div>
                <div className="md:col-span-2">
                  <Textarea
                    label="شرح رویداد"
                    required
                    value={evtDescription}
                    onChange={(e) => setEvtDescription(e.target.value)}
                    placeholder="جزئیات اقدام انجام‌شده یا نتیجه ابلاغ..."
                  />
                </div>
                <div className="md:col-span-2 flex justify-end">
                  <Button type="submit" size="sm" loading={savingEvent}>
                    ثبت در خط زمانی پرونده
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
                <strong>منطقه محرمانه داخلی (`INTERNAL_STAFF_ONLY`):</strong> تمام یادداشت‌های استراتژیک و داخلی این بخش با قواعد سخت‌گیرانه پایگاه داده از دسترس نقش موکل (Client Portal) ایزوله شده‌اند.
              </span>
            </div>

            {!canReadNotes ? (
              <EmptyState
                icon={<Lock className="h-5 w-5" aria-hidden="true" />}
                title="دسترسی به یادداشت‌های داخلی محدود است"
                description="نقش کاربری شما مجوز مطالعه یادداشت‌های محرمانه پرونده را ندارد."
              />
            ) : (
              <>
                {notes.length === 0 ? (
                  <EmptyState
                    title="یادداشت محرمانه‌ای ثبت نشده است"
                    description="تحلیل حقوقی، نقاط ضعف و قوت یا ریسک‌های استراتژیک پرونده را برای همکاران تیم ثبت کنید."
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
                            {note.isPinned && <StatusBadge tone="warning" label="سنجاق‌شده" />}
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
                                {note.isPinned ? 'برداشتن سنجاق' : 'سنجاق'}
                              </Button>
                            )}
                            {canWrite && (note.authorUid === user.uid || isAdminRole) && (
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`حذف یادداشت ${note.title}`}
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
                                حذف
                              </Button>
                            )}
                          </div>
                        </div>
                        <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed whitespace-pre-line">
                          {note.content}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          نویسنده: {note.authorName}
                          {note.createdAt ? ` · ${formatJalaliDateTime(note.createdAt.toDate())}` : ''}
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
                      ثبت یادداشت محرمانه داخلی جدید
                    </p>
                    <Input
                      label="موضوع یادداشت"
                      required
                      value={noteTitle}
                      onChange={(e) => setNoteTitle(e.target.value)}
                      placeholder="مثلاً: تحلیل دفاع شکلی ماده ۸۴ ق.آ.د.م"
                    />
                    <Textarea
                      label="متن یادداشت داخلی"
                      required
                      value={noteContent}
                      onChange={(e) => setNoteContent(e.target.value)}
                      placeholder="یادداشت استراتژیک تیم وکلا..."
                    />
                    <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={notePinned}
                        onChange={(e) => setNotePinned(e.target.checked)}
                        className="accent-[#8C6623] dark:accent-[#D1AA63]"
                      />
                      <span>سنجاق در بالای یادداشت‌های پرونده</span>
                    </label>
                    <div className="flex justify-end">
                      <Button type="submit" size="sm" loading={savingNote}>
                        ثبت یادداشت محرمانه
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
          title="تغییر وضعیت حقوقی پرونده (ماشین ۱۰ وضعیتی)"
          description={`وضعیت فعلی: ${MATTER_STATUS_LABELS_FA[activeMatter.status]}`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setTransitionOpen(false)}>
                انصراف
              </Button>
              <Button type="submit" form="matter-transition-form" loading={transitioning}>
                ثبت تغییر وضعیت
              </Button>
            </>
          }
        >
          <form id="matter-transition-form" onSubmit={handleConfirmTransition} className="flex flex-col gap-4">
            <Select
              label="وضعیت مقصد مجاز"
              value={nextStatus}
              onChange={(e) => setNextStatus(e.target.value as MatterStatus)}
              options={allowedTransitions.map((st) => ({
                value: st,
                label: MATTER_STATUS_LABELS_FA[st],
              }))}
            />
            <Textarea
              label={reasonRequired ? 'دلیل تغییر وضعیت (اجباری — حداقل ۵ کاراکتر)' : 'توضیحات تغییر وضعیت (اختیاری)'}
              required={reasonRequired}
              value={transitionReason}
              onChange={(e) => setTransitionReason(e.target.value)}
              placeholder="علت حقوقی تعلیق، مختومه‌شدن، بایگانی یا بازگشایی مجدد را بنویسید..."
            />
            <label className="inline-flex items-center gap-2 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={transitionClientVisible}
                onChange={(e) => setTransitionClientVisible(e.target.checked)}
                className="accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <span>نمایش این تغییر وضعیت در پورتال موکل</span>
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
              مدیریت پرونده‌های حقوقی ({toPersianDigits(matters.length)})
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              تفکیک ساختاریافته موکل، پرونده موقت یا رسمی، مراحل دادرسی، شماره‌های دادگستری و یادداشت‌های محرمانه داخلی.
            </p>
          </div>
          {canWrite && (
            <Button
              size="sm"
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={openCreateModal}
            >
              تشکیل پرونده جدید
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-5 mb-5">
          <div className="relative">
            <Search
              className="h-4 w-4 text-[#64748B] dark:text-[#94A3B8] absolute top-3 start-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="جستجو در پرونده‌ها"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو در عنوان، کد داخلی یا موکل..."
              className="w-full min-h-[42px] ps-9 pe-3 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-sm text-[#0F172A] dark:text-[#F4EFE6] placeholder:text-[#64748B]/70 focus:outline-none focus:border-[#8C6623] focus:ring-2 focus:ring-[#8C6623]/20"
            />
          </div>
          <Select
            label=""
            aria-label="فیلتر وضعیت"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | MatterStatus)}
            options={[
              { value: 'ALL', label: 'همه وضعیت‌ها (۱۰ وضعیت)' },
              ...MATTER_STATUSES.map((st) => ({
                value: st,
                label: MATTER_STATUS_LABELS_FA[st],
              })),
            ]}
          />
          <Select
            label=""
            aria-label="فیلتر موضوع"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | MatterCategory)}
            options={[
              { value: 'ALL', label: 'همه موضوعات حقوقی' },
              ...MATTER_CATEGORIES.map((cat) => ({
                value: cat,
                label: MATTER_CATEGORY_LABELS_FA[cat],
              })),
            ]}
          />
          <Select
            label=""
            aria-label="نوع ثبت پرونده"
            value={tempFilter}
            onChange={(e) => setTempFilter(e.target.value as 'ALL' | 'TEMP' | 'FORMAL')}
            options={[
              { value: 'ALL', label: 'همه (موقت و رسمی)' },
              { value: 'TEMP', label: 'فقط پرونده‌های موقت' },
              { value: 'FORMAL', label: 'فقط پرونده‌های رسمی' },
            ]}
          />
        </div>

        <DataTable
          columns={columns}
          rows={filteredMatters}
          rowKey={(row) => row.matterId}
          loading={loadingMatters}
          emptyTitle="هنوز پرونده‌ای در این موسسه ثبت نشده است"
          emptyDescription="برای شروع رسیدگی یا تشکیل پرونده موقت، از دکمه «تشکیل پرونده جدید» استفاده کنید."
        />
      </section>

      {/* Create Matter Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="lg"
        title="تشکیل پرونده حقوقی جدید"
        description="کد ارجاع داخلی مجزا از شماره‌های رسمی دادگستری ایجاد می‌شود."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="create-matter-form" loading={creatingMatter}>
              ایجاد پرونده
            </Button>
          </>
        }
      >
        <form id="create-matter-form" onSubmit={handleCreateMatter} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <Input
              label="عنوان پرونده"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="مثلاً: دعوای الزام به تنظیم سند رسمی ملک تجاری"
            />
          </div>
          <Select
            label="موضوع پرونده"
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MatterCategory)}
            options={MATTER_CATEGORIES.map((cat) => ({
              value: cat,
              label: MATTER_CATEGORY_LABELS_FA[cat],
            }))}
          />
          <Select
            label="نوع پرونده"
            value={newIsTemporary ? 'TEMP' : 'FORMAL'}
            onChange={(e) => {
              const temp = e.target.value === 'TEMP';
              setNewIsTemporary(temp);
              setNewInternalRef(generateDefaultInternalRef(temp));
            }}
            options={[
              { value: 'TEMP', label: 'پرونده موقت داخلی (پیش از طرح دعوا)' },
              { value: 'FORMAL', label: 'پرونده رسمی دادگاهی' },
            ]}
          />
          <Input
            label="کد ارجاع داخلی موسسه"
            dir="ltr"
            className="text-end font-mono tabular-nums"
            required
            value={newInternalRef}
            onChange={(e) => setNewInternalRef(e.target.value.toUpperCase())}
          />
          <Select
            label="وضعیت اولیه"
            value={newInitialStatus}
            onChange={(e) =>
              setNewInitialStatus(
                e.target.value as 'DRAFT' | 'INTAKE' | 'UNDER_REVIEW' | 'ACTIVE',
              )
            }
            options={[
              { value: 'DRAFT', label: MATTER_STATUS_LABELS_FA.DRAFT },
              { value: 'INTAKE', label: MATTER_STATUS_LABELS_FA.INTAKE },
              { value: 'UNDER_REVIEW', label: MATTER_STATUS_LABELS_FA.UNDER_REVIEW },
              { value: 'ACTIVE', label: MATTER_STATUS_LABELS_FA.ACTIVE },
            ]}
          />
          <Select
            label="موکل از فهرست CRM (اختیاری)"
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
              { value: '', label: 'انتخاب از موکلین ثبت‌شده یا ورود دستی نام' },
              ...clients.map((c) => ({
                value: c.clientId,
                label: `${c.fullName} (${c.category})`,
              })),
            ]}
          />
          <Input
            label="نام موکل اصلی"
            required
            value={newClientName}
            onChange={(e) => setNewClientName(e.target.value)}
            placeholder="نام کامل موکل یا شرکت"
          />
          <Select
            label="وکیل مسئول پرونده"
            value={newLeadLawyerUid}
            onChange={(e) => setNewLeadLawyerUid(e.target.value)}
            options={staffLawyers.map((m) => ({
              value: m.uid,
              label: m.memberDisplayName,
            }))}
          />
          <Select
            label="اولویت"
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value as MatterPriority)}
            options={MATTER_PRIORITIES.map((p) => ({
              value: p,
              label: MATTER_PRIORITY_LABELS_FA[p],
            }))}
          />
          <Input
            label="حوزه قضایی (اختیاری)"
            value={newJurisdiction}
            onChange={(e) => setNewJurisdiction(e.target.value)}
            placeholder="مثلاً: تهران"
          />
          <Input
            label="دپارتمان (اختیاری)"
            value={newDepartmentName}
            onChange={(e) => setNewDepartmentName(e.target.value)}
            placeholder="مثلاً: دعاوی ملکی"
          />
          <div className="md:col-span-2">
            <Textarea
              label="خلاصه پرونده و موضوع دعوا"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="شرح مختصر وقایع، خواسته و مستندات اولیه..."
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
              <span>مجوز نمایش خلاصه پرونده در پورتال موکل</span>
            </label>
            {newPortalVisible && (
              <Select
                label="حساب کاربری موکل متصل"
                value={newPortalClientUid}
                onChange={(e) => setNewPortalClientUid(e.target.value)}
                options={[
                  { value: '', label: 'انتخاب حساب عضویت موکل (در صورت دعوت)' },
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
