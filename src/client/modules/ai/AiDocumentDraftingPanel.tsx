import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileSearch,
  FileSignature,
  History,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AI_SOURCE_CATEGORIES,
  AI_SOURCE_CATEGORY_LABELS_FA,
  type AiContextSnippet,
  type AiSourceCategory,
} from '../../../shared/ai/aiTypes.ts';
import {
  AI_ANALYSIS_FOCUS_LABELS_FA,
  AI_ANALYSIS_FOCUS_MODES,
  AI_DRAFT_DOCUMENT_TYPES,
  AI_DRAFT_STATUS_LABELS_FA,
  AI_DRAFT_TYPE_LABELS_FA,
  canFinalizeAiDraft,
  type AiAnalysisFocusMode,
  type AiDocumentAnalysisResult,
  type AiDraftDocumentType,
  type AiDraftStatus,
} from '../../../shared/ai/draftingTypes.ts';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { formatJalaliDateTime, toPersianDigits } from '../../../shared/localization/jalali.ts';
import { buildRagContextSnippets, type RankedKnowledgeHit } from '../../../shared/rag/ragTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import type { FirmDocumentDoc } from '../documents/documentService.ts';
import type { MatterDoc } from '../matters/matterService.ts';
import { retrieveGroundedRagHits, type KnowledgeChunkDoc } from '../rag/knowledgeService.ts';
import type { AiGovernancePolicyDoc } from './aiService.ts';
import {
  generateAndSaveAiDraft,
  reviewOrFinalizeAiDraft,
  runDocumentDeepAnalysis,
  saveManualDraftRevision,
  type AiDraftDoc,
  type AiDraftVersionDoc,
} from './draftingService.ts';
import { useFirmDrafts } from './useFirmDrafts.ts';

interface AiDocumentDraftingPanelProps {
  mode: 'analysis' | 'drafting';
  policy: AiGovernancePolicyDoc;
  matters: readonly MatterDoc[];
  documents: readonly FirmDocumentDoc[];
  knowledgeChunks: readonly KnowledgeChunkDoc[];
  onSwitchToDrafting?: () => void;
}

function getDraftStatusTone(status: AiDraftStatus): StatusTone {
  if (status === 'FINALIZED' || status === 'APPROVED') return 'success';
  if (status === 'REJECTED') return 'danger';
  return 'warning';
}

function getRiskTone(level: 'HIGH' | 'MEDIUM' | 'LOW'): StatusTone {
  if (level === 'HIGH') return 'danger';
  if (level === 'MEDIUM') return 'warning';
  return 'success';
}

function getRiskLabelFa(level: 'HIGH' | 'MEDIUM' | 'LOW'): string {
  if (level === 'HIGH') return 'ریسک بالا';
  if (level === 'MEDIUM') return 'ریسک متوسط';
  return 'ریسک پایین';
}

function getVersionOriginLabelFa(origin: AiDraftVersionDoc['changeOrigin']): string {
  if (origin === 'AI_GENERATED') return 'تولید اولیه با هوش مصنوعی';
  if (origin === 'AI_REGENERATED') return 'بازنویسی با هوش مصنوعی';
  return 'ویرایش دستی وکیل';
}

