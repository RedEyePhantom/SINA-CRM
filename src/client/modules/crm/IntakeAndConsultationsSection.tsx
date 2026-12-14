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
import {
  CONFLICT_REVIEW_LABELS_FA,
  CONSULTATION_STAGE_LABELS_FA,
  CONSULTATION_STAGES,
  CONSULTATION_STATUS_LABELS_FA,
  CONSULTATION_STATUSES,
  CONSULTATION_TYPE_LABELS_FA,
  CONSULTATION_TYPES,
  INQUIRY_STATUS_LABELS_FA,
  clientInquirySchema,
  consultationSchema,
  opposingPartySchema,
  type ConflictReviewStatus,
  type ConsultationStage,
  type ConsultationStatus,
  type ConsultationType,
  type InquiryStatus,
} from '../../../shared/crm/crmTypes.ts';
import { formatMoney, getCurrencyLabel } from '../../../shared/localization/currency.ts';
import { formatJalaliDateTime, toLatinDigits, toPersianDigits } from '../../../shared/localization/jalali.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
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
        title: 'خطای ثبت تقاضای مشاوره',
        description: parsed.error.issues[0]?.message,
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
      notify({ tone: 'success', title: 'تقاضای مشاوره ثبت شد' });
    } catch {
      notify({ tone: 'error', title: 'خطا در ثبت تقاضا' });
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
        title: 'پایش تعارض منافع اجرا شد',
        description: `${toPersianDigits(result.matchCount)} مورد تشابه یافت شد (در انتظار تصمیم انسانی).`,
      });
    } catch {
      notify({ tone: 'error', title: 'خطا در اجرای پایش تعارض' });
    }
  };

  const handleRunStandaloneConflict = async (e: React.FormEvent) => {
    e.preventDefault();
    if (probeName.trim().length < 2) {
      notify({ tone: 'error', title: 'نام سوژه استعلام را وارد کنید' });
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
        title: 'استعلام تعارض ثبت شد',
        description: `${toPersianDigits(res.matchCount)} مورد تطابق احتمالی نیازمند بررسی انسانی.`,
      });
    } catch {
      notify({ tone: 'error', title: 'خطا در اجرای استعلام' });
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
        title: 'خطای فرم طرف مقابل',
        description: parsed.error.issues[0]?.message,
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
      notify({ tone: 'success', title: 'طرف مقابل در پایگاه تعارض منافع ثبت شد' });
    } catch {
      notify({ tone: 'error', title: 'خطا در ثبت طرف مقابل' });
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
        profile?.displayName ?? user.email ?? 'وکیل بررسی‌کننده',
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
            ? 'تایید انسانی عدم تعارض ثبت شد'
            : 'تعارض منافع قطعی ثبت و منع وکالت اعمال شد',
      });
    } catch {
      notify({
        tone: 'error',
        title: 'خطا در ثبت تصمیم تعارض',
        description: 'تنها وکیل پایه یک، وکیل ارشد یا مدیر موسسه مجاز به تصمیم‌گیری نهایی تعارض است.',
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
        title: 'خطای زمان‌بندی مشاوره',
        description: parsed.error.issues[0]?.message,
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
        assignedLawyerName: lawyer?.memberDisplayName ?? profile?.displayName ?? 'وکیل موسسه',
      });
      setConsultOpen(false);
      setTab('consultations');
      notify({ tone: 'success', title: 'وقت مشاوره حقوقی با موفقیت ثبت شد' });
    } catch {
      notify({ tone: 'error', title: 'خطا در ثبت وقت مشاوره' });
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
      notify({ tone: 'success', title: 'وضعیت و یادداشت مشاوره ثبت شد' });
    } catch {
      notify({ tone: 'error', title: 'خطا در به‌روزرسانی مشاوره' });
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
      );
      notify({
        tone: 'success',
        title:
          action === 'MATTER_PREP_READY'
            ? 'مشاوره به موکل فعال و آماده تشکیل پرونده تبدیل شد'
            : 'مشاوره به موکل در انتظار قرارداد تبدیل شد',
      });
    } catch {
      notify({ tone: 'error', title: 'خطا در تبدیل مشاوره به موکل' });
    }
  };

  const inquiryColumns: ColumnDef<ClientInquiryDoc>[] = [
    {
      key: 'applicant',
      header: 'متقاضی',
      render: (inq) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium">{inq.applicantName}</p>
            <TestDataBadge id={inq.inquiryId} />
          </div>
          <p className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {toPersianDigits(inq.applicantMobile)}
          </p>
        </div>
      ),
    },
    {
      key: 'subject',
      header: 'موضوع و طرف مقابل',
      render: (inq) => (
        <div className="text-xs">
          <p className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{inq.subject}</p>
          {inq.opposingPartyName && (
            <p className="text-[#64748B] dark:text-[#94A3B8] mt-0.5">
              طرف مقابل: {inq.opposingPartyName}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'وضعیت',
      render: (inq) => (
        <StatusBadge tone={inquiryTone(inq.status)} label={INQUIRY_STATUS_LABELS_FA[inq.status]} />
      ),
    },
    {
      key: 'actions',
      header: 'گردش پذیرش',
      align: 'end',
      render: (inq) => (
        <div className="flex flex-wrap justify-end gap-2">
          {canRunConflict && !inq.conflictCheckId && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleRunConflictOnInquiry(inq)}
            >
              پایش تعارض
            </Button>
          )}
          {canWriteConsult && inq.status !== 'DECLINED' && inq.status !== 'CONVERTED' && (
            <Button size="sm" onClick={() => openScheduleDialog(inq)}>
              وقت مشاوره
            </Button>
          )}
          {canWriteCrm && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`حذف تقاضای ${inq.applicantName}`}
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
              حذف
            </Button>
          )}
        </div>
      ),
    },
  ];

  const conflictColumns: ColumnDef<ConflictCheckDoc>[] = [
    {
      key: 'subject',
      header: 'سوژه بررسی و طرف مقابل',
      render: (chk) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium">{chk.subjectName}</p>
            <TestDataBadge id={chk.checkId} />
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            {chk.opposingPartyName ? `طرف مقابل: ${chk.opposingPartyName}` : 'پایش عمومی'}
          </p>
        </div>
      ),
    },
    {
      key: 'matches',
      header: 'تشابه‌های یافت‌شده',
      render: (chk) => (
        <div className="text-xs">
          <p className="font-medium tabular-nums">
            {toPersianDigits(chk.matches.length)} مورد (بیشترین: {toPersianDigits(chk.highestScore)}٪)
          </p>
          {chk.matches[0] && (
            <p className="text-[#64748B] dark:text-[#94A3B8] mt-0.5 truncate max-w-[260px]">
              {chk.matches[0].targetName} — {chk.matches[0].matchReason}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'وضعیت تصمیم انسانی',
      render: (chk) => (
        <StatusBadge
          tone={conflictTone(chk.reviewStatus)}
          label={CONFLICT_REVIEW_LABELS_FA[chk.reviewStatus]}
        />
      ),
    },
    {
      key: 'actions',
      header: 'تصمیم وکیل',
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
              بررسی و تصمیم نهایی
            </Button>
          ) : (
            <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              {chk.reviewedByName ? `تایید: ${chk.reviewedByName}` : 'در انتظار وکیل'}
            </span>
          )}
          {canWriteCrm && (isAdminRole || chk.reviewStatus === 'PENDING_HUMAN_REVIEW') && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`حذف استعلام تعارض ${chk.subjectName}`}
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
              حذف
            </Button>
          )}
        </div>
      ),
    },
  ];

  const partyColumns: ColumnDef<OpposingPartyDoc>[] = [
    {
      key: 'name',
      header: 'نام شخص / سازمان',
      render: (p) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium">{p.fullName}</span>
          <TestDataBadge id={p.partyId} />
        </div>
      ),
    },
    {
      key: 'role',
      header: 'نقش در فهرست',
      render: (p) => (
        <span className="text-xs">
          {p.partyRole === 'OPPOSING_PARTY'
            ? 'طرف مقابل دعوا'
            : p.partyRole === 'RELATED_ORGANIZATION'
              ? 'سازمان مرتبط'
              : 'شخص مرتبط'}
        </span>
      ),
    },
    {
      key: 'id',
      header: 'شناسه / موبایل',
      render: (p) => (
        <span className="text-xs font-mono tabular-nums">
          {p.nationalId ? toPersianDigits(p.nationalId) : p.mobile ? toPersianDigits(p.mobile) : '—'}
        </span>
      ),
    },
    { key: 'case', header: 'عنوان مرتبط', render: (p) => <span className="text-xs">{p.relatedCaseTitle || '—'}</span> },
    {
      key: 'actions',
      header: 'عملیات',
      align: 'end',
      render: (p) =>
        canWriteCrm ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label={`حذف ${p.fullName}`}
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
            حذف
          </Button>
        ) : (
          <span className="text-xs text-[#64748B]">—</span>
        ),
    },
  ];

  const consultColumns: ColumnDef<ConsultationDoc>[] = [
    {
      key: 'client',
      header: 'متقاضی / موکل',
      render: (con) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium">{con.clientName}</p>
            <TestDataBadge id={con.consultationId} />
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            {CONSULTATION_TYPE_LABELS_FA[con.consultationType]} · {CONSULTATION_STAGE_LABELS_FA[con.consultationStage]}
          </p>
        </div>
      ),
    },
    {
      key: 'time',
      header: 'زمان و وکیل مسئول',
      render: (con) => (
        <div className="text-xs">
          <p className="tabular-nums font-medium">{formatJalaliDateTime(con.scheduledAtIso)}</p>
          <p className="text-[#64748B] dark:text-[#94A3B8]">{con.assignedLawyerName}</p>
        </div>
      ),
    },
    {
      key: 'fee',
      header: 'حق‌المشاوره',
      numeric: true,
      render: (con) => (
        <div className="text-xs">
          <p className="tabular-nums font-medium">{formatMoney(con.feeAmount, con.currencyUnit)}</p>
          <p className="text-[#64748B] dark:text-[#94A3B8]">
            {con.paymentStatus === 'PAID'
              ? 'پرداخت‌شده'
              : con.paymentStatus === 'WAIVED'
                ? 'معاف/رایگان'
                : 'در انتظار پرداخت'}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'وضعیت',
      render: (con) => (
        <div className="flex flex-col gap-1 items-start">
          <StatusBadge
            tone={consultationTone(con.status)}
            label={CONSULTATION_STATUS_LABELS_FA[con.status]}
          />
          {con.postConsultationAction !== 'NONE' && (
            <span className="text-[11px] text-[#14533C] dark:text-[#6EE7B7]">
              {con.postConsultationAction === 'MATTER_PREP_READY'
                ? 'آماده تشکیل پرونده'
                : 'تبدیل‌شده به موکل'}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'اقدامات',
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
              یادداشت و وضعیت
            </Button>
          )}
          {canWriteCrm && con.postConsultationAction === 'NONE' && (
            <Button
              size="sm"
              onClick={() => void handleConvertConsultation(con, 'MATTER_PREP_READY')}
            >
              تبدیل به موکل فعال
            </Button>
          )}
          {canWriteCrm && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`حذف مشاوره ${con.clientName}`}
              icon={<Trash2 className="h-3.5 w-3.5 text-[#991B1B]" aria-hidden="true" />}
              onClick={() =>
                requestDelete({
                  resourceType: 'CONSULTATION',
                  collectionPath: `firms/${activeFirm.firmId}/consultations`,
                  docId: con.consultationId,
                  title: `مشاوره ${con.clientName}`,
                  record: con as unknown as Record<string, unknown>,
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
              پذیرش موکل، پایش تعارض منافع و مدیریت مشاوره‌ها
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              آستانه حساسیت تشابه اسمی فعلی: {toPersianDigits(thresholdPercent)}٪ · موارد نیازمند بررسی انسانی: {toPersianDigits(pendingConflictsCount)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWriteCrm && (
            <Button size="sm" onClick={() => setInquiryDialogOpen(true)} icon={<ClipboardList className="h-4 w-4" />}>
              ثبت تقاضای جدید
            </Button>
          )}
          {canRunConflict && (
            <Button size="sm" variant="outline" onClick={() => setStandaloneConflictOpen(true)} icon={<ShieldAlert className="h-4 w-4" />}>
              استعلام مستقیم تعارض
            </Button>
          )}
          {canWriteConsult && (
            <Button size="sm" variant="secondary" onClick={() => openScheduleDialog()} icon={<CalendarPlus className="h-4 w-4" />}>
              تعیین وقت مشاوره
            </Button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-6 border-b border-[#DFD9CB] dark:border-[#222E42]" role="tablist" aria-label="تب‌های پذیرش و تعارض منافع">
        {(
          [
            ['inquiries', `تقاضاهای پذیرش (${toPersianDigits(inquiries.length)})`],
            ['conflicts', `پایش تعارض منافع (${toPersianDigits(conflictChecks.length)})`],
            ['consultations', `مشاوره‌ها و تبدیل (${toPersianDigits(consultations.length)})`],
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
                : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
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
          emptyTitle="هنوز تقاضای مشاوره‌ای ثبت نشده است"
          emptyDescription="تقاضاهای تلفنی، حضوری یا ارجاعی را ثبت کرده و پیش از پذیرش وکالت وارد پایش تعارض منافع کنید."
        />
      )}

      {tab === 'conflicts' && (
        <div className="flex flex-col gap-6">
          <div className="rounded-lg border border-[#E6D5B0] dark:border-[#6E5322] bg-[#FAF3E4] dark:bg-[#241B0D] p-4 flex items-start gap-3 text-xs text-[#7D5A1D] dark:text-[#E5C17A]">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong>قاعده غیرقابل نقض تعارض منافع:</strong> سامانه به‌صورت خودکار هیچ تعارض حقوقی قطعی اعلام نمی‌کند؛ تمامی تطابق‌های شناسه یا تشابه اسمی صرفاً برای بررسی و تصمیم صریح انسانی وکیل ثبت می‌شوند.
            </p>
          </div>

          <DataTable
            columns={conflictColumns}
            rows={conflictChecks}
            rowKey={(c) => c.checkId}
            loading={loading}
            emptyTitle="سابقه‌ای از پایش تعارض منافع وجود ندارد"
            emptyDescription="می‌توانید از فهرست تقاضاها یا دکمه «استعلام مستقیم تعارض» یک بررسی جدید اجرا کنید."
          />

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                فهرست طرف‌های مقابل و اشخاص/سازمان‌های مرتبط ({toPersianDigits(opposingParties.length)})
              </h3>
              {canWriteCrm && (
                <Button size="sm" variant="outline" onClick={() => setPartyDialogOpen(true)}>
                  افزودن طرف مقابل به پایگاه تعارض
                </Button>
              )}
            </div>
            <DataTable
              columns={partyColumns}
              rows={opposingParties}
              rowKey={(p) => p.partyId}
              emptyTitle="طرف مقابلی ثبت نشده است"
              emptyDescription="ثبت طرف‌های مقابل دعاوی و سازمان‌های مرتبط دقت پایش تعارض منافع را افزایش می‌دهد."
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
          emptyTitle="مشاوره‌ای زمان‌بندی نشده است"
          emptyDescription="پس از تایید نبود تعارض منافع، وقت مشاوره حضوری، تلفنی یا آنلاین را تنظیم و پس از انجام به موکل رسمی تبدیل کنید."
        />
      )}

      {/* Create Inquiry Dialog */}
      <Dialog
        open={inquiryDialogOpen}
        onClose={() => setInquiryDialogOpen(false)}
        size="lg"
        title="ثبت تقاضای پذیرش / مشاوره"
        footer={
          <>
            <Button variant="ghost" onClick={() => setInquiryDialogOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="create-inquiry-form" loading={creatingInquiry}>
              ثبت تقاضا
            </Button>
          </>
        }
      >
        <form id="create-inquiry-form" onSubmit={(e) => void handleCreateInquiry(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="نام متقاضی" required value={applicantName} onChange={(e) => setApplicantName(e.target.value)} />
          <Input
            label="شماره موبایل"
            required
            dir="ltr"
            className="text-end font-mono tabular-nums"
            placeholder="09123456789"
            value={applicantMobile}
            onChange={(e) => setApplicantMobile(e.target.value)}
          />
          <Input
            label="شناسه ملی (اختیاری)"
            dir="ltr"
            className="text-end font-mono tabular-nums"
            value={applicantNationalId}
            onChange={(e) => setApplicantNationalId(e.target.value)}
          />
          <Input
            label="ایمیل (اختیاری)"
            type="email"
            dir="ltr"
            className="text-end"
            value={applicantEmail}
            onChange={(e) => setApplicantEmail(e.target.value)}
          />
          <div className="sm:col-span-2">
            <Input label="موضوع درخواست" required value={inqSubject} onChange={(e) => setInqSubject(e.target.value)} />
          </div>
          <Input label="طرف مقابل احتمالی" value={inqOpposingParty} onChange={(e) => setInqOpposingParty(e.target.value)} />
          <Input label="سازمان / شرکت مرتبط" value={inqRelatedOrg} onChange={(e) => setInqRelatedOrg(e.target.value)} />
          <div className="sm:col-span-2">
            <Textarea label="خلاصه شرح ماوقع" required value={inqSummary} onChange={(e) => setInqSummary(e.target.value)} />
          </div>
        </form>
      </Dialog>

      {/* Standalone Conflict Dialog */}
      <Dialog
        open={standaloneConflictOpen}
        onClose={() => setStandaloneConflictOpen(false)}
        title="استعلام مستقیم تعارض منافع"
        description="تطابق با موکلین، طرف‌های مقابل، سازمان‌ها و تقاضاهای ثبت‌شده موسسه بررسی می‌شود."
        footer={
          <>
            <Button variant="ghost" onClick={() => setStandaloneConflictOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="standalone-conflict-form" loading={runningProbe}>
              اجرای پایش
            </Button>
          </>
        }
      >
        <form id="standalone-conflict-form" onSubmit={(e) => void handleRunStandaloneConflict(e)} className="flex flex-col gap-4">
          <Input label="نام کامل شخص یا سازمان متقاضی" required value={probeName} onChange={(e) => setProbeName(e.target.value)} />
          <Input label="شناسه ملی / ثبتی (اختیاری)" dir="ltr" className="text-end font-mono" value={probeNid} onChange={(e) => setProbeNid(e.target.value)} />
          <Input label="موبایل (اختیاری)" dir="ltr" className="text-end font-mono" value={probeMobile} onChange={(e) => setProbeMobile(e.target.value)} />
          <Input label="نام طرف مقابل (اختیاری)" value={probeOpposing} onChange={(e) => setProbeOpposing(e.target.value)} />
        </form>
      </Dialog>

      {/* Opposing Party Dialog */}
      <Dialog
        open={partyDialogOpen}
        onClose={() => setPartyDialogOpen(false)}
        title="ثبت طرف مقابل یا سازمان مرتبط در پایگاه تعارض"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPartyDialogOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="create-party-form" loading={creatingParty}>
              ثبت رکورد
            </Button>
          </>
        }
      >
        <form id="create-party-form" onSubmit={(e) => void handleCreateOpposingParty(e)} className="flex flex-col gap-4">
          <Input label="نام کامل شخص / شرکت" required value={partyName} onChange={(e) => setPartyName(e.target.value)} />
          <Select
            label="نوع نقش"
            value={partyRole}
            onChange={(e) => setPartyRole(e.target.value as 'OPPOSING_PARTY' | 'RELATED_PERSON' | 'RELATED_ORGANIZATION')}
            options={[
              { value: 'OPPOSING_PARTY', label: 'طرف مقابل دعوا' },
              { value: 'RELATED_PERSON', label: 'شخص مرتبط' },
              { value: 'RELATED_ORGANIZATION', label: 'سازمان / شرکت مرتبط' },
            ]}
          />
          <Input label="شناسه ملی / ثبتی (اختیاری)" dir="ltr" className="text-end font-mono" value={partyNid} onChange={(e) => setPartyNid(e.target.value)} />
          <Input label="شماره تماس (اختیاری)" dir="ltr" className="text-end font-mono" value={partyMobile} onChange={(e) => setPartyMobile(e.target.value)} />
          <Input label="عنوان دعوا یا موضوع مرتبط" value={partyCaseTitle} onChange={(e) => setPartyCaseTitle(e.target.value)} />
        </form>
      </Dialog>

      {/* Human Review Conflict Decision Dialog */}
      <Dialog
        open={Boolean(reviewingCheck)}
        onClose={() => setReviewingCheck(null)}
        title={`بررسی انسانی تعارض منافع: ${reviewingCheck?.subjectName ?? ''}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setReviewingCheck(null)}>
              انصراف
            </Button>
            <Button
              variant="danger"
              loading={submittingReview}
              onClick={() => void handleSubmitConflictDecision('CONFIRMED_CONFLICT')}
            >
              تایید تعارض قطعی (منع وکالت)
            </Button>
            <Button
              loading={submittingReview}
              onClick={() => void handleSubmitConflictDecision('CLEARED')}
              icon={<CheckCircle2 className="h-4 w-4" />}
            >
              تایید عدم تعارض (مجاز به ادامه)
            </Button>
          </>
        }
      >
        {reviewingCheck && (
          <div className="flex flex-col gap-4">
            {reviewingCheck.matches.length === 0 ? (
              <div className="rounded-md border border-[#BFE0D0] dark:border-[#1E543D] bg-[#ECF7F2] dark:bg-[#0D261D] p-3 text-xs text-[#14533C] dark:text-[#6EE7B7]">
                هیچ تشابه بالاتر از آستانه ({toPersianDigits(reviewingCheck.thresholdPercent)}٪) یافت نشد. برای ادامه لطفاً تصمیم انسانی خود را تایید کنید.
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
                      <p className="text-[#475569] dark:text-[#CBD5E1] mt-0.5">{m.matchReason}</p>
                    </div>
                    <StatusBadge
                      tone={m.matchScore >= 90 ? 'danger' : 'warning'}
                      label={`${toPersianDigits(m.matchScore)}٪`}
                    />
                  </div>
                ))}
              </div>
            )}

            <Textarea
              label="توضیحات و استدلال وکیل بررسی‌کننده"
              placeholder="مستندات عدم تعارض یا علت رد وکالت را یادداشت کنید..."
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
        title="تعیین وقت مشاوره حقوقی"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConsultOpen(false)}>
              انصراف
            </Button>
            <Button type="submit" form="schedule-consult-form" loading={schedulingConsult}>
              ثبت وقت مشاوره
            </Button>
          </>
        }
      >
        <form id="schedule-consult-form" onSubmit={(e) => void handleScheduleConsultation(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <Input
              label="نام متقاضی / موکل"
              required
              value={consultClientName}
              onChange={(e) => setConsultClientName(e.target.value)}
            />
          </div>
          <Select
            label="نوع مشاوره"
            value={consultType}
            onChange={(e) => setConsultType(e.target.value as ConsultationType)}
            options={CONSULTATION_TYPES.map((t) => ({ value: t, label: CONSULTATION_TYPE_LABELS_FA[t] }))}
          />
          <Select
            label="مرحله مشاوره"
            value={consultStage}
            onChange={(e) => setConsultStage(e.target.value as ConsultationStage)}
            options={CONSULTATION_STAGES.map((s) => ({ value: s, label: CONSULTATION_STAGE_LABELS_FA[s] }))}
          />
          <Input
            label="تاریخ و ساعت مشاوره"
            type="datetime-local"
            dir="ltr"
            className="text-end font-mono"
            required
            value={consultDateLocal}
            onChange={(e) => setConsultDateLocal(e.target.value)}
          />
          <Input
            label="مدت (دقیقه)"
            type="number"
            dir="ltr"
            className="text-end font-mono"
            value={consultDuration}
            onChange={(e) => setConsultDuration(e.target.value)}
          />
          <Select
            label="وکیل مسئول مشاوره"
            value={consultLawyerUid}
            onChange={(e) => setConsultLawyerUid(e.target.value)}
            options={staffLawyers.map((m) => ({ value: m.uid, label: m.memberDisplayName }))}
          />
          <Input
            label={`حق‌المشاوره (${getCurrencyLabel(activeFirm.currencyUnit)})`}
            type="number"
            dir="ltr"
            className="text-end font-mono tabular-nums"
            value={consultFee}
            onChange={(e) => setConsultFee(e.target.value)}
          />
          <Select
            label="وضعیت پرداخت حق‌المشاوره"
            value={consultPayment}
            onChange={(e) => setConsultPayment(e.target.value as 'UNPAID' | 'PAID' | 'WAIVED')}
            options={[
              { value: 'UNPAID', label: 'در انتظار پرداخت' },
              { value: 'PAID', label: 'پرداخت‌شده' },
              { value: 'WAIVED', label: 'معاف از هزینه' },
            ]}
          />
          <div className="sm:col-span-2">
            <Textarea
              label="توضیحات پیش از جلسه"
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
        title={`نتیجه و یادداشت مشاوره: ${editingConsult?.clientName ?? ''}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditingConsult(null)}>
              انصراف
            </Button>
            <Button loading={updatingConsult} onClick={() => void handleUpdateConsultation()} icon={<UserCheck className="h-4 w-4" />}>
              ذخیره وضعیت
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="وضعیت جلسه"
              value={editConsultStatus}
              onChange={(e) => setEditConsultStatus(e.target.value as ConsultationStatus)}
              options={CONSULTATION_STATUSES.map((s) => ({
                value: s,
                label: CONSULTATION_STATUS_LABELS_FA[s],
              }))}
            />
            <Select
              label="وضعیت پرداخت"
              value={editConsultPayment}
              onChange={(e) => setEditConsultPayment(e.target.value as 'UNPAID' | 'PAID' | 'WAIVED')}
              options={[
                { value: 'UNPAID', label: 'در انتظار پرداخت' },
                { value: 'PAID', label: 'پرداخت‌شده' },
                { value: 'WAIVED', label: 'معاف از هزینه' },
              ]}
            />
          </div>
          <Textarea
            label="یادداشت حقوقی و جمع‌بندی مشاوره"
            value={editConsultNotes}
            onChange={(e) => setEditConsultNotes(e.target.value)}
          />
        </div>
      </Dialog>
      {DeleteConfirmModal}
    </div>
  );
}
