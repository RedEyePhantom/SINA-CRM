import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Scale,
  ShieldAlert,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { hasPermission, isStaffRoleList } from '../../../shared/auth/roles.ts';
import { getConflictMatchReason } from '../../../shared/crm/conflictMatcher.ts';
import {
  CONSULTATION_STAGES,
  CONSULTATION_STATUSES,
  CONSULTATION_TYPES,
  clientInquirySchema,
  consultationSchema,
  getConflictReviewLabel,
  getConsultationStageLabel,
  getConsultationStatusLabel,
  getConsultationTypeLabel,
  getInquiryStatusLabel,
  opposingPartySchema,
  type ConflictReviewStatus,
  type ConsultationStage,
  type ConsultationStatus,
  type ConsultationType,
  type InquiryStatus,
} from '../../../shared/crm/crmTypes.ts';
import { toLatinDigits } from '../../../shared/localization/jalali.ts';
import { localizeValidationMessage } from '../../../shared/validation/zodLocale.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import {
  convertConsultationToClient,
  createClientInquiry,
  createOpposingParty,
  reviewConflictCheckDecision,
  runFirmConflictCheck,
  scheduleConsultation,
  updateConsultationOutcome,
  type ClientInquiryDoc,
  type ConflictCheckDoc,
  type ConsultationDoc,
  type OpposingPartyDoc,
} from './crmService.ts';
import { useFirmCrm } from './useFirmCrm.ts';

interface IntakeAndConsultationsSectionProps {
  initialTab?: 'inquiries' | 'conflicts' | 'consultations';
}

function inquiryTone(status: InquiryStatus): StatusTone {
  if (status === 'CONVERTED') return 'success';
  if (status === 'DECLINED') return 'danger';
  if (status === 'CONFLICT_REVIEW' || status === 'CONSULTATION_SCHEDULED') return 'warning';
  return 'info';
}

function conflictTone(status: ConflictReviewStatus): StatusTone {
  if (status === 'CLEARED') return 'success';
  if (status === 'CONFIRMED_CONFLICT') return 'danger';
  return 'warning';
}

function consultationTone(status: ConsultationStatus): StatusTone {
  if (status === 'COMPLETED') return 'success';
  if (status === 'CANCELLED' || status === 'NO_SHOW') return 'danger';
  return 'info';
}

