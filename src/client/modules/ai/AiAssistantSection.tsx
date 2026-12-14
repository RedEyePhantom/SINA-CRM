import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  CheckCircle2,
  Database,
  FileSearch,
  FileSignature,
  FileText,
  History,
  Lock,
  Plus,
  SearchCheck,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AI_RETENTION_POLICIES,
  AI_RETENTION_POLICY_LABELS_FA,
  AI_REVIEW_STATUS_LABELS_FA,
  AI_SOURCE_CATEGORIES,
  AI_SOURCE_CATEGORY_LABELS_FA,
  AI_TASK_MODES,
  AI_TASK_MODE_LABELS_FA,
  type AiContextSnippet,
  type AiRetentionPolicy,
  type AiReviewStatus,
  type AiSourceCategory,
  type AiTaskMode,
} from '../../../shared/ai/aiTypes.ts';
import { hasPermission } from '../../../shared/auth/roles.ts';
import { formatJalaliDateTime, toPersianDigits } from '../../../shared/localization/jalali.ts';
import {
  KNOWLEDGE_SOURCE_TYPES,
  KNOWLEDGE_SOURCE_TYPE_LABELS_FA,
  KNOWLEDGE_VERIFICATION_LABELS_FA,
  KNOWLEDGE_VERIFICATION_STATUSES,
  buildRagContextSnippets,
  chunkKnowledgeText,
  isUnverifiedKnowledgeStatus,
  type KnowledgeSourceType,
  type KnowledgeVerificationStatus,
  type RankedKnowledgeHit,
} from '../../../shared/rag/ragTypes.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button } from '../../design-system/Button.tsx';
import { DataTable, type ColumnDef } from '../../design-system/DataTable.tsx';
import { Dialog } from '../../design-system/Dialog.tsx';
import { Input, Select, Textarea } from '../../design-system/Input.tsx';
import { EmptyState, LoadingState } from '../../design-system/States.tsx';
import { StatusBadge, type StatusTone } from '../../design-system/StatusBadge.tsx';
import { TestDataBadge } from '../../design-system/TestDataBadge.tsx';
import { useToast } from '../../design-system/ToastProvider.tsx';
import { useTrashableDelete } from '../admin/useTrashableDelete.tsx';
import { useFirmDocuments } from '../documents/useFirmDocuments.ts';
import { useFirmMatters } from '../matters/useFirmMatters.ts';
import {
  ingestKnowledgeSource,
  retrieveGroundedRagHits,
  verifyKnowledgeSourceAndChunks,
  type KnowledgeSourceDoc,
} from '../rag/knowledgeService.ts';
import { useFirmKnowledge } from '../rag/useFirmKnowledge.ts';
import {
  getEffectiveAiPolicy,
  reviewAiAssistantMessage,
  runAndSaveAiAssistantTurn,
  saveAiGovernancePolicy,
  type AiAssistantMessageDoc,
  type AiUsageLogDoc,
} from './aiService.ts';
import { useFirmAi } from './useFirmAi.ts';
import { AiDocumentDraftingPanel } from './AiDocumentDraftingPanel.tsx';

type AiWorkspaceTab = 'assistant' | 'analysis' | 'drafting' | 'knowledge' | 'governance' | 'audit';

function getReviewTone(status: AiReviewStatus): StatusTone {
  if (status === 'APPROVED') return 'success';
  if (status === 'NEEDS_REVISION') return 'warning';
  if (status === 'REJECTED') return 'danger';
  return 'warning';
}

