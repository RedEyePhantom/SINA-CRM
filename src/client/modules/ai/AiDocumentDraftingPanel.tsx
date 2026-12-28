import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  ArrowUpRight,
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
  DEFAULT_CONSENT_NOTICE_FA,
  getAiSourceCategoryLabel,
  getDefaultAiConsentNotice,
  type AiContextSnippet,
  type AiSourceCategory,
} from '../../../shared/ai/aiTypes.ts';
import {
  AI_ANALYSIS_FOCUS_MODES,
  AI_DRAFT_DOCUMENT_TYPES,
  canFinalizeAiDraft,
  getAiAnalysisFocusLabel,
  getAiDraftShortStatusLabel,
  getAiDraftStatusLabel,
  getAiDraftTypeLabel,
  getClauseRiskLevelLabel,
  getVersionOriginLabel,
  type AiAnalysisFocusMode,
  type AiDocumentAnalysisResult,
  type AiDraftDocumentType,
  type AiDraftStatus,
} from '../../../shared/ai/draftingTypes.ts';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { localizeErrorMessage } from '../../../shared/localization/i18n.ts';
import { buildRagContextSnippets, type RankedKnowledgeHit } from '../../../shared/rag/ragTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useI18n } from '../../theme/ThemeProvider.tsx';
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
  const { locale, t, formatDigits, formatDateTime } = useI18n();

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
        label: t('ai.matterSnippetLabel', { ref: matter.internalRef, title: matter.title }),
        content: [
          t('ai.matterSnippetTitle', { title: matter.title }),
          t('ai.matterSnippetClient', { client: matter.primaryClientName }),
          t('ai.matterSnippetStatus', { status: matter.status }),
          t('ai.matterSnippetDesc', { desc: matter.description ?? t('common.notRecorded') }),
        ].join('\n'),
      },
    ];
  };

  const handleRunDocumentAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeFirm) return;
    if (!analysisConsent) {
      notify({
        title: t('ai.analysisConsentToast'),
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
        actorName: profile?.displayName ?? user.email ?? t('ai.defaultMemberName'),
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
        title: t('ai.analysisSuccessToast'),
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: localizeErrorMessage(error, locale, 'ai.analysisFailed'),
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
      .map(
        (r) =>
          `- ${r.clauseTitle} (${getClauseRiskLevelLabel(r.riskLevel, locale)}): ${r.analysisFa}`,
      )
      .join('\n');
    const factNotes = analysisResult.extractedFactsFa
      .slice(0, 5)
      .map((f) => `- ${f}`)
      .join('\n');

    setCreatingNewDraft(true);
    setSelectedDraftId(null);
    setDraftTitle(t('ai.draftFromAnalysisTitle', { title: analysisResult.documentTitle }).slice(0, 170));
    setDraftMatterId(analysisMatterId);
    setDraftLinkedDocId(analysisDocId);
    setDraftInstructions(
      [
        t('ai.draftFromAnalysisIntro', { title: analysisResult.documentTitle }),
        t('ai.draftFromAnalysisSummaryPrefix', { summary: analysisResult.executiveSummaryFa }),
        factNotes ? t('ai.draftFromAnalysisFactsHeader', { facts: factNotes }) : '',
        riskNotes ? t('ai.draftFromAnalysisRisksHeader', { risks: riskNotes }) : '',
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
        title: t('ai.draftConsentToast'),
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
        actorName: profile?.displayName ?? user.email ?? t('ai.defaultMemberName'),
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
        title: regenerateExisting ? t('ai.draftRegeneratedToast') : t('ai.draftGeneratedToast'),
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: localizeErrorMessage(error, locale, 'ai.draftGenerateFailed'),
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
        actorName: profile?.displayName ?? user.email ?? t('ai.defaultMemberName'),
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
        title: t('ai.manualRevisionSavedToast', { version: res.versionNumber }),
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: localizeErrorMessage(error, locale, 'ai.manualRevisionFailed'),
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
        actorName: profile?.displayName ?? user.email ?? t('ai.defaultCounselName'),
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
          doneDecision === 'FINALIZED' ? t('ai.draftFinalizedToast') : t('ai.draftReviewedToast'),
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: localizeErrorMessage(error, locale, 'ai.draftReviewFailed'),
        tone: 'error',
      });
    } finally {
      setSubmittingReview(false);
    }
  };

  if (!activeFirm) return null;

  const displayConsentNotice =
    policy.consentNoticeFa.trim() === DEFAULT_CONSENT_NOTICE_FA
      ? getDefaultAiConsentNotice(locale)
      : policy.consentNoticeFa;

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
                {t('ai.analysisTitle')}
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                {t('ai.analysisDesc')}
              </p>
            </div>
          </div>

          <Select
            label={t('ai.analysisMatterLabel')}
            value={analysisMatterId}
            onChange={(e) => setAnalysisMatterId(e.target.value)}
            options={[
              { value: '', label: t('ai.analysisIndependentOption') },
              ...matters.map((m) => ({
                value: m.matterId,
                label: `${m.internalRef} — ${m.title}`,
              })),
            ]}
          />

          <Select
            label={t('ai.analysisLoadDocLabel')}
            value={analysisDocId}
            onChange={(e) => handleLoadFirmDocForAnalysis(e.target.value)}
            options={[
              { value: '', label: t('ai.analysisLoadDocPlaceholder') },
              ...documents.map((d) => ({
                value: d.docId,
                label: `${d.title}${d.extractedTextPreview || d.ocrSummary ? t('ai.hasOcrTag') : ''}`,
              })),
            ]}
          />

          <Input
            label={t('ai.analysisDocTitleLabel')}
            required
            value={analysisDocTitle}
            onChange={(e) => setAnalysisDocTitle(e.target.value)}
            placeholder={t('ai.analysisDocTitlePlaceholder')}
          />

          <Select
            label={t('ai.analysisFocusLabel')}
            value={analysisFocus}
            onChange={(e) => setAnalysisFocus(e.target.value as AiAnalysisFocusMode)}
            options={AI_ANALYSIS_FOCUS_MODES.map((m) => ({
              value: m,
              label: getAiAnalysisFocusLabel(m, locale),
            }))}
          />

          <Textarea
            label={t('ai.analysisDocTextLabel')}
            required
            rows={7}
            value={analysisDocText}
            onChange={(e) => setAnalysisDocText(e.target.value)}
            placeholder={t('ai.analysisDocTextPlaceholder')}
          />

          <label className="flex items-start gap-2 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={analysisUseRag}
              onChange={(e) => setAnalysisUseRag(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
            />
            <span>{t('ai.analysisUseRagLabel')}</span>
          </label>

          <label className="flex items-start gap-2 rounded-md border border-[#E6D5B0] bg-[#FAF3E4] dark:border-[#6E5322] dark:bg-[#241B0D] p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={analysisConsent}
              onChange={(e) => setAnalysisConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
            />
            <span className="text-[#7D5A1D] dark:text-[#E5C17A] leading-5">
              {t('ai.analysisConsentLabel')}
            </span>
          </label>

          <Button
            type="submit"
            loading={analyzingDoc}
            disabled={!policy.aiEnabled || !analysisConsent}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>{t('ai.analysisSubmitBtn')}</span>
          </Button>
        </form>

        {/* Analysis Output Panel */}
        <div className="lg:col-span-7 min-w-0 flex flex-col gap-4">
          {!analysisResult ? (
            <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
              <EmptyState
                title={t('ai.analysisEmptyTitle')}
                description={t('ai.analysisEmptyDesc')}
              />
            </div>
          ) : (
            <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
                <div>
                  <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {t('ai.analysisReportTitle', { title: analysisResult.documentTitle })}
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                    {getAiAnalysisFocusLabel(analysisResult.focusMode, locale)} ·{' '}
                    {t('ai.sessionModelMeta', { model: analysisResult.modelName })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone="warning" label={t('ai.analysisNeedsReviewBadge')} />
                  <Button size="sm" variant="secondary" onClick={handleSendAnalysisToDrafting}>
                    {locale === 'en' ? (
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <ArrowUpLeft className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{t('ai.sendToDraftingBtn')}</span>
                  </Button>
                </div>
              </div>

              <div className="rounded-md bg-[#F7F4EC] dark:bg-[#0D1420] border border-[#DFD9CB] dark:border-[#222E42] p-4">
                <span className="text-xs font-semibold text-[#8C6623] dark:text-[#D1AA63]">
                  {t('ai.executiveSummaryTitle')}
                </span>
                <p className="mt-1.5 text-sm leading-7 text-[#0F172A] dark:text-[#F4EFE6] whitespace-pre-wrap">
                  {analysisResult.executiveSummaryFa}
                </p>
              </div>

              {analysisResult.clauseRisks.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                    {t('ai.clauseRisksTitle', { count: analysisResult.clauseRisks.length })}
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
                            label={getClauseRiskLevelLabel(risk.riskLevel, locale)}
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
                    {t('ai.keyFactsTitle')}
                  </span>
                  {analysisResult.extractedFactsFa.length === 0 ? (
                    <p className="mt-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                      {t('ai.keyFactsEmpty')}
                    </p>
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
                    {t('ai.timelineTitle')}
                  </span>
                  {analysisResult.timelineItems.length === 0 ? (
                    <p className="mt-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                      {t('ai.timelineEmpty')}
                    </p>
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
                    <span>{t('ai.inconsistenciesTitle')}</span>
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
                    {t('ai.recommendedActionsTitle')}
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
            {t('ai.draftsSidebarTitle', { count: drafts.length })}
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
            <span>{t('ai.newDraftBtn')}</span>
          </Button>
        </div>

        {loadingDrafts ? (
          <LoadingState label={t('ai.loadingDrafts')} />
        ) : drafts.length === 0 ? (
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-4">
            {t('ai.draftsEmpty')}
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
                      {t('ai.versionShort', { version: d.currentVersionNumber })}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {getAiDraftTypeLabel(d.documentType, locale)}
                    </span>
                    <StatusBadge
                      tone={getDraftStatusTone(d.status)}
                      label={getAiDraftShortStatusLabel(d.status, locale)}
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
              {t('ai.noAutoFilingTitle')}
            </p>
            <p className="mt-0.5 opacity-90">
              {t('ai.noAutoFilingDesc')}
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
                  {t('ai.draftHeaderMeta', {
                    docType: getAiDraftTypeLabel(selectedDraft.documentType, locale),
                    version: selectedDraft.currentVersionNumber,
                  })}
                  {selectedDraft.matterInternalRef
                    ? ` · ${t('ai.kbMatterPrefix', { ref: selectedDraft.matterInternalRef })}`
                    : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  tone={getDraftStatusTone(selectedDraft.status)}
                  label={getAiDraftStatusLabel(selectedDraft.status, locale)}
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
                        subtitle: getAiDraftTypeLabel(selectedDraft.documentType, locale),
                        record: selectedDraft as unknown as Record<string, unknown>,
                      })
                    }
                  >
                    {t('ai.deleteDraftBtn')}
                  </Button>
                )}
              </div>
            </div>

            {selectedDraft.reviewedByName && (
              <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3 text-xs text-[#334155] dark:text-[#CBD5E1]">
                {t('ai.lastReviewMeta', {
                  name: selectedDraft.reviewedByName,
                  note: selectedDraft.reviewNote
                    ? `«${selectedDraft.reviewNote}»`
                    : t('ai.reviewNoteRecordedFallback'),
                })}
                {selectedDraft.finalizedByName
                  ? ` · ${t('ai.finalizedByMeta', { name: selectedDraft.finalizedByName })}`
                  : ''}
              </div>
            )}

            <Input
              label={t('ai.draftTitleLabel')}
              value={editorTitle}
              disabled={isFinalized}
              onChange={(e) => setEditorTitle(e.target.value)}
            />

            <Textarea
              label={t('ai.draftBodyLabel')}
              rows={12}
              value={editorContent}
              disabled={isFinalized}
              onChange={(e) => setEditorContent(e.target.value)}
            />

            {!isFinalized ? (
              <div className="flex flex-col gap-3 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3.5">
                <Input
                  label={t('ai.manualChangeSummaryLabel')}
                  value={manualChangeSummary}
                  onChange={(e) => setManualChangeSummary(e.target.value)}
                  placeholder={t('ai.manualChangeSummaryPlaceholder')}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    {t('ai.manualChangeHint')}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={savingRevision}
                    onClick={handleSaveManualRevision}
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('ai.saveNewVersionBtn')}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-md border border-[#BFE0D0] bg-[#ECF7F2] dark:border-[#1E543D] dark:bg-[#0D261D] p-3 text-xs text-[#14533C] dark:text-[#6EE7B7]">
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('ai.finalizedLockNotice')}</span>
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
                      <span>{t('ai.btnApprove')}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setReviewDialog({ draft: selectedDraft, decision: 'NEEDS_REVISION' });
                        setReviewNote('');
                      }}
                    >
                      <span>{t('ai.btnNeedsRevision')}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setReviewDialog({ draft: selectedDraft, decision: 'REJECTED' });
                        setReviewNote('');
                      }}
                    >
                      <span>{t('ai.btnRejectDraft')}</span>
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
                        <span>{t('ai.btnFinalizeDraft')}</span>
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('ai.draftApprovalLockNotice')}</span>
                  </div>
                )}
              </div>
            )}

            {/* Immutable Revision History */}
            <div className="pt-3 border-t border-[#DFD9CB] dark:border-[#222E42] flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                <h4 className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {t('ai.versionHistoryTitle', { count: versions.length })}
                </h4>
              </div>

              {loadingVersions ? (
                <LoadingState label={t('ai.loadingVersions')} />
              ) : versions.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">{t('ai.versionsEmpty')}</p>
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
                            {t('ai.versionRowTitle', {
                              version: ver.versionNumber,
                              origin: getVersionOriginLabel(ver.changeOrigin, locale),
                            })}
                          </span>
                          {ver.versionId === selectedDraft.currentVersionId && (
                            <StatusBadge tone="info" label={t('ai.activeVersionBadge')} showIcon={false} />
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>
                            {ver.authorName} ·{' '}
                            {ver.createdAt ? formatDateTime(ver.createdAt.toDate()) : t('ai.nowTime')}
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
                                t('ai.restoredFromVersionSummary', {
                                  version: formatDigits(ver.versionNumber),
                                }),
                              );
                            }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t('ai.loadVersionBtn')}</span>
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
                  ? t('ai.regenerateFormTitle')
                  : t('ai.generateFormTitle')}
              </h3>
              {!policy.aiEnabled && (
                <StatusBadge tone="danger" label={t('ai.statusDisabledByAdmin')} />
              )}
            </div>

            {creatingNewDraft && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Input
                  label={t('ai.draftTitleLabel')}
                  required
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder={t('ai.draftTitlePlaceholder')}
                />
                <Select
                  label={t('ai.draftTypeLabel')}
                  value={draftType}
                  onChange={(e) => setDraftType(e.target.value as AiDraftDocumentType)}
                  options={AI_DRAFT_DOCUMENT_TYPES.map((dt) => ({
                    value: dt,
                    label: getAiDraftTypeLabel(dt, locale),
                  }))}
                />
                <Select
                  label={t('ai.attachMatterLabel')}
                  value={draftMatterId}
                  onChange={(e) => setDraftMatterId(e.target.value)}
                  options={[
                    { value: '', label: t('ai.draftNoMatterOption') },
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
                    <span>{getAiSourceCategoryLabel(cat, locale)}</span>
                  </label>
                );
              })}
            </div>

            <Textarea
              label={
                !creatingNewDraft && selectedDraft
                  ? t('ai.draftRegenerateInstructionsLabel')
                  : t('ai.draftGenerateInstructionsLabel')
              }
              required
              rows={4}
              value={draftInstructions}
              onChange={(e) => setDraftInstructions(e.target.value)}
              placeholder={t('ai.draftInstructionsPlaceholder')}
            />

            <label className="flex items-start gap-2 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={draftUseRag}
                onChange={(e) => setDraftUseRag(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <span>{t('ai.draftUseRagLabel')}</span>
            </label>

            <label className="flex items-start gap-2 rounded-md border border-[#E6D5B0] bg-[#FAF3E4] dark:border-[#6E5322] dark:bg-[#241B0D] p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={draftConsent}
                onChange={(e) => setDraftConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <span className="text-[#7D5A1D] dark:text-[#E5C17A] leading-5">
                {displayConsentNotice}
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
                    ? t('ai.regenerateDraftBtn')
                    : t('ai.generateDraftBtn')}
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
            ? t('ai.draftFinalizeDialogTitle')
            : t('ai.draftReviewDialogTitle')
        }
        description={
          reviewDialog
            ? t('ai.reviewDialogDesc', {
                decision: getAiDraftStatusLabel(reviewDialog.decision, locale),
              })
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setReviewDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={submittingReview} onClick={handleConfirmDraftDecision}>
              {t('ai.draftConfirmDecisionBtn')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {reviewDialog?.decision === 'FINALIZED' ? (
            <p className="text-xs leading-6 text-[#334155] dark:text-[#CBD5E1]">
              {t('ai.draftFinalizeConfirmBody', {
                title: reviewDialog.draft.title,
                version: reviewDialog.draft.currentVersionNumber,
              })}
            </p>
          ) : (
            <Textarea
              label={
                reviewDialog?.decision === 'APPROVED'
                  ? t('ai.reviewNoteOptionalLabel')
                  : t('ai.reviewNoteRequiredLabel')
              }
              required={reviewDialog?.decision !== 'APPROVED'}
              rows={3}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder={t('ai.reviewNotePlaceholder')}
            />
          )}
        </div>
      </Dialog>

      {DeleteConfirmModal}
    </div>
  );
}