export function IntakeAndConsultationsSection({
  initialTab = 'inquiries',
}: IntakeAndConsultationsSectionProps) {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const {
    loading,
    practiceConfig,
    clients,
    inquiries,
    opposingParties,
    conflictChecks,
    consultations,
  } = useFirmCrm();
  const { notify } = useToast();
  const {
    locale,
    t,
    localizeError,
    formatMoney,
    formatDateTime,
    formatDigits,
    getCurrencyLabel,
  } = useI18n();

  const [tab, setTab] = useState<'inquiries' | 'conflicts' | 'consultations'>(initialTab);

  // Inquiry Form Dialog
  const [inquiryDialogOpen, setInquiryDialogOpen] = useState(false);
  const [applicantName, setApplicantName] = useState('');
  const [applicantMobile, setApplicantMobile] = useState('');
  const [applicantEmail, setApplicantEmail] = useState('');
  const [applicantNationalId, setApplicantNationalId] = useState('');
  const [inqSubject, setInqSubject] = useState('');
  const [inqOpposingParty, setInqOpposingParty] = useState('');
  const [inqRelatedOrg, setInqRelatedOrg] = useState('');
  const [inqSummary, setInqSummary] = useState('');
  const [creatingInquiry, setCreatingInquiry] = useState(false);

  // Opposing Party Dialog
  const [partyDialogOpen, setPartyDialogOpen] = useState(false);
  const [partyName, setPartyName] = useState('');
  const [partyRole, setPartyRole] = useState<'OPPOSING_PARTY' | 'RELATED_PERSON' | 'RELATED_ORGANIZATION'>('OPPOSING_PARTY');
  const [partyNid, setPartyNid] = useState('');
  const [partyMobile, setPartyMobile] = useState('');
  const [partyCaseTitle, setPartyCaseTitle] = useState('');
  const [creatingParty, setCreatingParty] = useState(false);

  // Standalone Conflict Dialog
  const [standaloneConflictOpen, setStandaloneConflictOpen] = useState(false);
  const [probeName, setProbeName] = useState('');
  const [probeNid, setProbeNid] = useState('');
  const [probeMobile, setProbeMobile] = useState('');
  const [probeOpposing, setProbeOpposing] = useState('');
  const [runningProbe, setRunningProbe] = useState(false);

  // Conflict Review Dialog
  const [reviewingCheck, setReviewingCheck] = useState<ConflictCheckDoc | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Consultation Schedule Dialog
  const [consultOpen, setConsultOpen] = useState(false);
  const [consultInquiryId, setConsultInquiryId] = useState<string | undefined>(undefined);
  const [consultClientName, setConsultClientName] = useState('');
  const [consultType, setConsultType] = useState<ConsultationType>('IN_PERSON');
  const [consultStage, setConsultStage] = useState<ConsultationStage>('INITIAL');
  const [consultDateLocal, setConsultDateLocal] = useState('2026-12-10T10:30');
  const [consultDuration, setConsultDuration] = useState('45');
  const [consultLawyerUid, setConsultLawyerUid] = useState('');
  const [consultFee, setConsultFee] = useState('1500000');
  const [consultPayment, setConsultPayment] = useState<'UNPAID' | 'PAID' | 'WAIVED'>('UNPAID');
  const [consultNotes, setConsultNotes] = useState('');
  const [schedulingConsult, setSchedulingConsult] = useState(false);

  // Edit Consultation Dialog
  const [editingConsult, setEditingConsult] = useState<ConsultationDoc | null>(null);
  const [editConsultStatus, setEditConsultStatus] = useState<ConsultationStatus>('COMPLETED');
  const [editConsultPayment, setEditConsultPayment] = useState<'UNPAID' | 'PAID' | 'WAIVED'>('PAID');
  const [editConsultNotes, setEditConsultNotes] = useState('');
  const [updatingConsult, setUpdatingConsult] = useState(false);

  const staffLawyers = useMemo(
    () =>
      firmMemberships.filter(
        (m) => m.status === 'ACTIVE' && isStaffRoleList(m.roles),
      ),
    [firmMemberships],
  );

  const { requestDelete, DeleteConfirmModal } = useTrashableDelete((deleted) => {
    if (editingConsult?.consultationId === deleted.docId) {
      setEditingConsult(null);
    }
    if (reviewingCheck?.checkId === deleted.docId) {
      setReviewingCheck(null);
    }
  });

  if (!user || !activeFirm || !activeMembership) {
    return null;
  }

  const canWriteCrm = hasPermission(activeMembership.roles, 'crm.inquiries.write');
  const canRunConflict = hasPermission(activeMembership.roles, 'crm.conflicts.run');
  const canReviewConflict = hasPermission(activeMembership.roles, 'crm.conflicts.review');
  const canWriteConsult = hasPermission(activeMembership.roles, 'crm.consultations.write');
  const isAdminRole = activeMembership.roles.some((r) => r === 'FIRM_OWNER' || r === 'FIRM_ADMIN');

  const thresholdPercent = practiceConfig?.conflictMatchThreshold ?? 65;

  const handleCreateInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = clientInquirySchema.safeParse({
      applicantName,
      applicantMobile: toLatinDigits(applicantMobile),
      applicantEmail,
      applicantNationalId: toLatinDigits(applicantNationalId),
      subject: inqSubject,
      opposingPartyName: inqOpposingParty,
      relatedOrgName: inqRelatedOrg,
      summary: inqSummary,
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('crm.inq.validationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }

    setCreatingInquiry(true);
    try {
      await createClientInquiry(activeFirm, firmMemberships, user.uid, parsed.data);
      setInquiryDialogOpen(false);
      setApplicantName('');
      setApplicantMobile('');
      setApplicantEmail('');
      setApplicantNationalId('');
      setInqSubject('');
      setInqOpposingParty('');
      setInqRelatedOrg('');
      setInqSummary('');
      notify({ tone: 'success', title: t('crm.inq.createdToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.inq.createErr'),
        description: localizeError(err),
      });
    } finally {
      setCreatingInquiry(false);
    }
  };

  const handleRunConflictOnInquiry = async (inq: ClientInquiryDoc) => {
    try {
      const result = await runFirmConflictCheck(
        activeFirm,
        firmMemberships,
        user.uid,
        clients,
        opposingParties,
        inquiries,
        {
          subjectName: inq.applicantName,
          subjectNationalId: inq.applicantNationalId,
          subjectMobile: inq.applicantMobile,
          subjectEmail: inq.applicantEmail,
          opposingPartyName: inq.opposingPartyName,
          relatedOrgName: inq.relatedOrgName,
          linkedInquiryId: inq.inquiryId,
          thresholdPercent,
        },
      );
      setTab('conflicts');
      notify({
        tone: result.matchCount > 0 ? 'warning' : 'info',
        title: t('crm.conflict.ranToastTitle'),
        description: t('crm.conflict.ranToastDesc', { count: result.matchCount }),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.clients.conflictRunErr'),
        description: localizeError(err),
      });
    }
  };

  const handleRunStandaloneConflict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (probeName.trim().length < 2) {
      notify({ tone: 'error', title: t('crm.conflict.probeNameRequired') });
      return;
    }
    setRunningProbe(true);
    try {
      const res = await runFirmConflictCheck(
        activeFirm,
        firmMemberships,
        user.uid,
        clients,
        opposingParties,
        inquiries,
        {
          subjectName: probeName,
          subjectNationalId: toLatinDigits(probeNid),
          subjectMobile: toLatinDigits(probeMobile),
          opposingPartyName: probeOpposing,
          thresholdPercent,
        },
      );
      setStandaloneConflictOpen(false);
      setProbeName('');
      setProbeNid('');
      setProbeMobile('');
      setProbeOpposing('');
      notify({
        tone: res.matchCount > 0 ? 'warning' : 'info',
        title: t('crm.conflict.probeDoneTitle'),
        description: t('crm.conflict.probeDoneDesc', { count: res.matchCount }),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.conflict.probeErr'),
        description: localizeError(err),
      });
    } finally {
      setRunningProbe(false);
    }
  };

  const handleCreateOpposingParty = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = opposingPartySchema.safeParse({
      fullName: partyName,
      partyRole,
      nationalId: toLatinDigits(partyNid),
      mobile: toLatinDigits(partyMobile),
      relatedCaseTitle: partyCaseTitle,
      notes: '',
    });
    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('crm.party.validationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }
    setCreatingParty(true);
    try {
      await createOpposingParty(activeFirm, firmMemberships, user.uid, parsed.data);
      setPartyDialogOpen(false);
      setPartyName('');
      setPartyNid('');
      setPartyMobile('');
      setPartyCaseTitle('');
      notify({ tone: 'success', title: t('crm.party.addedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.party.addErr'),
        description: localizeError(err),
      });
    } finally {
      setCreatingParty(false);
    }
  };

  const handleSubmitConflictDecision = async (decision: 'CLEARED' | 'CONFIRMED_CONFLICT') => {
    if (!reviewingCheck) return;
    setSubmittingReview(true);
    try {
      await reviewConflictCheckDecision(
        activeFirm,
        user.uid,
        profile?.displayName ?? user.email ?? t('crm.conflict.defaultReviewer'),
        reviewingCheck,
        decision,
        reviewNotes,
      );
      setReviewingCheck(null);
      setReviewNotes('');
      notify({
        tone: decision === 'CLEARED' ? 'success' : 'warning',
        title:
          decision === 'CLEARED'
            ? t('crm.conflict.clearedToast')
            : t('crm.conflict.confirmedToast'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.conflict.decisionErrTitle'),
        description: localizeError(err, 'crm.conflict.decisionErrDesc'),
      });
    } finally {
      setSubmittingReview(false);
    }
  };

  const openScheduleDialog = (inquiry?: ClientInquiryDoc) => {
    setConsultInquiryId(inquiry?.inquiryId);
    setConsultClientName(inquiry?.applicantName ?? '');
    setConsultFee(String(practiceConfig?.defaultConsultationFee ?? 1500000));
    setConsultLawyerUid(staffLawyers[0]?.uid ?? user.uid);
    setConsultNotes('');
    setConsultOpen(true);
  };

  const handleScheduleConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    const iso = new Date(consultDateLocal).toISOString();
    const parsed = consultationSchema.safeParse({
      clientName: consultClientName,
      consultationType: consultType,
      consultationStage: consultStage,
      scheduledAtIso: iso,
      durationMinutes: Number(toLatinDigits(consultDuration) || 45),
      feeAmount: Number(toLatinDigits(consultFee) || 0),
      paymentStatus: consultPayment,
      notes: consultNotes,
    });

    if (!parsed.success) {
      notify({
        tone: 'error',
        title: t('crm.consult.validationTitle'),
        description: localizeValidationMessage(
          parsed.error.issues[0]?.message,
          locale,
          t('common.invalidValue'),
        ),
      });
      return;
    }

    const lawyer = staffLawyers.find((m) => m.uid === consultLawyerUid);
    setSchedulingConsult(true);
    try {
      await scheduleConsultation(activeFirm, firmMemberships, user.uid, {
        ...parsed.data,
        inquiryId: consultInquiryId,
        assignedLawyerUid: lawyer?.uid ?? user.uid,
        assignedLawyerName: lawyer?.memberDisplayName ?? profile?.displayName ?? t('crm.clients.defaultLawyerActor'),
      });
      setConsultOpen(false);
      setTab('consultations');
      notify({ tone: 'success', title: t('crm.consult.scheduledToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.consult.scheduleErr'),
        description: localizeError(err),
      });
    } finally {
      setSchedulingConsult(false);
    }
  };

  const handleUpdateConsultation = async () => {
    if (!editingConsult) return;
    setUpdatingConsult(true);
    try {
      await updateConsultationOutcome(activeFirm, user.uid, editingConsult, {
        status: editConsultStatus,
        paymentStatus: editConsultPayment,
        notes: editConsultNotes,
      });
      setEditingConsult(null);
      notify({ tone: 'success', title: t('crm.consult.updatedToast') });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.consult.updateErr'),
        description: localizeError(err),
      });
    } finally {
      setUpdatingConsult(false);
    }
  };

  const handleConvertConsultation = async (
    con: ConsultationDoc,
    action: 'CONVERTED_TO_CLIENT' | 'MATTER_PREP_READY',
  ) => {
    const linkedInq = inquiries.find((i) => i.inquiryId === con.inquiryId);
    try {
      await convertConsultationToClient(
        activeFirm,
        firmMemberships,
        user.uid,
        con,
        linkedInq,
        action,
        undefined,
        locale,
      );
      notify({
        tone: 'success',
        title:
          action === 'MATTER_PREP_READY'
            ? t('crm.consult.convertedReadyToast')
            : t('crm.consult.convertedPendingToast'),
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: t('crm.consult.convertErr'),
        description: localizeError(err),
      });
    }
  };

  const inquiryColumns: ColumnDef<ClientInquiryDoc>[] = [
    {
      key: 'applicant',
      header: t('crm.inq.colApplicant'),
      render: (inq) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium">{inq.applicantName}</p>
            <TestDataBadge id={inq.inquiryId} />
          </div>
          <p className="text-xs font-mono text-[#526071] dark:text-[#9AA8BA] tabular-nums">
            {formatDigits(inq.applicantMobile)}
          </p>
        </div>
      ),
    },
    {
      key: 'subject',
      header: t('crm.inq.colSubject'),
      render: (inq) => (
        <div className="text-xs">
          <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{inq.subject}</p>
          {inq.opposingPartyName && (
            <p className="text-[#526071] dark:text-[#9AA8BA] mt-0.5">
              {t('crm.inq.opposingPrefix', { name: inq.opposingPartyName })}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: t('designLab.colStatus'),
      render: (inq) => (
        <StatusBadge
          tone={inquiryTone(inq.status)}
          label={getInquiryStatusLabel(inq.status, locale)}
        />
      ),
    },
    {
      key: 'actions',
      header: t('crm.inq.colWorkflow'),
      align: 'end',
      render: (inq) => (
        <div className="flex flex-wrap justify-end gap-2">
          {canRunConflict && !inq.conflictCheckId && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleRunConflictOnInquiry(inq)}
            >
              {t('crm.inq.runConflictBtn')}
            </Button>
          )}
          {canWriteConsult && inq.status !== 'DECLINED' && inq.status !== 'CONVERTED' && (
            <Button size="sm" onClick={() => openScheduleDialog(inq)}>
              {t('crm.inq.scheduleBtn')}
            </Button>
          )}
          {canWriteCrm && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('crm.inq.deleteAria', { name: inq.applicantName })}
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />}
              onClick={() =>
                requestDelete({
                  resourceType: 'INQUIRY',
                  collectionPath: `firms/${activeFirm.firmId}/inquiries`,
                  docId: inq.inquiryId,
                  title: `${inq.applicantName} — ${inq.subject}`,
                  record: inq as unknown as Record<string, unknown>,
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

  const conflictColumns: ColumnDef<ConflictCheckDoc>[] = [
    {
      key: 'subject',
      header: t('crm.conflict.colSubject'),
      render: (chk) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium">{chk.subjectName}</p>
            <TestDataBadge id={chk.checkId} />
          </div>
          <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
            {chk.opposingPartyName
              ? t('crm.inq.opposingPrefix', { name: chk.opposingPartyName })
              : t('crm.conflict.generalProbe')}
          </p>
        </div>
      ),
    },
    {
      key: 'matches',
      header: t('crm.conflict.colMatches'),
      render: (chk) => (
        <div className="text-xs">
          <p className="font-medium tabular-nums">
            {t('crm.conflict.matchesSummary', {
              count: chk.matches.length,
              score: chk.highestScore,
            })}
          </p>
          {chk.matches[0] && (
            <p className="text-[#526071] dark:text-[#9AA8BA] mt-0.5 truncate max-w-[260px]">
              {chk.matches[0].targetName} — {getConflictMatchReason(chk.matches[0], locale)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: t('crm.conflict.colStatus'),
      render: (chk) => (
        <StatusBadge
          tone={conflictTone(chk.reviewStatus)}
          label={getConflictReviewLabel(chk.reviewStatus, locale)}
        />
      ),
    },
    {
      key: 'actions',
      header: t('crm.conflict.colDecision'),
      align: 'end',
      render: (chk) => (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {chk.reviewStatus === 'PENDING_HUMAN_REVIEW' && canReviewConflict ? (
            <Button
              size="sm"
              onClick={() => {
                setReviewingCheck(chk);
                setReviewNotes('');
              }}
            >
              {t('crm.conflict.reviewBtn')}
            </Button>
          ) : (
            <span className="text-xs text-[#526071] dark:text-[#9AA8BA]">
              {chk.reviewedByName
                ? t('crm.conflict.reviewedBy', { name: chk.reviewedByName })
                : t('crm.conflict.awaitingLawyer')}
            </span>
          )}
          {canWriteCrm && (isAdminRole || chk.reviewStatus === 'PENDING_HUMAN_REVIEW') && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('crm.conflict.deleteAria', { name: chk.subjectName })}
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />}
              onClick={() =>
                requestDelete({
                  resourceType: 'CONFLICT_CHECK',
                  collectionPath: `firms/${activeFirm.firmId}/conflictChecks`,
                  docId: chk.checkId,
                  title: chk.subjectName,
                  record: chk as unknown as Record<string, unknown>,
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

  const partyColumns: ColumnDef<OpposingPartyDoc>[] = [
    {
      key: 'name',
      header: t('crm.party.colName'),
      render: (p) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium">{p.fullName}</span>
          <TestDataBadge id={p.partyId} />
        </div>
      ),
    },
    {
      key: 'role',
      header: t('crm.party.colRole'),
      render: (p) => (
        <span className="text-xs">
          {p.partyRole === 'OPPOSING_PARTY'
            ? t('crm.party.roleOpposing')
            : p.partyRole === 'RELATED_ORGANIZATION'
              ? t('crm.party.roleRelatedOrg')
              : t('crm.party.roleRelatedPerson')}
        </span>
      ),
    },
    {
      key: 'id',
      header: t('crm.party.colId'),
      render: (p) => (
        <span className="text-xs font-mono tabular-nums">
          {p.nationalId ? formatDigits(p.nationalId) : p.mobile ? formatDigits(p.mobile) : '—'}
        </span>
      ),
    },
    { key: 'case', header: t('crm.party.colCase'), render: (p) => <span className="text-xs">{p.relatedCaseTitle || '—'}</span> },
    {
      key: 'actions',
      header: t('matters.colActions'),
      align: 'end',
      render: (p) =>
        canWriteCrm ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('crm.party.deleteAria', { name: p.fullName })}
            icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />}
            onClick={() =>
              requestDelete({
                resourceType: 'OPPOSING_PARTY',
                collectionPath: `firms/${activeFirm.firmId}/opposingParties`,
                docId: p.partyId,
                title: p.fullName,
                record: p as unknown as Record<string, unknown>,
              })
            }
          >
            {t('common.delete')}
          </Button>
        ) : (
          <span className="text-xs text-[#526071]">—</span>
        ),
    },
  ];

  const consultColumns: ColumnDef<ConsultationDoc>[] = [
    {
      key: 'client',
      header: t('crm.consult.colClient'),
      render: (con) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium">{con.clientName}</p>
            <TestDataBadge id={con.consultationId} />
          </div>
          <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
            {getConsultationTypeLabel(con.consultationType, locale)} · {getConsultationStageLabel(con.consultationStage, locale)}
          </p>
        </div>
      ),
    },
    {
      key: 'time',
      header: t('crm.consult.colTime'),
      render: (con) => (
        <div className="text-xs">
          <p className="tabular-nums font-medium">{formatDateTime(con.scheduledAtIso)}</p>
          <p className="text-[#526071] dark:text-[#9AA8BA]">{con.assignedLawyerName}</p>
        </div>
      ),
    },
    {
      key: 'fee',
      header: t('crm.consult.colFee'),
      numeric: true,
      render: (con) => (
        <div className="text-xs">
          <p className="tabular-nums font-medium">{formatMoney(con.feeAmount, con.currencyUnit)}</p>
          <p className="text-[#526071] dark:text-[#9AA8BA]">
            {con.paymentStatus === 'PAID'
              ? t('crm.consult.payPaid')
              : con.paymentStatus === 'WAIVED'
                ? t('crm.consult.payWaived')
                : t('crm.consult.payUnpaid')}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: t('designLab.colStatus'),
      render: (con) => (
        <div className="flex flex-col gap-1 items-start">
          <StatusBadge
            tone={consultationTone(con.status)}
            label={getConsultationStatusLabel(con.status, locale)}
          />
          {con.postConsultationAction !== 'NONE' && (
            <span className="text-[11px] text-[#14533C] dark:text-[#6EE7B7]">
              {con.postConsultationAction === 'MATTER_PREP_READY'
                ? t('crm.consult.actionMatterPrep')
                : t('crm.consult.actionConverted')}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: t('matters.colActions'),
      align: 'end',
      render: (con) => (
        <div className="flex flex-wrap justify-end gap-2">
          {canWriteConsult && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingConsult(con);
                setEditConsultStatus(con.status);
                setEditConsultPayment(con.paymentStatus);
                setEditConsultNotes(con.notes ?? '');
              }}
            >
              {t('crm.consult.editOutcomeBtn')}
            </Button>
          )}
          {canWriteCrm && con.postConsultationAction === 'NONE' && (
            <Button
              size="sm"
              onClick={() => void handleConvertConsultation(con, 'MATTER_PREP_READY')}
            >
              {t('crm.consult.convertActiveBtn')}
            </Button>
          )}
          {canWriteCrm && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('crm.consult.deleteAria', { name: con.clientName })}
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />}
              onClick={() =>
                requestDelete({
                  resourceType: 'CONSULTATION',
                  collectionPath: `firms/${activeFirm.firmId}/consultations`,
                  docId: con.consultationId,
                  title: t('crm.consult.deleteTitle', { name: con.clientName }),
                  record: con as unknown as Record<string, unknown>,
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

  const pendingConflictsCount = conflictChecks.filter(
    (c) => c.reviewStatus === 'PENDING_HUMAN_REVIEW',
  ).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Scale className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              {t('crm.intake.title')}
            </h2>
            <p className="text-xs text-[#526071] dark:text-[#9AA8BA]">
              {t('crm.intake.subtitle', {
                threshold: thresholdPercent,
                pending: pendingConflictsCount,
              })}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWriteCrm && (
            <Button size="sm" onClick={() => setInquiryDialogOpen(true)} icon={<ClipboardList className="h-4 w-4" />}>
              {t('crm.intake.newInquiryBtn')}
            </Button>
          )}
          {canRunConflict && (
            <Button size="sm" variant="outline" onClick={() => setStandaloneConflictOpen(true)} icon={<ShieldAlert className="h-4 w-4" />}>
              {t('crm.intake.directConflictBtn')}
            </Button>
          )}
          {canWriteConsult && (
            <Button size="sm" variant="secondary" onClick={() => openScheduleDialog()} icon={<CalendarPlus className="h-4 w-4" />}>
              {t('crm.intake.scheduleConsultBtn')}
            </Button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-6 border-b border-[#DFD9CB] dark:border-[#222E42]" role="tablist" aria-label={t('crm.intake.tabsAria')}>
        {(
          [
            ['inquiries', t('crm.intake.tabInquiries', { count: inquiries.length })],
            ['conflicts', t('crm.intake.tabConflicts', { count: conflictChecks.length })],
            ['consultations', t('crm.intake.tabConsultations', { count: consultations.length })],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`pb-3 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
              tab === key
                ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                : 'border-transparent text-[#526071] dark:text-[#9AA8BA] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'inquiries' && (
        <DataTable
          columns={inquiryColumns}
          rows={inquiries}
          rowKey={(i) => i.inquiryId}
          loading={loading}
          emptyTitle={t('crm.inq.emptyTitle')}
          emptyDescription={t('crm.inq.emptyDesc')}
        />
      )}

      {tab === 'conflicts' && (
        <div className="flex flex-col gap-6">
          <div className="rounded-lg border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] p-4 flex items-start gap-3 text-xs text-[#7D5A1D] dark:text-[#E5C17A]">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong>{t('crm.conflict.bannerStrong')}</strong> {t('crm.conflict.bannerBody')}
            </p>
          </div>

          <DataTable
            columns={conflictColumns}
            rows={conflictChecks}
            rowKey={(c) => c.checkId}
            loading={loading}
            emptyTitle={t('crm.conflict.emptyTitle')}
            emptyDescription={t('crm.conflict.emptyDesc')}
          />

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {t('crm.party.sectionTitle', { count: opposingParties.length })}
              </h3>
              {canWriteCrm && (
                <Button size="sm" variant="outline" onClick={() => setPartyDialogOpen(true)}>
                  {t('crm.party.addBtn')}
                </Button>
              )}
            </div>
            <DataTable
              columns={partyColumns}
              rows={opposingParties}
              rowKey={(p) => p.partyId}
              emptyTitle={t('crm.party.emptyTitle')}
              emptyDescription={t('crm.party.emptyDesc')}
            />
          </section>
        </div>
      )}

      {tab === 'consultations' && (
        <DataTable
          columns={consultColumns}
          rows={consultations}
          rowKey={(c) => c.consultationId}
          loading={loading}
          emptyTitle={t('crm.consult.emptyTitle')}
          emptyDescription={t('crm.consult.emptyDesc')}
        />
      )}

      {/* Create Inquiry Dialog */}
      <Dialog
        open={inquiryDialogOpen}
        onClose={() => setInquiryDialogOpen(false)}
        size="lg"
        title={t('crm.inq.dialogTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setInquiryDialogOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-inquiry-form" loading={creatingInquiry}>
              {t('crm.inq.submitBtn')}
            </Button>
          </>
        }
      >
        <form id="create-inquiry-form" onSubmit={(e) => void handleCreateInquiry(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label={t('crm.inq.fieldName')} required value={applicantName} onChange={(e) => setApplicantName(e.target.value)} />
          <Input
            label={t('crm.inq.fieldMobile')}
            required
            dir="ltr"
            className="text-end font-mono tabular-nums"
            placeholder="09123456789"
            value={applicantMobile}
            onChange={(e) => setApplicantMobile(e.target.value)}
          />
          <Input
            label={t('crm.inq.fieldNidOptional')}
            dir="ltr"
            className="text-end font-mono tabular-nums"
            value={applicantNationalId}
            onChange={(e) => setApplicantNationalId(e.target.value)}
          />
          <Input
            label={t('crm.inq.fieldEmailOptional')}
            type="email"
            dir="ltr"
            className="text-end"
            value={applicantEmail}
            onChange={(e) => setApplicantEmail(e.target.value)}
          />
          <div className="sm:col-span-2">
            <Input label={t('crm.inq.fieldSubject')} required value={inqSubject} onChange={(e) => setInqSubject(e.target.value)} />
          </div>
          <Input label={t('crm.inq.fieldOpposing')} value={inqOpposingParty} onChange={(e) => setInqOpposingParty(e.target.value)} />
          <Input label={t('crm.inq.fieldRelatedOrg')} value={inqRelatedOrg} onChange={(e) => setInqRelatedOrg(e.target.value)} />
          <div className="sm:col-span-2">
            <Textarea label={t('crm.inq.fieldSummary')} required value={inqSummary} onChange={(e) => setInqSummary(e.target.value)} />
          </div>
        </form>
      </Dialog>

      {/* Standalone Conflict Dialog */}
      <Dialog
        open={standaloneConflictOpen}
        onClose={() => setStandaloneConflictOpen(false)}
        title={t('crm.conflict.directDialogTitle')}
        description={t('crm.conflict.directDialogDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setStandaloneConflictOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="standalone-conflict-form" loading={runningProbe}>
              {t('crm.conflict.directSubmitBtn')}
            </Button>
          </>
        }
      >
        <form id="standalone-conflict-form" onSubmit={(e) => void handleRunStandaloneConflict(e)} className="flex flex-col gap-4">
          <Input label={t('crm.conflict.probeNameLabel')} required value={probeName} onChange={(e) => setProbeName(e.target.value)} />
          <Input label={t('crm.conflict.probeNidLabel')} dir="ltr" className="text-end font-mono" value={probeNid} onChange={(e) => setProbeNid(e.target.value)} />
          <Input label={t('crm.conflict.probeMobileLabel')} dir="ltr" className="text-end font-mono" value={probeMobile} onChange={(e) => setProbeMobile(e.target.value)} />
          <Input label={t('crm.conflict.probeOpposingLabel')} value={probeOpposing} onChange={(e) => setProbeOpposing(e.target.value)} />
        </form>
      </Dialog>

      {/* Opposing Party Dialog */}
      <Dialog
        open={partyDialogOpen}
        onClose={() => setPartyDialogOpen(false)}
        title={t('crm.party.dialogTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPartyDialogOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="create-party-form" loading={creatingParty}>
              {t('crm.party.submitBtn')}
            </Button>
          </>
        }
      >
        <form id="create-party-form" onSubmit={(e) => void handleCreateOpposingParty(e)} className="flex flex-col gap-4">
          <Input label={t('crm.party.fieldName')} required value={partyName} onChange={(e) => setPartyName(e.target.value)} />
          <Select
            label={t('crm.party.fieldRole')}
            value={partyRole}
            onChange={(e) => setPartyRole(e.target.value as 'OPPOSING_PARTY' | 'RELATED_PERSON' | 'RELATED_ORGANIZATION')}
            options={[
              { value: 'OPPOSING_PARTY', label: t('crm.party.roleOpposing') },
              { value: 'RELATED_PERSON', label: t('crm.party.roleRelatedPerson') },
              { value: 'RELATED_ORGANIZATION', label: t('crm.party.roleRelatedOrgFull') },
            ]}
          />
          <Input label={t('crm.party.fieldIdOptional')} dir="ltr" className="text-end font-mono" value={partyNid} onChange={(e) => setPartyNid(e.target.value)} />
          <Input label={t('crm.party.fieldPhoneOptional')} dir="ltr" className="text-end font-mono" value={partyMobile} onChange={(e) => setPartyMobile(e.target.value)} />
          <Input label={t('crm.party.fieldCaseTitle')} value={partyCaseTitle} onChange={(e) => setPartyCaseTitle(e.target.value)} />
        </form>
      </Dialog>

      {/* Human Review Conflict Decision Dialog */}
      <Dialog
        open={Boolean(reviewingCheck)}
        onClose={() => setReviewingCheck(null)}
        title={t('crm.conflict.reviewDialogTitle', { name: reviewingCheck?.subjectName ?? '' })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setReviewingCheck(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={submittingReview}
              onClick={() => void handleSubmitConflictDecision('CONFIRMED_CONFLICT')}
            >
              {t('crm.conflict.confirmConflictBtn')}
            </Button>
            <Button
              loading={submittingReview}
              onClick={() => void handleSubmitConflictDecision('CLEARED')}
              icon={<CheckCircle2 className="h-4 w-4" />}
            >
              {t('crm.conflict.clearConflictBtn')}
            </Button>
          </>
        }
      >
        {reviewingCheck && (
          <div className="flex flex-col gap-4">
            {reviewingCheck.matches.length === 0 ? (
              <div className="rounded-md border border-[#BFE0D0] dark:border-[#1E543D] bg-[#ECF7F2] dark:bg-[#0D261D] p-3 text-xs text-[#14533C] dark:text-[#6EE7B7]">
                {t('crm.conflict.noMatchesOverThreshold', { threshold: reviewingCheck.thresholdPercent })}
              </div>
            ) : (
              <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
                {reviewingCheck.matches.map((m) => (
                  <div
                    key={`${m.targetType}-${m.targetId}`}
                    className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-3 text-xs flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                        {m.targetName}
                      </p>
                      <p className="text-[#414E61] dark:text-[#CBD5E1] mt-0.5">
                        {getConflictMatchReason(m, locale)}
                      </p>
                    </div>
                    <StatusBadge
                      tone={m.matchScore >= 90 ? 'danger' : 'warning'}
                      label={t('crm.conflict.scorePercent', { score: m.matchScore })}
                    />
                  </div>
                ))}
              </div>
            )}

            <Textarea
              label={t('crm.conflict.reviewNotesLabel')}
              placeholder={t('crm.conflict.reviewNotesPlaceholder')}
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
            />
          </div>
        )}
      </Dialog>

      {/* Schedule Consultation Dialog */}
      <Dialog
        open={consultOpen}
        onClose={() => setConsultOpen(false)}
        size="lg"
        title={t('crm.consult.scheduleDialogTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConsultOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="schedule-consult-form" loading={schedulingConsult}>
              {t('crm.consult.scheduleSubmitBtn')}
            </Button>
          </>
        }
      >
        <form id="schedule-consult-form" onSubmit={(e) => void handleScheduleConsultation(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <Input
              label={t('crm.consult.fieldClientName')}
              required
              value={consultClientName}
              onChange={(e) => setConsultClientName(e.target.value)}
            />
          </div>
          <Select
            label={t('crm.consult.fieldType')}
            value={consultType}
            onChange={(e) => setConsultType(e.target.value as ConsultationType)}
            options={CONSULTATION_TYPES.map((ct) => ({
              value: ct,
              label: getConsultationTypeLabel(ct, locale),
            }))}
          />
          <Select
            label={t('crm.consult.fieldStage')}
            value={consultStage}
            onChange={(e) => setConsultStage(e.target.value as ConsultationStage)}
            options={CONSULTATION_STAGES.map((s) => ({
              value: s,
              label: getConsultationStageLabel(s, locale),
            }))}
          />
          <Input
            label={t('crm.consult.fieldDateTime')}
            type="datetime-local"
            dir="ltr"
            className="text-end font-mono"
            required
            value={consultDateLocal}
            onChange={(e) => setConsultDateLocal(e.target.value)}
          />
          <Input
            label={t('crm.consult.fieldDuration')}
            type="number"
            dir="ltr"
            className="text-end font-mono"
            value={consultDuration}
            onChange={(e) => setConsultDuration(e.target.value)}
          />
          <Select
            label={t('crm.consult.fieldLawyer')}
            value={consultLawyerUid}
            onChange={(e) => setConsultLawyerUid(e.target.value)}
            options={staffLawyers.map((m) => ({ value: m.uid, label: m.memberDisplayName }))}
          />
          <Input
            label={t('crm.consult.fieldFee', { currency: getCurrencyLabel(activeFirm.currencyUnit) })}
            type="number"
            dir="ltr"
            className="text-end font-mono tabular-nums"
            value={consultFee}
            onChange={(e) => setConsultFee(e.target.value)}
          />
          <Select
            label={t('crm.consult.fieldPaymentStatus')}
            value={consultPayment}
            onChange={(e) => setConsultPayment(e.target.value as 'UNPAID' | 'PAID' | 'WAIVED')}
            options={[
              { value: 'UNPAID', label: t('crm.consult.payUnpaid') },
              { value: 'PAID', label: t('crm.consult.payPaid') },
              { value: 'WAIVED', label: t('crm.consult.payWaivedShort') },
            ]}
          />
          <div className="sm:col-span-2">
            <Textarea
              label={t('crm.consult.fieldPreNotes')}
              value={consultNotes}
              onChange={(e) => setConsultNotes(e.target.value)}
            />
          </div>
        </form>
      </Dialog>

      {/* Edit Consultation Outcome Dialog */}
      <Dialog
        open={Boolean(editingConsult)}
        onClose={() => setEditingConsult(null)}
        title={t('crm.consult.editDialogTitle', { name: editingConsult?.clientName ?? '' })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditingConsult(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={updatingConsult} onClick={() => void handleUpdateConsultation()} icon={<UserCheck className="h-4 w-4" />}>
              {t('crm.consult.saveOutcomeBtn')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('crm.consult.fieldStatus')}
              value={editConsultStatus}
              onChange={(e) => setEditConsultStatus(e.target.value as ConsultationStatus)}
              options={CONSULTATION_STATUSES.map((s) => ({
                value: s,
                label: getConsultationStatusLabel(s, locale),
              }))}
            />
            <Select
              label={t('crm.consult.fieldPayShort')}
              value={editConsultPayment}
              onChange={(e) => setEditConsultPayment(e.target.value as 'UNPAID' | 'PAID' | 'WAIVED')}
              options={[
                { value: 'UNPAID', label: t('crm.consult.payUnpaid') },
                { value: 'PAID', label: t('crm.consult.payPaid') },
                { value: 'WAIVED', label: t('crm.consult.payWaivedShort') },
              ]}
            />
          </div>
          <Textarea
            label={t('crm.consult.fieldLegalNotes')}
            value={editConsultNotes}
            onChange={(e) => setEditConsultNotes(e.target.value)}
          />
        </div>
      </Dialog>
      {DeleteConfirmModal}
    </div>
  );
}