export function AiDocumentDraftingPanel({
  mode,
  policy,
  matters,
  documents,
  knowledgeChunks,
  onSwitchToDrafting,
}: AiDocumentDraftingPanelProps) {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { notify } = useToast();

  const roles = activeMembership?.roles ?? [];
  const isAdminRole = roles.includes('FIRM_OWNER') || roles.includes('FIRM_ADMIN');
  const canUseAi = hasPermission(roles, 'ai.assistant.use');
  const canApproveDraft = hasPermission(roles, 'ai.draft.approve');

  // Shared draft selector & subscriptions
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [creatingNewDraft, setCreatingNewDraft] = useState(true);
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete((deleted) => {
    if (deleted.resourceType === 'AI_DRAFT' && deleted.docId === selectedDraftId) {
      setCreatingNewDraft(true);
      setSelectedDraftId(null);
    }
  });
  const { loadingDrafts, loadingVersions, drafts, versions } = useFirmDrafts(
    creatingNewDraft ? null : selectedDraftId,
  );

  const selectedDraft = useMemo(
    () =>
      creatingNewDraft ? null : drafts.find((d) => d.draftId === selectedDraftId) ?? null,
    [creatingNewDraft, drafts, selectedDraftId],
  );

  // Document Deep Analysis State
  const [analysisMatterId, setAnalysisMatterId] = useState('');
  const [analysisDocId, setAnalysisDocId] = useState('');
  const [analysisDocTitle, setAnalysisDocTitle] = useState('');
  const [analysisDocText, setAnalysisDocText] = useState('');
  const [analysisFocus, setAnalysisFocus] = useState<AiAnalysisFocusMode>('FULL_AUDIT');
  const [analysisUseRag, setAnalysisUseRag] = useState(true);
  const [analysisConsent, setAnalysisConsent] = useState(false);
  const [analyzingDoc, setAnalyzingDoc] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<AiDocumentAnalysisResult | null>(null);

  // Legal Drafting State
  const [draftTitle, setDraftTitle] = useState('');
  const [draftType, setDraftType] = useState<AiDraftDocumentType>('DEFENSE_BRIEF');
  const [draftMatterId, setDraftMatterId] = useState('');
  const [draftLinkedDocId, setDraftLinkedDocId] = useState('');
  const [draftInstructions, setDraftInstructions] = useState('');
  const [draftUseRag, setDraftUseRag] = useState(true);
  const [draftConsent, setDraftConsent] = useState(false);
  const [enabledSources, setEnabledSources] = useState<AiSourceCategory[]>([
    'PRIVATE_FIRM',
    'OFFICIAL_LEGAL',
  ]);
  const [generatingDraft, setGeneratingDraft] = useState(false);

  // Editor + Manual Revision State
  const [editorTitle, setEditorTitle] = useState('');
  const [editorContent, setEditorContent] = useState('');
  const [manualChangeSummary, setManualChangeSummary] = useState('');
  const [savingRevision, setSavingRevision] = useState(false);

  // Review / Finalize Dialog State
  const [reviewDialog, setReviewDialog] = useState<{
    draft: AiDraftDoc;
    decision: 'APPROVED' | 'NEEDS_REVISION' | 'REJECTED' | 'FINALIZED';
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    setEnabledSources((prev) => {
      const next = prev.filter((src) => {
        if (src === 'PRIVATE_FIRM') return policy.allowPrivateFirmContext;
        if (src === 'OFFICIAL_LEGAL') return policy.allowOfficialLegalSources;
        return policy.allowInternetSources;
      });
      if (next.length > 0) return next;
      if (policy.allowOfficialLegalSources) return ['OFFICIAL_LEGAL'];
      if (policy.allowPrivateFirmContext) return ['PRIVATE_FIRM'];
      return ['INTERNET_RESEARCH'];
    });
  }, [policy]);

  useEffect(() => {
    if (selectedDraft) {
      setEditorTitle(selectedDraft.title);
      setEditorContent(selectedDraft.currentContent);
      setManualChangeSummary('');
    }
  }, [selectedDraft?.draftId, selectedDraft?.currentVersionId]);

  const toggleSource = (cat: AiSourceCategory) => {
    if (cat === 'PRIVATE_FIRM' && !policy.allowPrivateFirmContext) return;
    if (cat === 'OFFICIAL_LEGAL' && !policy.allowOfficialLegalSources) return;
    if (cat === 'INTERNET_RESEARCH' && !policy.allowInternetSources) return;
    setEnabledSources((prev) => {
      if (prev.includes(cat)) {
        return prev.length > 1 ? prev.filter((c) => c !== cat) : prev;
      }
      return [...prev, cat];
    });
  };

  const handleLoadFirmDocForAnalysis = (docId: string) => {
    setAnalysisDocId(docId);
    const target = documents.find((d) => d.docId === docId);
    if (!target) return;
    setAnalysisDocTitle(target.title);
    const extracted = (
      target.extractedTextPreview ||
      target.ocrSummary ||
      target.description ||
      ''
    ).trim();
    if (extracted) {
      setAnalysisDocText(extracted);
    }
    if (target.matterId) {
      setAnalysisMatterId(target.matterId);
    }
  };

  const buildMatterContextSnippet = (matter: MatterDoc | null): AiContextSnippet[] => {
    if (!matter || !enabledSources.includes('PRIVATE_FIRM')) return [];
    return [
      {
        sourceType: 'MATTER_INFO',
        label: `پرونده ${matter.internalRef} — ${matter.title}`,
        content: [
          `عنوان پرونده: ${matter.title}`,
          `موکل اصلی: ${matter.primaryClientName}`,
          `وضعیت پرونده: ${matter.status}`,
          `شرح: ${matter.description ?? 'ثبت نشده'}`,
        ].join('\n'),
      },
    ];
  };

  const handleRunDocumentAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeFirm) return;
    if (!analysisConsent) {
      notify({
        title: 'پیش از ارسال متن سند برای تحلیل، تاییدیه آگاهانه و بازبینی وکیل را علامت بزنید.',
        tone: 'warning',
      });
      return;
    }

    const matter = matters.find((m) => m.matterId === analysisMatterId) ?? null;
    setAnalyzingDoc(true);
    try {
      let ragHits: RankedKnowledgeHit[] = [];
      if (analysisUseRag && knowledgeChunks.length > 0) {
        const ragRes = await retrieveGroundedRagHits({
          firmId: activeFirm.firmId,
          chunks: knowledgeChunks,
          queryText: `${analysisDocTitle}\n${analysisDocText.slice(0, 600)}`,
          allowedSources: enabledSources,
          activeMatterId: matter?.matterId ?? null,
          restrictToMatter: false,
          topK: 3,
        });
        ragHits = ragRes.hits;
      }

      const snippets = [
        ...buildRagContextSnippets(ragHits),
        ...buildMatterContextSnippet(matter),
      ].slice(0, 6);

      const res = await runDocumentDeepAnalysis({
        firm: activeFirm,
        memberships: firmMemberships,
        policy,
        actorUid: user.uid,
        actorName: profile?.displayName ?? user.email ?? 'عضو موسسه',
        actorRoles: roles,
        matter,
        documentTitle: analysisDocTitle,
        documentText: analysisDocText,
        focusMode: analysisFocus,
        enabledSources,
        consentAcknowledged: analysisConsent,
        contextSnippets: snippets,
      });

      setAnalysisResult(res);
      notify({
        title: 'تحلیل عمیق سند با موفقیت انجام شد. نتایج نیازمند بازبینی وکیل است.',
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: error instanceof Error ? error.message : 'تحلیل هوشمند سند با خطا مواجه شد.',
        tone: 'error',
      });
    } finally {
      setAnalyzingDoc(false);
    }
  };

  const handleSendAnalysisToDrafting = () => {
    if (!analysisResult) return;
    const riskNotes = analysisResult.clauseRisks
      .slice(0, 4)
      .map((r) => `- ${r.clauseTitle} (${getRiskLabelFa(r.riskLevel)}): ${r.analysisFa}`)
      .join('\n');
    const factNotes = analysisResult.extractedFactsFa
      .slice(0, 5)
      .map((f) => `- ${f}`)
      .join('\n');

    setCreatingNewDraft(true);
    setSelectedDraftId(null);
    setDraftTitle(`پیش‌نویس مرتبط با ${analysisResult.documentTitle}`.slice(0, 170));
    setDraftMatterId(analysisMatterId);
    setDraftLinkedDocId(analysisDocId);
    setDraftInstructions(
      [
        `بر اساس تحلیل سند «${analysisResult.documentTitle}» پیش‌نویس حقوقی ساختاریافته تنظیم شود.`,
        `خلاصه تحلیل: ${analysisResult.executiveSummaryFa}`,
        factNotes ? `وقایع کلیدی:\n${factNotes}` : '',
        riskNotes ? `بندهای دارای ریسک برای پوشش در لایحه/توافق:\n${riskNotes}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 3800),
    );
    onSwitchToDrafting?.();
  };

  const handleGenerateDraft = async (e: React.FormEvent, regenerateExisting: boolean) => {
    e.preventDefault();
    if (!user || !activeFirm) return;
    if (!draftConsent) {
      notify({
        title: 'پیش از تولید پیش‌نویس، تاییدیه آگاهانه و الزام بازبینی وکیل را علامت بزنید.',
        tone: 'warning',
      });
      return;
    }

    const targetExisting = regenerateExisting ? selectedDraft : null;
    const matter =
      matters.find((m) => m.matterId === (targetExisting?.matterId ?? draftMatterId)) ?? null;

    setGeneratingDraft(true);
    try {
      let ragHits: RankedKnowledgeHit[] = [];
      if (draftUseRag && knowledgeChunks.length > 0) {
        const ragRes = await retrieveGroundedRagHits({
          firmId: activeFirm.firmId,
          chunks: knowledgeChunks,
          queryText: `${targetExisting ? editorTitle : draftTitle}\n${draftInstructions}`,
          allowedSources: enabledSources,
          activeMatterId: matter?.matterId ?? null,
          restrictToMatter: false,
          topK: 3,
        });
        ragHits = ragRes.hits;
      }

      const snippets = [
        ...buildRagContextSnippets(ragHits),
        ...buildMatterContextSnippet(matter),
      ].slice(0, 6);

      const saved = await generateAndSaveAiDraft({
        firm: activeFirm,
        memberships: firmMemberships,
        policy,
        actorUid: user.uid,
        actorName: profile?.displayName ?? user.email ?? 'عضو موسسه',
        actorRoles: roles,
        existingDraft: targetExisting,
        matter,
        linkedDocumentId: draftLinkedDocId || undefined,
        title: targetExisting ? editorTitle : draftTitle,
        documentType: targetExisting?.documentType ?? draftType,
        instructions: draftInstructions,
        enabledSources,
        consentAcknowledged: draftConsent,
        contextSnippets: snippets,
      });

      setCreatingNewDraft(false);
      setSelectedDraftId(saved.draftId);
      setDraftInstructions('');
      notify({
        title: regenerateExisting
          ? 'نسخه جدید پیش‌نویس تولید و برای تایید وکیل ثبت شد.'
          : 'پیش‌نویس اولیه ساختاریافته ایجاد و با نسخه ۱ ذخیره شد.',
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: error instanceof Error ? error.message : 'تولید پیش‌نویس حقوقی ناموفق بود.',
        tone: 'error',
      });
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleSaveManualRevision = async () => {
    if (!user || !activeFirm || !selectedDraft) return;
    setSavingRevision(true);
    try {
      const res = await saveManualDraftRevision({
        firm: activeFirm,
        memberships: firmMemberships,
        policy,
        actorUid: user.uid,
        actorName: profile?.displayName ?? user.email ?? 'عضو موسسه',
        actorRoles: roles,
        existingDraft: selectedDraft,
        title: editorTitle,
        content: editorContent,
        changeSummaryFa: manualChangeSummary,
        citations: versions[0]?.citations ?? [],
        riskCaveats: versions[0]?.riskCaveats ?? [],
      });
      setManualChangeSummary('');
      notify({
        title: `ویرایش دستی شما به عنوان نسخه ${toPersianDigits(res.versionNumber)} ثبت شد (نیازمند تایید وکیل).`,
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: error instanceof Error ? error.message : 'ذخیره نسخه جدید ناموفق بود.',
        tone: 'error',
      });
    } finally {
      setSavingRevision(false);
    }
  };

  const handleConfirmDraftDecision = async () => {
    if (!user || !activeFirm || !reviewDialog) return;
    setSubmittingReview(true);
    try {
      await reviewOrFinalizeAiDraft({
        firm: activeFirm,
        actorUid: user.uid,
        actorName: profile?.displayName ?? user.email ?? 'وکیل مسئول',
        actorRoles: roles,
        draft: reviewDialog.draft,
        decision: reviewDialog.decision,
        reviewNote: reviewNote.trim() || undefined,
      });
      const doneDecision = reviewDialog.decision;
      setReviewDialog(null);
      setReviewNote('');
      notify({
        title:
          doneDecision === 'FINALIZED'
            ? 'پیش‌نویس نهایی و قفل شد (آماده بهره‌برداری دستی توسط وکیل).'
            : 'تصمیم بازبینی وکیل روی پیش‌نویس ثبت شد.',
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: error instanceof Error ? error.message : 'ثبت تصمیم وکیل ناموفق بود.',
        tone: 'error',
      });
    } finally {
      setSubmittingReview(false);
    }
  };

  if (!activeFirm) return null;

  if (mode === 'analysis') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Document Deep Analysis Input Form */}
        <form
          onSubmit={handleRunDocumentAnalysis}
          className="lg:col-span-5 min-w-0 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4 h-fit"
        >
          <div className="flex items-start gap-2.5 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <FileSearch className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                تحلیل عمیق سند، استخراج وقایع و ریسک بندها
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                تحلیل ساختاریافته بر بستر سرور موسسه بدون دسترسی مستقیم کلاینت به کلید API
              </p>
            </div>
          </div>

          <Select
            label="پرونده مرتبط (اختیاری)"
            value={analysisMatterId}
            onChange={(e) => setAnalysisMatterId(e.target.value)}
            options={[
              { value: '', label: 'تحلیل مستقل سند بدون اتصال پرونده' },
              ...matters.map((m) => ({
                value: m.matterId,
                label: `${m.internalRef} — ${m.title}`,
              })),
            ]}
          />

          <Select
            label="بارگذاری خودکار از اسناد OCRشده موسسه (اختیاری)"
            value={analysisDocId}
            onChange={(e) => handleLoadFirmDocForAnalysis(e.target.value)}
            options={[
              { value: '', label: 'انتخاب از خزانه اسناد...' },
              ...documents.map((d) => ({
                value: d.docId,
                label: `${d.title}${d.extractedTextPreview || d.ocrSummary ? ' (دارای متن OCR)' : ''}`,
              })),
            ]}
          />

          <Input
            label="عنوان سند برای تحلیل"
            required
            value={analysisDocTitle}
            onChange={(e) => setAnalysisDocTitle(e.target.value)}
            placeholder="مثال: قرارداد مشارکت مدنی پروژه ونک - نسخه پیوست ۱"
          />

          <Select
            label="حالت تمرکز تحلیل"
            value={analysisFocus}
            onChange={(e) => setAnalysisFocus(e.target.value as AiAnalysisFocusMode)}
            options={AI_ANALYSIS_FOCUS_MODES.map((m) => ({
              value: m,
              label: AI_ANALYSIS_FOCUS_LABELS_FA[m],
            }))}
          />

          <Textarea
            label="متن کامل یا بندهای کلیدی سند (حداقل ۳۰ کاراکتر)"
            required
            rows={7}
            value={analysisDocText}
            onChange={(e) => setAnalysisDocText(e.target.value)}
            placeholder="متن قرارداد، رای دادگاه، اظهارنامه یا متن استخراج‌شده OCR را اینجا وارد کنید..."
          />

          <label className="flex items-start gap-2 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={analysisUseRag}
              onChange={(e) => setAnalysisUseRag(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
            />
            <span>تطبیق همزمان با پایگاه دانش حقوقی موسسه (RAG) برای کشف تعارض و رویه</span>
          </label>

          <label className="flex items-start gap-2 rounded-md border border-[#E6D5B0] bg-[#FAF3E4] dark:border-[#6E5322] dark:bg-[#241B0D] p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={analysisConsent}
              onChange={(e) => setAnalysisConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
            />
            <span className="text-[#7D5A1D] dark:text-[#E5C17A] leading-5">
              تایید می‌کنم تحلیل هوشمند صرفاً کمکی است و تمامی ریسک‌ها و تعارضات استخراج‌شده باید توسط وکیل مسئول راستی‌آزمایی شود.
            </span>
          </label>

          <Button
            type="submit"
            loading={analyzingDoc}
            disabled={!policy.aiEnabled || !analysisConsent}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>اجرای تحلیل عمیق سند</span>
          </Button>
        </form>

        {/* Analysis Output Panel */}
        <div className="lg:col-span-7 min-w-0 flex flex-col gap-4">
          {!analysisResult ? (
            <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
              <EmptyState
                title="آماده تحلیل تخصصی اسناد حقوقی"
                description="یک سند دارای متن استخراج‌شده انتخاب کنید یا متن قرارداد/رای را در فرم مقابل وارد نمایید تا خلاصه اجرایی، خط زمانی وقایع، ریسک بندها و تعارضات استخراج شود."
              />
            </div>
          ) : (
            <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
                <div>
                  <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    گزارش تحلیل: {analysisResult.documentTitle}
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {AI_ANALYSIS_FOCUS_LABELS_FA[analysisResult.focusMode]} · مدل: {analysisResult.modelName}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone="warning" label="نیازمند بازبینی وکیل" />
                  <Button size="sm" variant="secondary" onClick={handleSendAnalysisToDrafting}>
                    <ArrowUpLeft className="h-4 w-4" aria-hidden="true" />
                    <span>ارسال به پیش‌نویس‌سازی</span>
                  </Button>
                </div>
              </div>

              <div className="rounded-md bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42] p-4">
                <span className="text-xs font-semibold text-[#8C6623] dark:text-[#D1AA63]">
                  خلاصه اجرایی و جمع‌بندی حقوقی
                </span>
                <p className="mt-1.5 text-sm leading-7 text-[#0F172A] dark:text-[#F4EFE6] whitespace-pre-wrap">
                  {analysisResult.executiveSummaryFa}
                </p>
              </div>

              {analysisResult.clauseRisks.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    بندهای پرریسک و تعهدات حساس ({toPersianDigits(analysisResult.clauseRisks.length)})
                  </h4>
                  <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42]">
                    {analysisResult.clauseRisks.map((risk, idx) => (
                      <div
                        key={`risk_${idx}`}
                        className="p-3 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                            {risk.clauseTitle}
                          </span>
                          <StatusBadge
                            tone={getRiskTone(risk.riskLevel)}
                            label={getRiskLabelFa(risk.riskLevel)}
                            showIcon={false}
                          />
                        </div>
                        <p className="text-xs text-[#334155] dark:text-[#CBD5E1] leading-6">
                          {risk.analysisFa}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-3.5">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    وقایع و مستندات کلیدی
                  </span>
                  {analysisResult.extractedFactsFa.length === 0 ? (
                    <p className="mt-2 text-xs text-[#64748B] dark:text-[#94A3B8]">موردی استخراج نشد.</p>
                  ) : (
                    <ul className="mt-2 list-disc ps-5 text-xs text-[#334155] dark:text-[#CBD5E1] space-y-1">
                      {analysisResult.extractedFactsFa.map((fact, idx) => (
                        <li key={`fact_${idx}`}>{fact}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-3.5">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    خط زمانی تاریخ‌ها و مهلت‌ها
                  </span>
                  {analysisResult.timelineItems.length === 0 ? (
                    <p className="mt-2 text-xs text-[#64748B] dark:text-[#94A3B8]">تاریخ صریحی استخراج نشد.</p>
                  ) : (
                    <div className="mt-2 divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
                      {analysisResult.timelineItems.map((item, idx) => (
                        <div key={`tl_${idx}`} className="text-xs py-1.5 first:pt-0 last:pb-0">
                          <span className="font-semibold text-[#8C6623] dark:text-[#D1AA63]">
                            {item.dateLabel}:
                          </span>{' '}
                          <span className="text-[#334155] dark:text-[#CBD5E1]">
                            {item.eventSummaryFa}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {analysisResult.inconsistenciesFa.length > 0 && (
                <div className="rounded-md border border-[#E6D5B0] bg-[#FAF3E4] dark:border-[#6E5322] dark:bg-[#241B0D] p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#7D5A1D] dark:text-[#E5C17A]">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>ابهامات، تعارضات متنی و نواقص احراز شده</span>
                  </div>
                  <ul className="mt-1.5 list-disc ps-5 text-xs text-[#7D5A1D] dark:text-[#E5C17A]/90 space-y-1">
                    {analysisResult.inconsistenciesFa.map((inc, idx) => (
                      <li key={`inc_${idx}`}>{inc}</li>
                    ))}
                  </ul>
                </div>
              )}

              {analysisResult.recommendedActionsFa.length > 0 && (
                <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-3.5">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    اقدامات پیشنهادی برای بررسی وکیل
                  </span>
                  <ul className="mt-1.5 list-disc ps-5 text-xs text-[#334155] dark:text-[#CBD5E1] space-y-1">
                    {analysisResult.recommendedActionsFa.map((act, idx) => (
                      <li key={`act_${idx}`}>{act}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Drafting & Version History Mode
  const isFinalized = selectedDraft?.status === 'FINALIZED';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Drafts List Sidebar */}
      <div className="lg:col-span-4 min-w-0 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-4 flex flex-col gap-3 h-fit">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
            پیش‌نویس‌های حقوقی ({toPersianDigits(drafts.length)})
          </h3>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setCreatingNewDraft(true);
              setSelectedDraftId(null);
            }}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>پیش‌نویس جدید</span>
          </Button>
        </div>

        {loadingDrafts ? (
          <LoadingState label="در حال بارگذاری پیش‌نویس‌ها..." />
        ) : drafts.length === 0 ? (
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-4">
            هنوز پیش‌نویسی ثبت نشده است. از فرم مقابل برای تولید نخستین پیش‌نویس ساختاریافته استفاده کنید.
          </p>
        ) : (
          <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] overflow-hidden max-h-[540px] overflow-y-auto">
            {drafts.map((d) => {
              const active = !creatingNewDraft && selectedDraftId === d.draftId;
              return (
                <button
                  key={d.draftId}
                  type="button"
                  onClick={() => {
                    setCreatingNewDraft(false);
                    setSelectedDraftId(d.draftId);
                  }}
                  className={`w-full text-start p-3 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FAF3E4] dark:bg-[#1A2333]'
                      : 'hover:bg-[#F7F4EC] dark:hover:bg-[#162032]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6] line-clamp-1">
                        {d.title}
                      </span>
                      <TestDataBadge id={d.draftId} />
                    </div>
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] shrink-0">
                      نسخه {toPersianDigits(d.currentVersionNumber)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {AI_DRAFT_TYPE_LABELS_FA[d.documentType]}
                    </span>
                    <StatusBadge
                      tone={getDraftStatusTone(d.status)}
                      label={
                        d.status === 'FINALIZED'
                          ? 'نهایی‌شده'
                          : d.status === 'APPROVED'
                            ? 'تایید وکیل'
                            : 'در انتظار تایید'
                      }
                      showIcon={false}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Drafting / Editor / Version History Column */}
      <div className="lg:col-span-8 min-w-0 flex flex-col gap-5">
        {/* Explicit Human-Only / Zero-Auto-Filing Guardrail Banner */}
        <div className="rounded-lg border border-[#BFE0D0] bg-[#ECF7F2] dark:border-[#1E543D] dark:bg-[#0D261D] p-4 flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-[#14533C] dark:text-[#6EE7B7] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs text-[#14533C] dark:text-[#6EE7B7] leading-6">
            <p className="font-semibold">
              منع ارسال خودکار به مراجع قضایی و الزام تایید دو مرحله‌ای وکیل
            </p>
            <p className="mt-0.5 opacity-90">
              تمامی پیش‌نویس‌های تولیدی یا ویرایش‌شده در وضعیت «در انتظار بازبینی و تایید وکیل» ثبت می‌شوند، هر تغییر یک نسخه تغییرناپذیر می‌سازد و هیچ سند یا لایحه‌ای بدون تایید و بهره‌برداری مستقیم وکیل ارسال نمی‌شود.
            </p>
          </div>
        </div>

        {/* Selected Draft Editor & Review Controls */}
        {!creatingNewDraft && selectedDraft && (
          <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <FileSignature className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                  <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {selectedDraft.title}
                  </h3>
                  <TestDataBadge id={selectedDraft.draftId} />
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  {AI_DRAFT_TYPE_LABELS_FA[selectedDraft.documentType]} · نسخه فعلی:{' '}
                  {toPersianDigits(selectedDraft.currentVersionNumber)}
                  {selectedDraft.matterInternalRef ? ` · پرونده ${selectedDraft.matterInternalRef}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  tone={getDraftStatusTone(selectedDraft.status)}
                  label={AI_DRAFT_STATUS_LABELS_FA[selectedDraft.status]}
                />
                {canUseAi && (selectedDraft.status !== 'FINALIZED' || isAdminRole) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-[#991B1B] dark:text-[#FCA5A5]"
                    icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() =>
                      requestDelete({
                        resourceType: 'AI_DRAFT',
                        collectionPath: 'aiDrafts',
                        docId: selectedDraft.draftId,
                        title: selectedDraft.title,
                        subtitle: AI_DRAFT_TYPE_LABELS_FA[selectedDraft.documentType],
                        record: selectedDraft as unknown as Record<string, unknown>,
                      })
                    }
                  >
                    حذف پیش‌نویس
                  </Button>
                )}
              </div>
            </div>

            {selectedDraft.reviewedByName && (
              <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3 text-xs text-[#334155] dark:text-[#CBD5E1]">
                آخرین بازبینی وکیل ({selectedDraft.reviewedByName}):{' '}
                {selectedDraft.reviewNote ? `«${selectedDraft.reviewNote}»` : 'ثبت‌شده'}
                {selectedDraft.finalizedByName
                  ? ` · نهایی‌سازی توسط ${selectedDraft.finalizedByName}`
                  : ''}
              </div>
            )}

            <Input
              label="عنوان پیش‌نویس"
              value={editorTitle}
              disabled={isFinalized}
              onChange={(e) => setEditorTitle(e.target.value)}
            />

            <Textarea
              label="متن پیش‌نویس حقوقی (قابل ویرایش دستی و ذخیره به عنوان نسخه جدید)"
              rows={12}
              value={editorContent}
              disabled={isFinalized}
              onChange={(e) => setEditorContent(e.target.value)}
            />

            {!isFinalized ? (
              <div className="flex flex-col gap-3 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3.5">
                <Input
                  label="شرح تغییر این ویرایش دستی (برای ثبت در تاریخچه نسخه)"
                  value={manualChangeSummary}
                  onChange={(e) => setManualChangeSummary(e.target.value)}
                  placeholder="مثال: اصلاح خواسته بند سوم و افزودن شماره ماده قانونی استنادی"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    ذخیره ویرایش دستی، نسخه بعدی را ایجاد کرده و وضعیت را به «در انتظار تایید وکیل» بازمی‌گرداند.
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={savingRevision}
                    onClick={handleSaveManualRevision}
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>ذخیره به عنوان نسخه جدید</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-md border border-[#BFE0D0] bg-[#ECF7F2] dark:border-[#1E543D] dark:bg-[#0D261D] p-3 text-xs text-[#14533C] dark:text-[#6EE7B7]">
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  این پیش‌نویس نهایی و قفل شده است. برای اعمال تغییرات جدید یک پیش‌نویس مستقل ایجاد کنید.
                </span>
              </div>
            )}

            {/* Lawyer Approval & Two-Step Finalization Actions */}
            {!isFinalized && (
              <div className="pt-3 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-wrap items-center justify-between gap-2">
                {canApproveDraft ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setReviewDialog({ draft: selectedDraft, decision: 'APPROVED' });
                        setReviewNote('');
                      }}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>تایید وکیل</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setReviewDialog({ draft: selectedDraft, decision: 'NEEDS_REVISION' });
                        setReviewNote('');
                      }}
                    >
                      <span>نیازمند اصلاح</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setReviewDialog({ draft: selectedDraft, decision: 'REJECTED' });
                        setReviewNote('');
                      }}
                    >
                      <span>رد پیش‌نویس</span>
                    </Button>
                    {canFinalizeAiDraft(selectedDraft.status) && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          setReviewDialog({ draft: selectedDraft, decision: 'FINALIZED' });
                          setReviewNote('');
                        }}
                      >
                        <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>نهایی‌سازی و قفل پیش‌نویس</span>
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>تایید نهایی و قفل پیش‌نویس تنها در صلاحیت مالک موسسه، وکیل ارشد یا وکیل پایه یک است.</span>
                  </div>
                )}
              </div>
            )}

            {/* Immutable Revision History */}
            <div className="pt-3 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  تاریخچه نسخ تغییرناپذیر ({toPersianDigits(versions.length)})
                </h4>
              </div>

              {loadingVersions ? (
                <LoadingState label="در حال بارگذاری تاریخچه نسخ..." />
              ) : versions.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">نسخه‌ای ثبت نشده است.</p>
              ) : (
                <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
                  {versions.map((ver) => (
                    <div
                      key={ver.versionId}
                      className="p-3 flex flex-col gap-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                            نسخه {toPersianDigits(ver.versionNumber)} — {getVersionOriginLabelFa(ver.changeOrigin)}
                          </span>
                          {ver.versionId === selectedDraft.currentVersionId && (
                            <StatusBadge tone="info" label="نسخه فعال" showIcon={false} />
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>
                            {ver.authorName} ·{' '}
                            {ver.createdAt ? formatJalaliDateTime(ver.createdAt.toDate()) : 'اکنون'}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-[#334155] dark:text-[#CBD5E1]">
                        {ver.changeSummaryFa}
                      </p>
                      {!isFinalized && ver.versionId !== selectedDraft.currentVersionId && (
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditorContent(ver.content);
                              setManualChangeSummary(
                                `بازگردانی متن از نسخه ${toPersianDigits(ver.versionNumber)}`,
                              );
                            }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>بارگذاری این نسخه در ویرایشگر</span>
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* AI Draft Generator / Regenerator Form */}
        {(!isFinalized || creatingNewDraft) && (
          <form
            onSubmit={(e) =>
              handleGenerateDraft(e, Boolean(!creatingNewDraft && selectedDraft))
            }
            className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                {!creatingNewDraft && selectedDraft
                  ? 'بازنویسی یا اصلاح پیش‌نویس فعلی با هوش مصنوعی (ایجاد نسخه جدید)'
                  : 'تولید پیش‌نویس حقوقی ساختاریافته جدید'}
              </h3>
              {!policy.aiEnabled && (
                <StatusBadge tone="danger" label="هوش مصنوعی غیرفعال توسط مدیر" />
              )}
            </div>

            {creatingNewDraft && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Input
                  label="عنوان پیش‌نویس"
                  required
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="مثال: لایحه دفاعیه دعوای مطالبه وجه چک"
                />
                <Select
                  label="نوع سند حقوقی"
                  value={draftType}
                  onChange={(e) => setDraftType(e.target.value as AiDraftDocumentType)}
                  options={AI_DRAFT_DOCUMENT_TYPES.map((t) => ({
                    value: t,
                    label: AI_DRAFT_TYPE_LABELS_FA[t],
                  }))}
                />
                <Select
                  label="اتصال به پرونده (اختیاری)"
                  value={draftMatterId}
                  onChange={(e) => setDraftMatterId(e.target.value)}
                  options={[
                    { value: '', label: 'بدون اتصال پرونده' },
                    ...matters.map((m) => ({
                      value: m.matterId,
                      label: `${m.internalRef} — ${m.title}`,
                    })),
                  ]}
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {AI_SOURCE_CATEGORIES.map((cat) => {
                const allowedByPolicy =
                  cat === 'PRIVATE_FIRM'
                    ? policy.allowPrivateFirmContext
                    : cat === 'OFFICIAL_LEGAL'
                      ? policy.allowOfficialLegalSources
                      : policy.allowInternetSources;
                const checked = enabledSources.includes(cat);
                return (
                  <label
                    key={cat}
                    className={`flex items-center gap-2 rounded-md border p-2.5 text-xs ${
                      !allowedByPolicy
                        ? 'opacity-50 cursor-not-allowed border-[#DFD9CB] dark:border-[#222E42]'
                        : checked
                          ? 'cursor-pointer border-[#8C6623] bg-[#FAF3E4] dark:border-[#D1AA63] dark:bg-[#241B0D]'
                          : 'cursor-pointer border-[#DFD9CB] dark:border-[#222E42]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!allowedByPolicy}
                      onChange={() => toggleSource(cat)}
                      className="h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
                    />
                    <span>{AI_SOURCE_CATEGORY_LABELS_FA[cat]}</span>
                  </label>
                );
              })}
            </div>

            <Textarea
              label={
                !creatingNewDraft && selectedDraft
                  ? 'دستور اصلاح یا تکمیل برای نسخه بعدی (حداقل ۱۰ کاراکتر)'
                  : 'شرح موضوع، مستندات و خواسته‌های پیش‌نویس (حداقل ۱۰ کاراکتر)'
              }
              required
              rows={4}
              value={draftInstructions}
              onChange={(e) => setDraftInstructions(e.target.value)}
              placeholder="مثال: دفاع شکلی به استناد ماده ۸۴ قانون آیین دادرسی مدنی همراه با تشریح ایراد عدم توجه دعوا به خوانده ردیف دوم..."
            />

            <label className="flex items-start gap-2 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={draftUseRag}
                onChange={(e) => setDraftUseRag(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <span>بهره‌گیری مستند از پایگاه دانش و رویه‌های تاییدشده موسسه (RAG)</span>
            </label>

            <label className="flex items-start gap-2 rounded-md border border-[#E6D5B0] bg-[#FAF3E4] dark:border-[#6E5322] dark:bg-[#241B0D] p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={draftConsent}
                onChange={(e) => setDraftConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <span className="text-[#7D5A1D] dark:text-[#E5C17A] leading-5">
                {policy.consentNoticeFa}
              </span>
            </label>

            <div className="flex justify-end">
              <Button
                type="submit"
                loading={generatingDraft}
                disabled={!policy.aiEnabled || !draftConsent}
              >
                {!creatingNewDraft && selectedDraft ? (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {!creatingNewDraft && selectedDraft
                    ? 'تولید نسخه جدید پیش‌نویس'
                    : 'تولید پیش‌نویس ساختاریافته'}
                </span>
              </Button>
            </div>
          </form>
        )}
      </div>

      {/* Review / Finalize Confirmation Dialog */}
      <Dialog
        open={Boolean(reviewDialog)}
        onClose={() => setReviewDialog(null)}
        title={
          reviewDialog?.decision === 'FINALIZED'
            ? 'نهایی‌سازی و قفل نهایی پیش‌نویس حقوقی'
            : 'ثبت نظر و تایید وکیل روی پیش‌نویس'
        }
        description={
          reviewDialog
            ? `تصمیم انتخابی: ${AI_DRAFT_STATUS_LABELS_FA[reviewDialog.decision]}`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setReviewDialog(null)}>
              انصراف
            </Button>
            <Button loading={submittingReview} onClick={handleConfirmDraftDecision}>
              تایید و ثبت تصمیم
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {reviewDialog?.decision === 'FINALIZED' ? (
            <p className="text-xs leading-6 text-[#334155] dark:text-[#CBD5E1]">
              پس از نهایی‌سازی، پیش‌نویس «{reviewDialog.draft.title}» (نسخه{' '}
              {toPersianDigits(reviewDialog.draft.currentVersionNumber)}) قفل می‌شود و دیگر امکان ویرایش روی آن وجود ندارد. مسئولیت بهره‌برداری و ثبت رسمی در مراجع قضایی منحصراً بر عهده وکیل است.
            </p>
          ) : (
            <Textarea
              label={
                reviewDialog?.decision === 'APPROVED'
                  ? 'یادداشت وکیل (اختیاری)'
                  : 'توضیح دلیل اصلاح یا رد (الزامی، حداقل ۵ کاراکتر)'
              }
              required={reviewDialog?.decision !== 'APPROVED'}
              rows={3}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="مثال: استنادات قانونی بررسی شد و ساختار لایحه مورد تایید است."
            />
          )}
        </div>
      </Dialog>

      {DeleteConfirmModal}
    </div>
  );
}