export function AiAssistantSection() {
  const { user, profile, activeFirm, activeMembership, firmMemberships } = useAuth();
  const { notify } = useToast();

  const roles = activeMembership?.roles ?? [];
  const isAdminRole = roles.includes('FIRM_OWNER') || roles.includes('FIRM_ADMIN');
  const canUseAi = hasPermission(roles, 'ai.assistant.use');
  const canManageConfig = hasPermission(roles, 'ai.config.manage');
  const canApproveDraft = hasPermission(roles, 'ai.draft.approve');
  const canWriteKnowledge = hasPermission(roles, 'ai.knowledge.write');
  const canVerifyKnowledge = hasPermission(roles, 'ai.knowledge.verify');

  const [activeTab, setActiveTab] = useState<AiWorkspaceTab>('assistant');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [creatingNewSession, setCreatingNewSession] = useState(true);
  const { requestDelete, DeleteConfirmModal } = useTrashableDelete((deleted) => {
    if (deleted.resourceType === 'AI_SESSION' && deleted.docId === selectedSessionId) {
      setCreatingNewSession(true);
      setSelectedSessionId(null);
      setPromptInput('');
      setSelectedDocIds([]);
      setConsentAcknowledged(false);
    }
  });

  const { loading, loadingMessages, policy, sessions, messages, usageLogs } = useFirmAi(
    creatingNewSession ? null : selectedSessionId,
  );
  const { loading: loadingKnowledge, sources: knowledgeSources, chunks: knowledgeChunks } =
    useFirmKnowledge();
  const { matters } = useFirmMatters(null, 'staff');
  const { documents } = useFirmDocuments(null, 'staff');

  const effectivePolicy = useMemo(
    () => (activeFirm ? getEffectiveAiPolicy(policy, activeFirm) : null),
    [policy, activeFirm],
  );

  // Assistant compose + RAG state
  const [taskMode, setTaskMode] = useState<AiTaskMode>('LEGAL_QNA');
  const [selectedMatterId, setSelectedMatterId] = useState<string>('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [enabledSources, setEnabledSources] = useState<AiSourceCategory[]>([
    'PRIVATE_FIRM',
    'OFFICIAL_LEGAL',
  ]);
  const [useRagKnowledge, setUseRagKnowledge] = useState(true);
  const [restrictRagToMatter, setRestrictRagToMatter] = useState(false);
  const [lastRagRetrieval, setLastRagRetrieval] = useState<{
    query: string;
    hits: RankedKnowledgeHit[];
    modelName: string | null;
  } | null>(null);
  const [consentAcknowledged, setConsentAcknowledged] = useState(false);
  const [promptInput, setPromptInput] = useState('');
  const [submittingPrompt, setSubmittingPrompt] = useState(false);

  // Knowledge Base form + filter state
  const [kbTitle, setKbTitle] = useState('');
  const [kbSourceType, setKbSourceType] = useState<KnowledgeSourceType>('STATUTE');
  const [kbSourceCategory, setKbSourceCategory] = useState<AiSourceCategory>('OFFICIAL_LEGAL');
  const [kbVerificationStatus, setKbVerificationStatus] =
    useState<KnowledgeVerificationStatus>('PENDING_VERIFICATION');
  const [kbCitationRef, setKbCitationRef] = useState('');
  const [kbMatterId, setKbMatterId] = useState('');
  const [kbLinkedDocId, setKbLinkedDocId] = useState('');
  const [kbRawText, setKbRawText] = useState('');
  const [ingestingKnowledge, setIngestingKnowledge] = useState(false);
  const [verifyingSourceId, setVerifyingSourceId] = useState<string | null>(null);
  const [kbFilterCategory, setKbFilterCategory] = useState<'ALL' | AiSourceCategory>('ALL');
  const [kbFilterVerification, setKbFilterVerification] = useState<
    'ALL' | KnowledgeVerificationStatus
  >('ALL');

  // Governance form state
  const [govAiEnabled, setGovAiEnabled] = useState(true);
  const [govRequireConsent, setGovRequireConsent] = useState(true);
  const [govAllowPrivate, setGovAllowPrivate] = useState(true);
  const [govAllowOfficial, setGovAllowOfficial] = useState(true);
  const [govAllowInternet, setGovAllowInternet] = useState(false);
  const [govRetention, setGovRetention] = useState<AiRetentionPolicy>('ZERO_DATA_RETENTION');
  const [govConsentNotice, setGovConsentNotice] = useState('');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Review dialog state
  const [reviewTarget, setReviewTarget] = useState<{
    message: AiAssistantMessageDoc;
    decision: 'APPROVED' | 'NEEDS_REVISION' | 'REJECTED';
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [savingReview, setSavingReview] = useState(false);

  useEffect(() => {
    if (!effectivePolicy) return;
    setGovAiEnabled(effectivePolicy.aiEnabled);
    setGovRequireConsent(effectivePolicy.requireMatterConsent);
    setGovAllowPrivate(effectivePolicy.allowPrivateFirmContext);
    setGovAllowOfficial(effectivePolicy.allowOfficialLegalSources);
    setGovAllowInternet(effectivePolicy.allowInternetSources);
    setGovRetention(effectivePolicy.retentionPolicy);
    setGovConsentNotice(effectivePolicy.consentNoticeFa);

    setEnabledSources((prev) => {
      const next = prev.filter((src) => {
        if (src === 'PRIVATE_FIRM') return effectivePolicy.allowPrivateFirmContext;
        if (src === 'OFFICIAL_LEGAL') return effectivePolicy.allowOfficialLegalSources;
        return effectivePolicy.allowInternetSources;
      });
      if (next.length > 0) return next;
      if (effectivePolicy.allowOfficialLegalSources) return ['OFFICIAL_LEGAL'];
      if (effectivePolicy.allowPrivateFirmContext) return ['PRIVATE_FIRM'];
      return ['INTERNET_RESEARCH'];
    });
  }, [effectivePolicy]);

  const activeSession = useMemo(
    () =>
      creatingNewSession
        ? null
        : sessions.find((s) => s.sessionId === selectedSessionId) ?? null,
    [creatingNewSession, sessions, selectedSessionId],
  );

  const selectedMatter = useMemo(
    () => matters.find((m) => m.matterId === (activeSession?.matterId ?? selectedMatterId)) ?? null,
    [matters, activeSession, selectedMatterId],
  );

  const matterDocuments = useMemo(() => {
    if (!selectedMatter) return documents.slice(0, 8);
    return documents.filter((d) => d.matterId === selectedMatter.matterId);
  }, [documents, selectedMatter]);

  const ocrReadyDocuments = useMemo(
    () => documents.filter((d) => Boolean(d.extractedTextPreview || d.ocrSummary)),
    [documents],
  );

  const eligibleRagChunks = useMemo(() => {
    const allowedSet = new Set<AiSourceCategory>(enabledSources);
    const activeMatterId = selectedMatter?.matterId ?? null;
    return knowledgeChunks.filter((chunk) => {
      if (!chunk.isActive) return false;
      if (!allowedSet.has(chunk.sourceCategory)) return false;
      if (chunk.matterId && activeMatterId && chunk.matterId !== activeMatterId) return false;
      if (restrictRagToMatter && activeMatterId && !chunk.matterId && chunk.sourceCategory === 'PRIVATE_FIRM') {
        return false;
      }
      return true;
    });
  }, [knowledgeChunks, enabledSources, selectedMatter, restrictRagToMatter]);

  const kbChunkPreviewCount = useMemo(() => {
    if (kbRawText.trim().length < 20) return 0;
    return chunkKnowledgeText(kbRawText).length;
  }, [kbRawText]);

  const filteredKnowledgeSources = useMemo(() => {
    return knowledgeSources.filter((src) => {
      if (kbFilterCategory !== 'ALL' && src.sourceCategory !== kbFilterCategory) return false;
      if (kbFilterVerification !== 'ALL' && src.verificationStatus !== kbFilterVerification) return false;
      return true;
    });
  }, [knowledgeSources, kbFilterCategory, kbFilterVerification]);

  const toggleSourceCategory = (cat: AiSourceCategory) => {
    if (!effectivePolicy) return;
    if (cat === 'PRIVATE_FIRM' && !effectivePolicy.allowPrivateFirmContext) return;
    if (cat === 'OFFICIAL_LEGAL' && !effectivePolicy.allowOfficialLegalSources) return;
    if (cat === 'INTERNET_RESEARCH' && !effectivePolicy.allowInternetSources) return;

    setEnabledSources((prev) => {
      if (prev.includes(cat)) {
        return prev.length > 1 ? prev.filter((item) => item !== cat) : prev;
      }
      return [...prev, cat];
    });
  };

  const toggleContextDocument = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId)
        ? prev.filter((id) => id !== docId)
        : prev.length < 4
          ? [...prev, docId]
          : prev,
    );
  };

  const handleSelectSession = (sessionId: string) => {
    const target = sessions.find((s) => s.sessionId === sessionId);
    setSelectedSessionId(sessionId);
    setCreatingNewSession(false);
    if (target) {
      setTaskMode(target.taskMode);
      setSelectedMatterId(target.matterId ?? '');
      setEnabledSources(target.enabledSources);
      setConsentAcknowledged(true);
    }
  };

  const handleStartNewSession = () => {
    setCreatingNewSession(true);
    setSelectedSessionId(null);
    setPromptInput('');
    setSelectedDocIds([]);
    setConsentAcknowledged(false);
  };

  const handleSubmitPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeFirm || !effectivePolicy) return;

    if (!consentAcknowledged) {
      notify({
        title: 'پیش از ارسال درخواست، تاییدیه بازبینی وکیل را علامت بزنید.',
        tone: 'warning',
      });
      return;
    }

    const snippets: AiContextSnippet[] = [];
    if (enabledSources.includes('PRIVATE_FIRM')) {
      if (selectedMatter) {
        snippets.push({
          sourceType: 'MATTER_INFO',
          label: `پرونده ${selectedMatter.internalRef} - ${selectedMatter.title}`,
          content: [
            `عنوان پرونده: ${selectedMatter.title}`,
            `موضوع و شرح: ${selectedMatter.description ?? 'ثبت نشده'}`,
            `وضعیت فعلی: ${selectedMatter.status}`,
            `موکل اصلی: ${selectedMatter.primaryClientName}`,
          ].join('\n'),
        });
      }

      for (const docId of selectedDocIds) {
        const docItem = documents.find((d) => d.docId === docId);
        if (!docItem) continue;
        const body = docItem.extractedTextPreview || docItem.ocrSummary || docItem.description || docItem.title;
        snippets.push({
          sourceType: 'DOCUMENT_OCR',
          label: `سند: ${docItem.title}`,
          content: body.slice(0, 6000),
        });
      }
    }

    setSubmittingPrompt(true);
    try {
      let ragHits: RankedKnowledgeHit[] = [];
      let ragModelName: string | null = null;

      if (useRagKnowledge && eligibleRagChunks.length > 0) {
        const ragResult = await retrieveGroundedRagHits({
          firmId: activeFirm.firmId,
          chunks: knowledgeChunks,
          queryText: promptInput,
          allowedSources: enabledSources,
          activeMatterId: selectedMatter?.matterId ?? null,
          restrictToMatter: restrictRagToMatter,
          topK: 3,
        });
        ragHits = ragResult.hits;
        ragModelName = ragResult.embeddingModel;
        setLastRagRetrieval({
          query: promptInput.trim(),
          hits: ragHits,
          modelName: ragModelName,
        });
      } else {
        setLastRagRetrieval(null);
      }

      const ragSnippets = buildRagContextSnippets(ragHits);
      const combinedSnippets = [...ragSnippets, ...snippets].slice(0, 6);

      const result = await runAndSaveAiAssistantTurn({
        firm: activeFirm,
        memberships: firmMemberships,
        policy: effectivePolicy,
        actorUid: user.uid,
        actorName: profile?.displayName ?? user.email ?? 'عضو موسسه',
        actorRoles: roles,
        existingSession: activeSession,
        matter: selectedMatter,
        taskMode: activeSession?.taskMode ?? taskMode,
        prompt: promptInput,
        enabledSources,
        consentAcknowledged,
        contextSnippets: combinedSnippets,
      });

      setPromptInput('');
      setCreatingNewSession(false);
      setSelectedSessionId(result.sessionId);
      notify({
        title:
          ragHits.length > 0
            ? `پاسخ با تکیه بر ${toPersianDigits(ragHits.length)} قطعه پایگاه دانش ثبت شد و در انتظار تایید وکیل است.`
            : 'پاسخ دستیار هوشمند ثبت شد و در انتظار تایید وکیل است.',
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: error instanceof Error ? error.message : 'خطا در اجرای دستیار هوشمند.',
        tone: 'error',
      });
    } finally {
      setSubmittingPrompt(false);
    }
  };

  const handleLoadOcrDocumentToKb = (docId: string) => {
    setKbLinkedDocId(docId);
    const docItem = documents.find((d) => d.docId === docId);
    if (!docItem) return;
    if (!kbTitle.trim()) {
      setKbTitle(docItem.title);
    }
    const textBody = (docItem.extractedTextPreview || docItem.ocrSummary || '').trim();
    if (textBody) {
      setKbRawText(textBody);
    }
    if (docItem.matterId) {
      setKbMatterId(docItem.matterId);
      setKbSourceCategory('PRIVATE_FIRM');
      setKbSourceType('MATTER_MEMO');
    }
  };

  const handleIngestKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeFirm) return;
    setIngestingKnowledge(true);
    try {
      const targetMatter = matters.find((m) => m.matterId === kbMatterId) ?? null;
      const result = await ingestKnowledgeSource({
        firm: activeFirm,
        memberships: firmMemberships,
        actorUid: user.uid,
        actorName: profile?.displayName ?? user.email ?? 'عضو موسسه',
        actorRoles: roles,
        matter: targetMatter,
        linkedDocumentId: kbLinkedDocId || undefined,
        input: {
          title: kbTitle,
          sourceType: kbSourceType,
          sourceCategory: kbSourceCategory,
          verificationStatus: kbVerificationStatus,
          citationRef: kbCitationRef.trim() || undefined,
          matterId: targetMatter?.matterId,
          rawText: kbRawText,
        },
      });
      setKbTitle('');
      setKbCitationRef('');
      setKbLinkedDocId('');
      setKbRawText('');
      notify({
        title: `منبع حقوقی با ${toPersianDigits(result.chunkCount)} قطعه و مدل ${result.modelName} در پایگاه دانش ثبت شد.`,
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: error instanceof Error ? error.message : 'ثبت منبع در پایگاه دانش ناموفق بود.',
        tone: 'error',
      });
    } finally {
      setIngestingKnowledge(false);
    }
  };

  const handleVerifyKnowledge = async (
    source: KnowledgeSourceDoc,
    nextStatus: KnowledgeVerificationStatus,
    nextActive: boolean,
  ) => {
    if (!user || !activeFirm) return;
    setVerifyingSourceId(source.sourceId);
    try {
      const matchingChunks = knowledgeChunks.filter((c) => c.sourceId === source.sourceId);
      await verifyKnowledgeSourceAndChunks({
        firm: activeFirm,
        memberships: firmMemberships,
        actorUid: user.uid,
        actorName: profile?.displayName ?? user.email ?? 'وکیل مسئول',
        actorRoles: roles,
        source,
        sourceChunks: matchingChunks,
        verificationStatus: nextStatus,
        isActive: nextActive,
      });
      notify({
        title: `وضعیت منبع «${source.title}» به‌روزرسانی شد.`,
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: error instanceof Error ? error.message : 'به‌روزرسانی وضعیت منبع ناموفق بود.',
        tone: 'error',
      });
    } finally {
      setVerifyingSourceId(null);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeFirm) return;
    setSavingPolicy(true);
    try {
      await saveAiGovernancePolicy({
        firm: activeFirm,
        memberships: firmMemberships,
        actorUid: user.uid,
        actorRoles: roles,
        existingPolicy: policy,
        input: {
          aiEnabled: govAiEnabled,
          requireMatterConsent: govRequireConsent,
          requireLawyerApproval: true,
          allowPrivateFirmContext: govAllowPrivate,
          allowOfficialLegalSources: govAllowOfficial,
          allowInternetSources: govAllowInternet,
          retentionPolicy: govRetention,
          consentNoticeFa: govConsentNotice,
        },
      });
      notify({
        title: 'تنظیمات حاکمیت و رضایت هوش مصنوعی ذخیره شد.',
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: error instanceof Error ? error.message : 'ذخیره سیاست حاکمیتی ناموفق بود.',
        tone: 'error',
      });
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleConfirmReview = async () => {
    if (!user || !activeFirm || !reviewTarget) return;
    setSavingReview(true);
    try {
      await reviewAiAssistantMessage({
        firm: activeFirm,
        actorUid: user.uid,
        actorName: profile?.displayName ?? user.email ?? 'وکیل مسئول',
        actorRoles: roles,
        message: reviewTarget.message,
        reviewStatus: reviewTarget.decision,
        reviewNote: reviewNote.trim() || undefined,
      });
      setReviewTarget(null);
      setReviewNote('');
      notify({
        title: 'وضعیت بازبینی و تایید وکیل ثبت شد.',
        tone: 'success',
      });
    } catch (error) {
      notify({
        title: error instanceof Error ? error.message : 'ثبت بررسی وکیل ناموفق بود.',
        tone: 'error',
      });
    } finally {
      setSavingReview(false);
    }
  };

  const auditColumns: ColumnDef<AiUsageLogDoc>[] = [
    {
      key: 'actorName',
      header: 'کاربر درخواست‌کننده',
      render: (row) => (
        <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">{row.actorName}</span>
      ),
    },
    {
      key: 'taskMode',
      header: 'حالت دستیار',
      render: (row) => (
        <span className="text-xs text-[#334155] dark:text-[#CBD5E1]">
          {AI_TASK_MODE_LABELS_FA[row.taskMode]}
        </span>
      ),
    },
    {
      key: 'sources',
      header: 'منابع مجاز',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.enabledSources.map((src) => (
            <StatusBadge
              key={src}
              tone={src === 'INTERNET_RESEARCH' ? 'warning' : 'info'}
              label={src === 'PRIVATE_FIRM' ? 'داخلی' : src === 'OFFICIAL_LEGAL' ? 'قوانین' : 'اینترنت'}
              showIcon={false}
            />
          ))}
        </div>
      ),
    },
    {
      key: 'modelName',
      header: 'مدل و پرونده',
      render: (row) => (
        <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
          <span className="font-mono text-[#0F172A] dark:text-[#F4EFE6]">{row.modelName}</span>
          {row.matterInternalRef ? ` · ${row.matterInternalRef}` : ''}
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: 'زمان اجرا',
      render: (row) => (
        <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
          {row.createdAt ? formatJalaliDateTime(row.createdAt.toDate()) : 'در حال ثبت...'}
        </span>
      ),
    },
  ];

  if (!activeFirm || !canUseAi) {
    return (
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8">
        <EmptyState
          title="دسترسی محدود به اعضای حقوقی مجاز"
          description="استفاده از دستیار هوشمند حقوقی و مشاهده نشست‌های تحلیلی تنها برای مالک، مدیر موسسه، وکلا و دستیاران حقوقی مجاز فعال است."
        />
      </div>
    );
  }

  if (loading || !effectivePolicy) {
    return <LoadingState label="در حال بارگذاری دستیار هوشمند و سیاست‌های حاکمیتی..." />;
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Underline Tabs */}
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 pb-0">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#E6D5B0] bg-[#FAF3E4] text-[#8C6623] dark:border-[#6E5322] dark:bg-[#241B0D] dark:text-[#D1AA63]">
              <Bot className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                دستیار هوشمند حقوقی موسسه
              </h2>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                پاسخ‌گویی مستند بر بستر سرور موسسه، جداسازی منابع مجاز، استناد تفکیک‌شده و الزام تایید انسانی وکیل
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              tone={effectivePolicy.aiEnabled ? 'success' : 'danger'}
              label={effectivePolicy.aiEnabled ? 'هوش مصنوعی فعال' : 'غیرفعال توسط مدیر'}
            />
            <StatusBadge tone="info" label="تایید اجباری وکیل فعال" showIcon={false} />
          </div>
        </div>

        <div
          role="tablist"
          aria-label="بخش‌های دستیار هوشمند"
          className="mt-5 flex items-center gap-6 overflow-x-auto border-t border-[#DFD9CB] dark:border-[#222E42] pt-4"
        >
          {(
            [
              ['assistant', 'دستیار و پرسش حقوقی', <Sparkles key="i" className="h-4 w-4" aria-hidden="true" />],
              ['analysis', 'تحلیل عمیق سند', <FileSearch key="i" className="h-4 w-4" aria-hidden="true" />],
              ['drafting', 'پیش‌نویس‌سازی و نسخه', <FileSignature key="i" className="h-4 w-4" aria-hidden="true" />],
              ['knowledge', `پایگاه دانش و RAG (${toPersianDigits(knowledgeSources.length)})`, <BookOpen key="i" className="h-4 w-4" aria-hidden="true" />],
              ['governance', 'حاکمیت، منابع و رضایت', <ShieldCheck key="i" className="h-4 w-4" aria-hidden="true" />],
              ['audit', `تاریخچه مصرف (${toPersianDigits(usageLogs.length)})`, <History key="i" className="h-4 w-4" aria-hidden="true" />],
            ] as Array<[AiWorkspaceTab, string, React.ReactNode]>
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 pb-3 border-b-2 -mb-px text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === id
                  ? 'border-[#8C6623] text-[#0F172A] dark:border-[#D1AA63] dark:text-[#F4EFE6]'
                  : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F4EFE6]'
              }`}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {(activeTab === 'analysis' || activeTab === 'drafting') && (
        <AiDocumentDraftingPanel
          mode={activeTab}
          policy={effectivePolicy}
          matters={matters}
          documents={documents}
          knowledgeChunks={knowledgeChunks}
          onSwitchToDrafting={() => setActiveTab('drafting')}
        />
      )}

      {activeTab === 'assistant' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Sessions Sidebar */}
          <div className="lg:col-span-4 min-w-0 flex flex-col gap-3 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-4 h-fit">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                نشست‌های تحلیلی ({toPersianDigits(sessions.length)})
              </h3>
              <Button size="sm" variant="secondary" onClick={handleStartNewSession}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>نشست جدید</span>
              </Button>
            </div>

            {sessions.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] py-4">
                هنوز نشستی ثبت نشده است. نخستین پرسش یا درخواست تحلیل خود را در پنل مقابل ثبت کنید.
              </p>
            ) : (
              <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] overflow-hidden max-h-[540px] overflow-y-auto">
                {sessions.map((s) => {
                  const isSelected = !creatingNewSession && selectedSessionId === s.sessionId;
                  return (
                    <button
                      key={s.sessionId}
                      type="button"
                      onClick={() => handleSelectSession(s.sessionId)}
                      className={`w-full text-start p-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#FAF3E4] dark:bg-[#1A2333]'
                          : 'hover:bg-[#F7F4EC] dark:hover:bg-[#162032]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6] line-clamp-1">
                            {s.title}
                          </span>
                          <TestDataBadge id={s.sessionId} />
                        </div>
                        <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] shrink-0">
                          {toPersianDigits(s.messageCount)} نوبت
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {AI_TASK_MODE_LABELS_FA[s.taskMode]}
                        {s.matterInternalRef ? ` · ${s.matterInternalRef}` : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Main Conversation + Composer */}
          <div className="lg:col-span-8 min-w-0 flex flex-col gap-5">
            {/* Existing Turns in Active Session */}
            {!creatingNewSession && activeSession && (
              <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                        {activeSession.title}
                      </h3>
                      <TestDataBadge id={activeSession.sessionId} />
                    </div>
                    <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      ایجادکننده: {activeSession.createdByName}
                      {activeSession.lastModelName ? ` · مدل: ${activeSession.lastModelName}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone="info" label={AI_TASK_MODE_LABELS_FA[activeSession.taskMode]} showIcon={false} />
                    {canUseAi && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-[#991B1B] dark:text-[#FCA5A5]"
                        icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() =>
                          requestDelete({
                            resourceType: 'AI_SESSION',
                            collectionPath: 'aiSessions',
                            docId: activeSession.sessionId,
                            title: activeSession.title,
                            subtitle: AI_TASK_MODE_LABELS_FA[activeSession.taskMode],
                            record: activeSession as unknown as Record<string, unknown>,
                          })
                        }
                      >
                        حذف نشست
                      </Button>
                    )}
                  </div>
                </div>

                {loadingMessages ? (
                  <LoadingState label="در حال بارگذاری پیام‌ها و استنادات نشست..." />
                ) : messages.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">هنوز پاسخی در این نشست ثبت نشده است.</p>
                ) : (
                  <div className="flex flex-col gap-4">
                    {messages.map((msg) => (
                      <div
                        key={msg.messageId}
                        className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-4 flex flex-col gap-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                            درخواست ({msg.authorName})
                          </span>
                          <StatusBadge
                            tone={getReviewTone(msg.reviewStatus)}
                            label={AI_REVIEW_STATUS_LABELS_FA[msg.reviewStatus]}
                          />
                        </div>

                        <p className="text-sm text-[#334155] dark:text-[#CBD5E1] whitespace-pre-wrap rounded-md bg-[#FDFCF9] dark:bg-[#101723] border border-[#DFD9CB] dark:border-[#222E42] p-3">
                          {msg.promptText}
                        </p>

                        <div className="rounded-md bg-[#FDFCF9] dark:bg-[#101723] border border-[#DFD9CB] dark:border-[#222E42] p-4">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-xs font-semibold text-[#8C6623] dark:text-[#D1AA63]">
                              پاسخ تحلیلی دستیار هوشمند
                            </span>
                            {msg.modelName && (
                              <span className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">
                                {msg.modelName}
                              </span>
                            )}
                          </div>
                          <p className="text-sm leading-7 text-[#0F172A] dark:text-[#F4EFE6] whitespace-pre-wrap">
                            {msg.answerText}
                          </p>
                        </div>

                        {msg.citations.length > 0 && (
                          <div className="flex flex-col gap-2">
                            <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                              استنادات و مراجع تفکیک‌شده
                            </span>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {msg.citations.map((cit, idx) => (
                                <div
                                  key={`${msg.messageId}_cit_${idx}`}
                                  className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-3 flex flex-col gap-1"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                                      {cit.title}
                                    </span>
                                    <StatusBadge
                                      tone={cit.verifiedStatus === 'GROUNDED_FIRM' ? 'success' : 'warning'}
                                      label={
                                        cit.verifiedStatus === 'GROUNDED_FIRM'
                                          ? 'مستند به پرونده'
                                          : 'نیازمند تطبیق رسمی'
                                      }
                                      showIcon={false}
                                    />
                                  </div>
                                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                    {cit.referenceNote}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {msg.riskCaveats.length > 0 && (
                          <div className="rounded-md border border-[#E6D5B0] bg-[#FAF3E4] dark:border-[#6E5322] dark:bg-[#241B0D] p-3">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#7D5A1D] dark:text-[#E5C17A]">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>هشدارهای حقوقی و محدودیت‌های اتکا</span>
                            </div>
                            <ul className="mt-1.5 list-disc ps-5 text-xs text-[#7D5A1D] dark:text-[#E5C17A]/90 space-y-1">
                              {msg.riskCaveats.map((caveat, idx) => (
                                <li key={`${msg.messageId}_cav_${idx}`}>{caveat}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {msg.recommendedNextSteps.length > 0 && (
                          <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-3">
                            <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                              گام‌های پیشنهادی برای بررسی وکیل
                            </span>
                            <ul className="mt-1.5 list-disc ps-5 text-xs text-[#334155] dark:text-[#CBD5E1] space-y-1">
                              {msg.recommendedNextSteps.map((step, idx) => (
                                <li key={`${msg.messageId}_stp_${idx}`}>{step}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {msg.reviewedByName && (
                          <div className="text-xs text-[#64748B] dark:text-[#94A3B8] border-t border-[#DFD9CB] dark:border-[#222E42] pt-2">
                            نتیجه بازبینی وکیل ({msg.reviewedByName}): {AI_REVIEW_STATUS_LABELS_FA[msg.reviewStatus]}
                            {msg.reviewNote ? ` — «${msg.reviewNote}»` : ''}
                          </div>
                        )}

                        {canApproveDraft ? (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#DFD9CB] dark:border-[#222E42]">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setReviewTarget({ message: msg, decision: 'APPROVED' });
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
                                setReviewTarget({ message: msg, decision: 'NEEDS_REVISION' });
                                setReviewNote('');
                              }}
                            >
                              <span>نیازمند اصلاح</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => {
                                setReviewTarget({ message: msg, decision: 'REJECTED' });
                                setReviewNote('');
                              }}
                            >
                              <span>رد خروجی</span>
                            </Button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8] pt-1">
                            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>تایید نهایی یا رد خروجی تنها در صلاحیت مالک موسسه، وکیل ارشد یا وکیل پایه یک است.</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Prompt Composer */}
            <form
              onSubmit={handleSubmitPrompt}
              className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  {creatingNewSession ? 'شروع پرسش یا تحلیل جدید' : 'ادامه گفتگو در همین نشست'}
                </h3>
                {!effectivePolicy.aiEnabled && (
                  <StatusBadge tone="danger" label="هوش مصنوعی توسط مدیر غیرفعال شده است" />
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Select
                  label="حالت دستیار حقوقی"
                  value={activeSession?.taskMode ?? taskMode}
                  disabled={!creatingNewSession}
                  onChange={(e) => setTaskMode(e.target.value as AiTaskMode)}
                  options={AI_TASK_MODES.map((m) => ({
                    value: m,
                    label: AI_TASK_MODE_LABELS_FA[m],
                  }))}
                />

                <Select
                  label="اتصال به پرونده (اختیاری)"
                  value={activeSession?.matterId ?? selectedMatterId}
                  disabled={!creatingNewSession}
                  onChange={(e) => {
                    setSelectedMatterId(e.target.value);
                    setSelectedDocIds([]);
                  }}
                  options={[
                    { value: '', label: 'بدون اتصال به پرونده مشخص' },
                    ...matters.map((m) => ({
                      value: m.matterId,
                      label: `${m.internalRef} — ${m.title}`,
                    })),
                  ]}
                />
              </div>

              {/* Explicit Source Category Toggles */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                  دسته‌بندی منابع مجاز برای این درخواست
                </span>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  {AI_SOURCE_CATEGORIES.map((cat) => {
                    const allowedByPolicy =
                      cat === 'PRIVATE_FIRM'
                        ? effectivePolicy.allowPrivateFirmContext
                        : cat === 'OFFICIAL_LEGAL'
                          ? effectivePolicy.allowOfficialLegalSources
                          : effectivePolicy.allowInternetSources;
                    const checked = enabledSources.includes(cat);

                    return (
                      <label
                        key={cat}
                        className={`flex items-start gap-2 rounded-md border p-3 text-xs transition-colors ${
                          !allowedByPolicy
                            ? 'opacity-50 cursor-not-allowed border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]'
                            : checked
                              ? 'cursor-pointer border-[#8C6623] bg-[#FAF3E4] dark:border-[#D1AA63] dark:bg-[#241B0D]'
                              : 'cursor-pointer border-[#DFD9CB] dark:border-[#222E42] hover:bg-[#F7F4EC] dark:hover:bg-[#162032]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!allowedByPolicy}
                          onChange={() => toggleSourceCategory(cat)}
                          className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
                        />
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                            {AI_SOURCE_CATEGORY_LABELS_FA[cat]}
                          </span>
                          {!allowedByPolicy && (
                            <span className="text-[11px] text-[#991B1B] dark:text-[#FCA5A5]">
                              غیرفعال در سیاست موسسه
                            </span>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Optional Document Context Selection when PRIVATE_FIRM is enabled */}
              {enabledSources.includes('PRIVATE_FIRM') && matterDocuments.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                    پیوست خلاصه یا متن استخراج‌شده اسناد (حداکثر ۴ سند — ایزوله‌شده برابر نفوذ دستور)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {matterDocuments.map((d) => {
                      const active = selectedDocIds.includes(d.docId);
                      return (
                        <button
                          key={d.docId}
                          type="button"
                          onClick={() => toggleContextDocument(d.docId)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                            active
                              ? 'border-[#8C6623] bg-[#FAF3E4] text-[#7D5A1D] dark:border-[#D1AA63] dark:bg-[#241B0D] dark:text-[#E5C17A]'
                              : 'border-[#DFD9CB] dark:border-[#222E42] text-[#334155] dark:text-[#CBD5E1]'
                          }`}
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{d.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* RAG Semantic Retrieval Controls */}
              <div className="rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3.5 flex flex-col gap-2">
                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={useRagKnowledge}
                      onChange={(e) => setUseRagKnowledge(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
                    />
                    <div>
                      <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                        بازیابی معنایی مستند از پایگاه دانش حقوقی (RAG)
                      </span>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {eligibleRagChunks.length > 0
                          ? `${toPersianDigits(eligibleRagChunks.length)} قطعه فعال متناسب با منابع مجاز انتخابی آماده جستجوی معنایی است.`
                          : 'هنوز قطعه فعالی متناسب با منابع انتخابی در پایگاه دانش ثبت نشده است؛ از تب «پایگاه دانش و RAG» منبع اضافه کنید.'}
                      </p>
                    </div>
                  </div>
                  <StatusBadge
                    tone={eligibleRagChunks.length > 0 && useRagKnowledge ? 'info' : 'neutral'}
                    label={
                      eligibleRagChunks.length > 0
                        ? `${toPersianDigits(eligibleRagChunks.length)} قطعه آماده`
                        : 'بدون قطعه فعال'
                    }
                    showIcon={false}
                  />
                </label>

                {selectedMatter && useRagKnowledge && (
                  <label className="flex items-center gap-2 pt-1.5 border-t border-[#DFD9CB] dark:border-[#222E42] text-[11px] text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={restrictRagToMatter}
                      onChange={(e) => setRestrictRagToMatter(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#8C6623] dark:accent-[#D1AA63]"
                    />
                    <span>
                      محدودسازی بازیابی منابع داخلی موسسه صرفاً به پرونده «{selectedMatter.internalRef}»
                    </span>
                  </label>
                )}
              </div>

              <Textarea
                label="پرسش یا دستور تحلیلی برای دستیار حقوقی"
                required
                rows={4}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="مثال: نکات کلیدی، ایرادات احتمالی شکلی و مستندات مورد نیاز برای تنظیم لایحه دفاعیه این پرونده را بررسی و ساختار پیش‌نویس را پیشنهاد بده."
                hint="متن اسناد پرونده و قطعات بازیابی‌شده پایگاه دانش در بلوک جداگانه و محافظت‌شده برای مدل ارسال می‌شود تا از تزریق دستور جلوگیری گردد."
              />

              {/* Consent Notice */}
              <label className="flex items-start gap-2.5 rounded-md border border-[#E6D5B0] bg-[#FAF3E4] dark:border-[#6E5322] dark:bg-[#241B0D] p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAcknowledged}
                  onChange={(e) => setConsentAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
                />
                <span className="text-xs leading-6 text-[#7D5A1D] dark:text-[#E5C17A]">
                  {effectivePolicy.consentNoticeFa}
                </span>
              </label>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="submit"
                  disabled={!effectivePolicy.aiEnabled || submittingPrompt}
                  loading={submittingPrompt}
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>ارسال به دستیار حقوقی</span>
                </Button>
              </div>
            </form>

            {lastRagRetrieval && lastRagRetrieval.hits.length > 0 && (
              <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#DFD9CB] dark:border-[#222E42]">
                  <div className="flex items-center gap-2">
                    <SearchCheck className="h-4 w-4 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                    <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                      شواهد بازیابی‌شده از پایگاه دانش در آخرین پرسش (RAG Provenance)
                    </h4>
                  </div>
                  {lastRagRetrieval.modelName && (
                    <span className="text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">
                      {lastRagRetrieval.modelName}
                    </span>
                  )}
                </div>

                <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
                  {lastRagRetrieval.hits.map((hit) => (
                    <div
                      key={hit.chunk.chunkId}
                      className="p-3.5 flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                            {hit.chunk.sourceTitle}
                          </span>
                          {hit.chunk.citationRef && (
                            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                              ({hit.chunk.citationRef})
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            tone="info"
                            label={`انطباق ${toPersianDigits(Math.round(hit.combinedScore * 100))}٪`}
                            showIcon={false}
                          />
                          <StatusBadge
                            tone={hit.isUnverified ? 'warning' : 'success'}
                            label={
                              hit.isUnverified
                                ? 'منبع تاییدنشده — نیازمند راستی‌آزمایی وکیل'
                                : KNOWLEDGE_VERIFICATION_LABELS_FA[hit.chunk.verificationStatus]
                            }
                          />
                        </div>
                      </div>
                      <p className="text-xs leading-6 text-[#334155] dark:text-[#CBD5E1] line-clamp-3 whitespace-pre-wrap">
                        {hit.chunk.textContent}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'knowledge' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Knowledge Ingestion Form */}
          <div className="lg:col-span-5 min-w-0 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4 h-fit">
            <div className="flex items-start gap-2.5 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <Database className="h-5 w-5 text-[#8C6623] dark:text-[#D1AA63] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  افزودن و نمایه‌سازی منبع حقوقی
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  متون قانونی، آرای وحدت رویه یا رویه‌های موسسه قطعه‌بندی شده و با بردارهای معنایی نمایه‌سازی می‌شوند.
                </p>
              </div>
            </div>

            {!canWriteKnowledge ? (
              <EmptyState
                title="دسترسی افزودن منبع محدود است"
                description="نقش فعلی شما امکان ثبت منبع جدید در پایگاه دانش حقوقی را ندارد."
              />
            ) : (
              <form onSubmit={handleIngestKnowledge} className="flex flex-col gap-3.5">
                <Input
                  label="عنوان منبع یا ماده حقوقی"
                  required
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                  placeholder="مثال: مواد مرتبط با خسارت تاخیر تادیه در قانون آیین دادرسی مدنی"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="نوع منبع حقوقی"
                    value={kbSourceType}
                    onChange={(e) => setKbSourceType(e.target.value as KnowledgeSourceType)}
                    options={KNOWLEDGE_SOURCE_TYPES.map((t) => ({
                      value: t,
                      label: KNOWLEDGE_SOURCE_TYPE_LABELS_FA[t],
                    }))}
                  />

                  <Select
                    label="دسته‌بندی امنیتی منبع"
                    value={kbSourceCategory}
                    onChange={(e) => setKbSourceCategory(e.target.value as AiSourceCategory)}
                    options={AI_SOURCE_CATEGORIES.map((c) => ({
                      value: c,
                      label: AI_SOURCE_CATEGORY_LABELS_FA[c],
                    }))}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="وضعیت اولیه راستی‌آزمایی"
                    value={kbVerificationStatus}
                    onChange={(e) =>
                      setKbVerificationStatus(e.target.value as KnowledgeVerificationStatus)
                    }
                    options={KNOWLEDGE_VERIFICATION_STATUSES.filter(
                      (s) => canVerifyKnowledge || isUnverifiedKnowledgeStatus(s),
                    ).map((s) => ({
                      value: s,
                      label: KNOWLEDGE_VERIFICATION_LABELS_FA[s],
                    }))}
                    hint={
                      canVerifyKnowledge
                        ? undefined
                        : 'ثبت وضعیت تاییدشده صرفاً برای وکیل مسئول یا مدیر موسسه مجاز است.'
                    }
                  />

                  <Input
                    label="شماره ماده / رای / شناسه ارجاع (اختیاری)"
                    value={kbCitationRef}
                    onChange={(e) => setKbCitationRef(e.target.value)}
                    placeholder="مثال: ماده ۵۲۲ ق.آ.د.م"
                  />
                </div>

                <Select
                  label="اتصال به پرونده مشخص (برای ایزوله‌سازی پرونده‌محور — اختیاری)"
                  value={kbMatterId}
                  onChange={(e) => setKbMatterId(e.target.value)}
                  options={[
                    { value: '', label: 'منبع عمومی در سطح کل موسسه' },
                    ...matters.map((m) => ({
                      value: m.matterId,
                      label: `${m.internalRef} — ${m.title}`,
                    })),
                  ]}
                />

                {ocrReadyDocuments.length > 0 && (
                  <Select
                    label="بارگذاری خودکار متن از اسناد OCR‌شده موسسه (اختیاری)"
                    value={kbLinkedDocId}
                    onChange={(e) => handleLoadOcrDocumentToKb(e.target.value)}
                    options={[
                      { value: '', label: 'انتخاب سند برای درج متن استخراج‌شده...' },
                      ...ocrReadyDocuments.map((d) => ({
                        value: d.docId,
                        label: d.title,
                      })),
                    ]}
                  />
                )}

                <Textarea
                  label="متن کامل حقوقی برای قطعه‌بندی و Embedding"
                  required
                  rows={6}
                  value={kbRawText}
                  onChange={(e) => setKbRawText(e.target.value)}
                  placeholder="متن کامل قانون، رای، بخشنامه یا یادداشت حقوقی را اینجا وارد کنید (حداقل ۲۰ کاراکتر)..."
                  hint={
                    kbChunkPreviewCount > 0
                      ? `برآورد قطعه‌بندی هم‌پوشان: ${toPersianDigits(kbChunkPreviewCount)} قطعه (حداکثر ۲۵ قطعه)`
                      : 'متن به قطعات هم‌پوشان فارسی تقسیم و با بردارهای معنایی ذخیره می‌شود.'
                  }
                />

                <div className="flex justify-end pt-1">
                  <Button type="submit" loading={ingestingKnowledge}>
                    <Database className="h-4 w-4" aria-hidden="true" />
                    <span>تولید بردار معنایی و ثبت در پایگاه دانش</span>
                  </Button>
                </div>
              </form>
            )}
          </div>

          {/* Knowledge Inventory & Verification */}
          <div className="lg:col-span-7 min-w-0 rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#DFD9CB] dark:border-[#222E42]">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                  فهرست منابع پایگاه دانش و راستی‌آزمایی وکیل ({toPersianDigits(filteredKnowledgeSources.length)})
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  منابع تاییدنشده در نتایج RAG با برچسب هشدار نمایش داده می‌شوند تا وکیل آن‌ها را تطبیق دهد.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="فیلتر دسته‌بندی منبع"
                value={kbFilterCategory}
                onChange={(e) => setKbFilterCategory(e.target.value as 'ALL' | AiSourceCategory)}
                options={[
                  { value: 'ALL', label: 'همه دسته‌ها' },
                  ...AI_SOURCE_CATEGORIES.map((c) => ({
                    value: c,
                    label: AI_SOURCE_CATEGORY_LABELS_FA[c],
                  })),
                ]}
              />
              <Select
                label="فیلتر وضعیت اعتبار"
                value={kbFilterVerification}
                onChange={(e) =>
                  setKbFilterVerification(e.target.value as 'ALL' | KnowledgeVerificationStatus)
                }
                options={[
                  { value: 'ALL', label: 'همه وضعیت‌ها' },
                  ...KNOWLEDGE_VERIFICATION_STATUSES.map((s) => ({
                    value: s,
                    label: KNOWLEDGE_VERIFICATION_LABELS_FA[s],
                  })),
                ]}
              />
            </div>

            {loadingKnowledge ? (
              <LoadingState label="در حال بارگذاری منابع پایگاه دانش..." />
            ) : filteredKnowledgeSources.length === 0 ? (
              <EmptyState
                title="منبع حقوقی ثبت‌نشده است"
                description="برای فعال‌سازی بازیابی مستند (RAG)، قوانین، آرا یا رویه‌های موسسه را از فرم مقابل نمایه‌سازی کنید."
              />
            ) : (
              <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42] rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
                {filteredKnowledgeSources.map((src) => {
                  const unverified = isUnverifiedKnowledgeStatus(src.verificationStatus);
                  const previewChunk = knowledgeChunks.find(
                    (c) => c.sourceId === src.sourceId && c.chunkIndex === 0,
                  );
                  const recommendedVerifiedStatus: KnowledgeVerificationStatus =
                    src.sourceCategory === 'OFFICIAL_LEGAL' || src.sourceType === 'STATUTE'
                      ? 'VERIFIED_OFFICIAL_STATUTE'
                      : 'VERIFIED_FIRM_PRECEDENT';
                  const isUpdatingThis = verifyingSourceId === src.sourceId;

                  return (
                    <div
                      key={src.sourceId}
                      className="p-4 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                              {src.title}
                            </h4>
                            <TestDataBadge id={src.sourceId} />
                            {src.citationRef && (
                              <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                                ({src.citationRef})
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
                            {KNOWLEDGE_SOURCE_TYPE_LABELS_FA[src.sourceType]} ·{' '}
                            {AI_SOURCE_CATEGORY_LABELS_FA[src.sourceCategory]}
                            {src.matterInternalRef ? ` · پرونده ${src.matterInternalRef}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            tone={unverified ? 'warning' : 'success'}
                            label={KNOWLEDGE_VERIFICATION_LABELS_FA[src.verificationStatus]}
                          />
                          <StatusBadge
                            tone={src.isActive ? 'info' : 'neutral'}
                            label={src.isActive ? 'فعال در RAG' : 'بایگانی / غیرفعال'}
                            showIcon={false}
                          />
                        </div>
                      </div>

                      {previewChunk && (
                        <p className="text-xs leading-6 text-[#334155] dark:text-[#CBD5E1] rounded-md bg-[#FDFCF9] dark:bg-[#101723] border border-[#DFD9CB] dark:border-[#222E42] p-3 line-clamp-3 whitespace-pre-wrap">
                          {previewChunk.textContent}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        <span>
                          {toPersianDigits(src.chunkCount)} قطعه · مدل{' '}
                          <span className="font-mono">{src.embeddingModel}</span> ({toPersianDigits(src.embeddingDimensions)} بُعد) · ثبت توسط {src.createdByName}
                        </span>
                        {src.verifiedByName && (
                          <span>
                            راستی‌آزمایی: {src.verifiedByName}
                            {src.verifiedAt ? ` (${formatJalaliDateTime(src.verifiedAt.toDate())})` : ''}
                          </span>
                        )}
                      </div>

                      {canVerifyKnowledge ? (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#DFD9CB] dark:border-[#222E42]">
                          {unverified && (
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={isUpdatingThis}
                              onClick={() =>
                                handleVerifyKnowledge(src, recommendedVerifiedStatus, src.isActive)
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>تایید اعتبار توسط وکیل</span>
                            </Button>
                          )}
                          {!unverified && (
                            <Button
                              size="sm"
                              variant="outline"
                              loading={isUpdatingThis}
                              onClick={() =>
                                handleVerifyKnowledge(src, 'PENDING_VERIFICATION', src.isActive)
                              }
                            >
                              <span>بازگرداندن به انتظار بررسی</span>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            loading={isUpdatingThis}
                            onClick={() =>
                              handleVerifyKnowledge(src, src.verificationStatus, !src.isActive)
                            }
                          >
                            <span>{src.isActive ? 'غیرفعال‌سازی در جستجو' : 'فعال‌سازی مجدد'}</span>
                          </Button>
                          {user && (isAdminRole || src.createdByUid === user.uid || canVerifyKnowledge) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-[#991B1B] dark:text-[#FCA5A5]"
                              icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                              onClick={() =>
                                requestDelete({
                                  resourceType: 'KNOWLEDGE_SOURCE',
                                  collectionPath: 'knowledgeSources',
                                  docId: src.sourceId,
                                  title: src.title,
                                  subtitle: KNOWLEDGE_SOURCE_TYPE_LABELS_FA[src.sourceType],
                                  record: src as unknown as Record<string, unknown>,
                                })
                              }
                            >
                              حذف منبع
                            </Button>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>تغییر وضعیت راستی‌آزمایی و فعال‌سازی منابع صرفاً بر عهده وکیل مسئول یا مدیر موسسه است.</span>
                          </div>
                          {user && (isAdminRole || src.createdByUid === user.uid) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-[#991B1B] dark:text-[#FCA5A5]"
                              icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                              onClick={() =>
                                requestDelete({
                                  resourceType: 'KNOWLEDGE_SOURCE',
                                  collectionPath: 'knowledgeSources',
                                  docId: src.sourceId,
                                  title: src.title,
                                  subtitle: KNOWLEDGE_SOURCE_TYPE_LABELS_FA[src.sourceType],
                                  record: src as unknown as Record<string, unknown>,
                                })
                              }
                            >
                              حذف منبع
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'governance' && (
        <form
          onSubmit={handleSavePolicy}
          className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-6 flex flex-col gap-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
                سیاست حاکمیت، دسترسی منابع و رضایت هوش مصنوعی
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                تنظیمات کلان امنیتی و انطباقی دستیار هوشمند در سطح موسسه «{activeFirm.name}»
              </p>
            </div>
            {!canManageConfig && (
              <StatusBadge tone="neutral" label="مشاهده فقط-خواندنی (ویژه مالک/مدیر موسسه)" />
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex items-start gap-3 rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={govAiEnabled}
                disabled={!canManageConfig}
                onChange={(e) => setGovAiEnabled(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <div>
                <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                  فعال‌سازی دستیار هوشمند برای موسسه
                </p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  در صورت غیرفعال‌سازی، ایجاد نشست یا ارسال پرسش جدید در سطح پایگاه‌داده مسدود می‌شود.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={govRequireConsent}
                disabled={!canManageConfig}
                onChange={(e) => setGovRequireConsent(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
              />
              <div>
                <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
                  الزام تایید آگاهانه پیش از هر تحلیل پرونده
                </p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  کاربر پیش از ارسال پرسش حقوقی باید تیک تعهد بازبینی انسانی را ثبت کند.
                </p>
              </div>
            </label>

            <div className="flex items-start gap-3 rounded-md border border-[#BFE0D0] bg-[#ECF7F2] dark:border-[#1E543D] dark:bg-[#0D261D] p-4">
              <ShieldCheck className="h-5 w-5 text-[#14533C] dark:text-[#6EE7B7] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-[#14533C] dark:text-[#6EE7B7]">
                  الزام بازبینی و تایید وکیل (قفل امنیتی غیرقابل تغییر)
                </p>
                <p className="text-xs text-[#14533C]/90 dark:text-[#6EE7B7]/85 mt-1">
                  تمامی پاسخ‌های دستیار هوشمند با وضعیت «در انتظار تایید وکیل» ثبت می‌شوند و قابل دور زدن نیستند.
                </p>
              </div>
            </div>

            <Select
              label="سیاست نگهداری و حریم خصوصی داده"
              value={govRetention}
              disabled={!canManageConfig}
              onChange={(e) => setGovRetention(e.target.value as AiRetentionPolicy)}
              options={AI_RETENTION_POLICIES.map((p) => ({
                value: p,
                label: AI_RETENTION_POLICY_LABELS_FA[p],
              }))}
            />
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6]">
              دسته‌های مجاز منابع در سطح موسسه
            </span>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="flex items-center gap-2 rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={govAllowPrivate}
                  disabled={!canManageConfig}
                  onChange={(e) => setGovAllowPrivate(e.target.checked)}
                  className="h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
                />
                <span>{AI_SOURCE_CATEGORY_LABELS_FA.PRIVATE_FIRM}</span>
              </label>

              <label className="flex items-center gap-2 rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={govAllowOfficial}
                  disabled={!canManageConfig}
                  onChange={(e) => setGovAllowOfficial(e.target.checked)}
                  className="h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
                />
                <span>{AI_SOURCE_CATEGORY_LABELS_FA.OFFICIAL_LEGAL}</span>
              </label>

              <label className="flex items-center gap-2 rounded-md border border-[#DFD9CB] dark:border-[#222E42] p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={govAllowInternet}
                  disabled={!canManageConfig}
                  onChange={(e) => setGovAllowInternet(e.target.checked)}
                  className="h-4 w-4 accent-[#8C6623] dark:accent-[#D1AA63]"
                />
                <span>{AI_SOURCE_CATEGORY_LABELS_FA.INTERNET_RESEARCH}</span>
              </label>
            </div>
          </div>

          <Textarea
            label="متن اخطار و رضایت‌نامه حقوقی موسسه"
            required
            rows={3}
            disabled={!canManageConfig}
            value={govConsentNotice}
            onChange={(e) => setGovConsentNotice(e.target.value)}
          />

          {canManageConfig && (
            <div className="flex justify-end">
              <Button type="submit" loading={savingPolicy}>
                ذخیره سیاست حاکمیت هوش مصنوعی
              </Button>
            </div>
          )}
        </form>
      )}

      {activeTab === 'audit' && (
        <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-5 flex flex-col gap-4">
          <div>
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">
              گزارش تغییرناپذیر مصرف هوش مصنوعی
            </h3>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
              ثبت تمامی درخواست‌های ارسالی به مدل، منابع انتخاب‌شده و تاییدیه آگاهانه کاربران برای ممیزی موسسه
            </p>
          </div>
          <DataTable
            columns={auditColumns}
            rows={usageLogs}
            rowKey={(row) => row.logId}
            emptyTitle="هنوز گزارشی ثبت نشده است"
            emptyDescription="پس از نخستین پرسش در دستیار هوشمند، گزارش مصرف به صورت خودکار در این بخش ثبت می‌شود."
          />
        </div>
      )}

      <Dialog
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="ثبت تایید یا نظر بازبینی وکیل"
        description={
          reviewTarget
            ? `تصمیم انتخابی: ${AI_REVIEW_STATUS_LABELS_FA[reviewTarget.decision]}`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setReviewTarget(null)}>
              انصراف
            </Button>
            <Button loading={savingReview} onClick={handleConfirmReview}>
              ثبت نهایی تصمیم وکیل
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Textarea
            label={
              reviewTarget?.decision === 'APPROVED'
                ? 'یادداشت وکیل (اختیاری)'
                : 'توضیح دلیل اصلاح یا رد (الزامی، حداقل ۵ کاراکتر)'
            }
            required={reviewTarget?.decision !== 'APPROVED'}
            rows={3}
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            placeholder="مثال: استناد به ماده قانونی با متن مصوب تطبیق داده شد و ساختار لایحه قابل استفاده است."
          />
        </div>
      </Dialog>

      {DeleteConfirmModal}
    </div>
  );
}
