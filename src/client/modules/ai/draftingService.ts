import { Timestamp } from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import type {
  AiCitationItem,
  AiContextSnippet,
  AiSourceCategory,
} from '../../../shared/ai/aiTypes.ts';
import {
  AI_DRAFT_TYPE_LABELS_FA,
  aiDocumentAnalysisRequestSchema,
  aiDraftGenerateRequestSchema,
  canFinalizeAiDraft,
  reviewAiDraftSchema,
  saveManualDraftVersionSchema,
  type AiAnalysisFocusMode,
  type AiDocumentAnalysisResult,
  type AiDraftDocumentType,
  type AiDraftStatus,
} from '../../../shared/ai/draftingTypes.ts';
import { fetchApiWithTimeout } from '../../lib/apiClient.ts';
import { auth } from '../../lib/firebase.ts';
import {
  assertFirmScopeContext,
  assertValidResourceId,
  defaultFirmRepository,
  type FirmRepository,
  type FirmScopeContext,
} from '../../lib/firestoreRepository.ts';
import { buildStaffAccessUids } from '../crm/crmService.ts';
import type { FirmDoc, FirmMembershipDoc } from '../identity/identityService.ts';
import type { MatterDoc } from '../matters/matterService.ts';
import type { AiGovernancePolicyDoc } from './aiService.ts';

export interface AiDraftDoc {
  draftId: string;
  firmId: string;
  firmOwnerUid: string;
  title: string;
  documentType: AiDraftDocumentType;
  matterId?: string;
  matterInternalRef?: string;
  matterTitle?: string;
  linkedDocumentId?: string;
  status: AiDraftStatus;
  currentVersionNumber: number;
  currentVersionId: string;
  currentContent: string;
  enabledSources: AiSourceCategory[];
  modelName: string;
  needsHumanReview: boolean;
  reviewNote?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAt?: Timestamp;
  finalizedByUid?: string;
  finalizedByName?: string;
  finalizedAt?: Timestamp;
  staffAccessUids: string[];
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AiDraftVersionDoc {
  versionId: string;
  draftId: string;
  firmId: string;
  firmOwnerUid: string;
  versionNumber: number;
  changeOrigin: 'AI_GENERATED' | 'AI_REGENERATED' | 'LAWYER_MANUAL_EDIT';
  changeSummaryFa: string;
  content: string;
  citations: AiCitationItem[];
  riskCaveats: string[];
  modelName?: string;
  authorUid: string;
  authorName: string;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
}

function generateId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${raw}`;
}

function filterAllowedSources(
  requested: readonly AiSourceCategory[],
  policy: AiGovernancePolicyDoc,
): AiSourceCategory[] {
  return requested.filter((src) => {
    if (src === 'PRIVATE_FIRM') return policy.allowPrivateFirmContext;
    if (src === 'OFFICIAL_LEGAL') return policy.allowOfficialLegalSources;
    return policy.allowInternetSources;
  });
}

const AI_DRAFT_MUTABLE_KEYS = new Set<string>([
  'title',
  'currentVersionNumber',
  'currentVersionId',
  'currentContent',
  'enabledSources',
  'modelName',
  'status',
  'reviewNote',
  'reviewedByUid',
  'reviewedByName',
  'reviewedAt',
  'finalizedByUid',
  'finalizedByName',
  'finalizedAt',
  'staffAccessUids',
]);

function buildDraftScope(firm: FirmDoc, actorUid: string): FirmScopeContext {
  const ctx: FirmScopeContext = { firmId: firm.firmId, ownerUid: firm.ownerUid, actorUid };
  assertFirmScopeContext(ctx);
  return ctx;
}

export async function runDocumentDeepAnalysis(params: {
  firm: FirmDoc;
  memberships: readonly FirmMembershipDoc[];
  policy: AiGovernancePolicyDoc;
  actorUid: string;
  actorName: string;
  actorRoles: readonly string[];
  matter: MatterDoc | null;
  documentTitle: string;
  documentText: string;
  focusMode: AiAnalysisFocusMode;
  enabledSources: AiSourceCategory[];
  consentAcknowledged: boolean;
  contextSnippets: AiContextSnippet[];
  repo?: FirmRepository;
  fetchImpl?: typeof fetch;
}): Promise<AiDocumentAnalysisResult> {
  if (!hasPermission(params.actorRoles, 'ai.assistant.use')) {
    throw new Error('نقش فعلی شما مجوز استفاده از ابزار تحلیل اسناد هوشمند را ندارد.');
  }
  if (!params.policy.aiEnabled) {
    throw new Error('استفاده از هوش مصنوعی در تنظیمات حاکمیتی موسسه غیرفعال شده است.');
  }

  const allowedSources = filterAllowedSources(params.enabledSources, params.policy);
  if (allowedSources.length === 0) {
    throw new Error('هیچ‌یک از دسته‌بندی منابع انتخاب‌شده در سیاست موسسه مجاز نیست.');
  }

  const filteredSnippets = params.contextSnippets
    .filter((s) => s.sourceType === 'KNOWLEDGE_RAG' || allowedSources.includes('PRIVATE_FIRM'))
    .slice(0, 6);

  const reqValidation = aiDocumentAnalysisRequestSchema.safeParse({
    firmId: params.firm.firmId,
    documentTitle: params.documentTitle,
    documentText: params.documentText,
    focusMode: params.focusMode,
    enabledSources: allowedSources,
    consentAcknowledged: params.consentAcknowledged,
    matterId: params.matter?.matterId,
    matterTitle: params.matter?.title,
    matterInternalRef: params.matter?.internalRef,
    contextSnippets: filteredSnippets,
  });

  if (!reqValidation.success) {
    throw new Error(reqValidation.error.issues[0]?.message ?? 'اطلاعات درخواست تحلیل سند معتبر نیست.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('نشست کاربری فعال نیست. لطفاً مجدداً وارد شوید.');
  }

  const repo = params.repo ?? defaultFirmRepository;
  const fetchImpl = params.fetchImpl ?? fetch;
  const firmCtx = buildDraftScope(params.firm, params.actorUid);
  const idToken = await currentUser.getIdToken();
  const response = await fetchApiWithTimeout(
    fetchImpl,
    '/api/v1/ai/analyze-document',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(reqValidation.data),
    },
    { timeoutMs: 45_000, retryOnGetOnly: true, maxGetRetries: 0 },
  );

  const payload = (await response.json().catch(() => null)) as
    | (AiDocumentAnalysisResult & { error?: undefined })
    | { error?: { code?: string; message?: string } }
    | null;

  if (!response.ok || !payload || ('error' in payload && payload.error)) {
    const errMsg =
      (payload && 'error' in payload ? payload.error?.message : undefined) ??
      'ارتباط با سرویس تحلیل عمیق سند برقرار نشد.';
    throw new Error(errMsg);
  }

  const result = payload as AiDocumentAnalysisResult;
  const logId = generateId('ail');
  const auditId = generateId('aud');
  const analysisRefId = generateId('anl');
  const staffAccessUids = buildStaffAccessUids(params.firm, params.memberships, params.actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  const usageLogPayload: Record<string, unknown> = {
    logId,
    firmId: params.firm.firmId,
    firmOwnerUid: params.firm.ownerUid,
    sessionId: 'doc_analysis_workbench',
    messageId: analysisRefId,
    taskMode: 'DOCUMENT_ANALYSIS',
    enabledSources: allowedSources,
    modelName: result.modelName,
    consentAcknowledged: true,
    contextItemCount: Math.min(Math.max(result.sanitizedSnippetsCount, 0), 20),
    promptCharCount: Math.min(Math.max(reqValidation.data.documentText.length, 1), 20_000),
    actorUid: params.actorUid,
    actorName: params.actorName.trim(),
    staffAccessUids,
    createdByUid: params.actorUid,
    createdAt: nowTs,
  };
  if (params.matter) {
    usageLogPayload.matterId = params.matter.matterId;
    usageLogPayload.matterInternalRef = params.matter.internalRef;
  }

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      tx.setScoped(['aiUsageLogs', logId], usageLogPayload);
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        actorUid: params.actorUid,
        action: 'AI_DOCUMENT_ANALYZED',
        resourceType: 'AI_DOCUMENT_ANALYSIS',
        resourceId: analysisRefId,
        outcome: 'SUCCESS',
        summary: `تحلیل هوشمند سند «${result.documentTitle}» توسط ${params.actorName}`,
        createdAt: nowTs,
      });
    },
    `firms/${params.firm.firmId}/aiUsageLogs/${logId}`,
  );

  return result;
}

interface DraftApiResponse {
  modelName: string;
  draftTitle: string;
  draftBodyFa: string;
  citations: AiCitationItem[];
  riskCaveatsFa: string[];
  changeSummaryFa: string;
  needsHumanReview: true;
  sanitizedSnippetsCount: number;
}

export async function generateAndSaveAiDraft(params: {
  firm: FirmDoc;
  memberships: readonly FirmMembershipDoc[];
  policy: AiGovernancePolicyDoc;
  actorUid: string;
  actorName: string;
  actorRoles: readonly string[];
  existingDraft: AiDraftDoc | null;
  matter: MatterDoc | null;
  linkedDocumentId?: string;
  title: string;
  documentType: AiDraftDocumentType;
  instructions: string;
  enabledSources: AiSourceCategory[];
  consentAcknowledged: boolean;
  contextSnippets: AiContextSnippet[];
  repo?: FirmRepository;
  fetchImpl?: typeof fetch;
}): Promise<{ draftId: string; versionId: string }> {
  if (!hasPermission(params.actorRoles, 'ai.assistant.use')) {
    throw new Error('نقش فعلی شما مجوز تولید پیش‌نویس حقوقی با هوش مصنوعی را ندارد.');
  }
  if (!params.policy.aiEnabled) {
    throw new Error('استفاده از هوش مصنوعی در تنظیمات حاکمیتی موسسه غیرفعال شده است.');
  }
  if (params.existingDraft && params.existingDraft.status === 'FINALIZED') {
    throw new Error('پیش‌نویس نهایی‌شده قفل است و امکان بازنویسی روی آن وجود ندارد.');
  }

  const allowedSources = filterAllowedSources(params.enabledSources, params.policy);
  if (allowedSources.length === 0) {
    throw new Error('هیچ‌یک از دسته‌بندی منابع انتخاب‌شده در سیاست موسسه مجاز نیست.');
  }

  const filteredSnippets = params.contextSnippets
    .filter((s) => s.sourceType === 'KNOWLEDGE_RAG' || allowedSources.includes('PRIVATE_FIRM'))
    .slice(0, 6);

  const reqValidation = aiDraftGenerateRequestSchema.safeParse({
    firmId: params.firm.firmId,
    title: params.title,
    documentType: params.existingDraft?.documentType ?? params.documentType,
    instructions: params.instructions,
    enabledSources: allowedSources,
    consentAcknowledged: params.consentAcknowledged,
    matterId: params.matter?.matterId ?? params.existingDraft?.matterId,
    linkedDocumentId: params.linkedDocumentId ?? params.existingDraft?.linkedDocumentId,
    draftId: params.existingDraft?.draftId,
    matterTitle: params.matter?.title ?? params.existingDraft?.matterTitle,
    matterInternalRef: params.matter?.internalRef ?? params.existingDraft?.matterInternalRef,
    existingDraftContent: params.existingDraft?.currentContent,
    contextSnippets: filteredSnippets,
  });

  if (!reqValidation.success) {
    throw new Error(reqValidation.error.issues[0]?.message ?? 'ورودی درخواست تولید پیش‌نویس معتبر نیست.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('نشست کاربری فعال نیست. لطفاً مجدداً وارد شوید.');
  }

  const repo = params.repo ?? defaultFirmRepository;
  const fetchImpl = params.fetchImpl ?? fetch;
  const firmCtx = buildDraftScope(params.firm, params.actorUid);
  if (params.existingDraft) {
    assertValidResourceId(params.existingDraft.draftId, 'شناسه پیش‌نویس');
  }

  const idToken = await currentUser.getIdToken();
  const response = await fetchApiWithTimeout(
    fetchImpl,
    '/api/v1/ai/draft',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(reqValidation.data),
    },
    { timeoutMs: 45_000, retryOnGetOnly: true, maxGetRetries: 0 },
  );

  const payload = (await response.json().catch(() => null)) as
    | (DraftApiResponse & { error?: undefined })
    | { error?: { code?: string; message?: string } }
    | null;

  if (!response.ok || !payload || ('error' in payload && payload.error)) {
    const errMsg =
      (payload && 'error' in payload ? payload.error?.message : undefined) ??
      'ارتباط با سرویس پیش‌نویس‌سازی حقوقی برقرار نشد.';
    throw new Error(errMsg);
  }

  const draftOutput = payload as DraftApiResponse;
  const draftId = params.existingDraft?.draftId ?? generateId('drf');
  const versionId = generateId('ver');
  const logId = generateId('ail');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(params.firm, params.memberships, params.actorUid);
  const safeTitle = (draftOutput.draftTitle || reqValidation.data.title).trim().slice(0, 180);
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      let nextVersionNumber = 1;
      if (params.existingDraft) {
        const liveDraft = await tx.getScoped<AiDraftDoc>(['aiDrafts', draftId]);
        if (liveDraft.status === 'FINALIZED') {
          throw new Error('پیش‌نویس نهایی‌شده قفل است و امکان بازنویسی روی آن وجود ندارد.');
        }
        nextVersionNumber = liveDraft.currentVersionNumber + 1;

        tx.updateScoped(
          ['aiDrafts', draftId],
          {
            title: safeTitle,
            currentVersionNumber: nextVersionNumber,
            currentVersionId: versionId,
            currentContent: draftOutput.draftBodyFa,
            enabledSources: allowedSources,
            modelName: draftOutput.modelName,
            status: 'PENDING_LAWYER_REVIEW',
            staffAccessUids,
          },
          { allowedKeys: AI_DRAFT_MUTABLE_KEYS },
        );
      } else {
        const newDraftDoc: Record<string, unknown> = {
          draftId,
          firmId: params.firm.firmId,
          firmOwnerUid: params.firm.ownerUid,
          title: safeTitle,
          documentType: reqValidation.data.documentType,
          status: 'PENDING_LAWYER_REVIEW',
          currentVersionNumber: 1,
          currentVersionId: versionId,
          currentContent: draftOutput.draftBodyFa,
          enabledSources: allowedSources,
          modelName: draftOutput.modelName,
          needsHumanReview: true,
          staffAccessUids,
          createdByUid: params.actorUid,
          createdByName: params.actorName.trim(),
          createdAt: nowTs,
          updatedAt: nowTs,
        };
        if (params.matter) {
          newDraftDoc.matterId = params.matter.matterId;
          newDraftDoc.matterInternalRef = params.matter.internalRef;
          newDraftDoc.matterTitle = params.matter.title;
        }
        if (params.linkedDocumentId) {
          newDraftDoc.linkedDocumentId = params.linkedDocumentId;
        }
        tx.setScoped(['aiDrafts', draftId], newDraftDoc);
      }

      tx.setScoped(['aiDrafts', draftId, 'versions', versionId], {
        versionId,
        draftId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        versionNumber: nextVersionNumber,
        changeOrigin: params.existingDraft ? 'AI_REGENERATED' : 'AI_GENERATED',
        changeSummaryFa: draftOutput.changeSummaryFa.slice(0, 240),
        content: draftOutput.draftBodyFa,
        citations: draftOutput.citations,
        riskCaveats: draftOutput.riskCaveatsFa,
        modelName: draftOutput.modelName,
        authorUid: params.actorUid,
        authorName: params.actorName.trim(),
        staffAccessUids,
        createdByUid: params.actorUid,
        createdAt: nowTs,
      });

      const usageLogPayload: Record<string, unknown> = {
        logId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        sessionId: draftId,
        messageId: versionId,
        taskMode: 'DRAFT_OUTLINE',
        enabledSources: allowedSources,
        modelName: draftOutput.modelName,
        consentAcknowledged: true,
        contextItemCount: Math.min(Math.max(draftOutput.sanitizedSnippetsCount, 0), 20),
        promptCharCount: Math.min(Math.max(reqValidation.data.instructions.length, 1), 20_000),
        actorUid: params.actorUid,
        actorName: params.actorName.trim(),
        staffAccessUids,
        createdByUid: params.actorUid,
        createdAt: nowTs,
      };
      if (params.matter || params.existingDraft?.matterId) {
        usageLogPayload.matterId = params.matter?.matterId ?? params.existingDraft?.matterId;
        if (params.matter?.internalRef ?? params.existingDraft?.matterInternalRef) {
          usageLogPayload.matterInternalRef =
            params.matter?.internalRef ?? params.existingDraft?.matterInternalRef;
        }
      }
      tx.setScoped(['aiUsageLogs', logId], usageLogPayload);

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        actorUid: params.actorUid,
        action: params.existingDraft ? 'AI_DRAFT_REGENERATED' : 'AI_DRAFT_GENERATED',
        resourceType: 'AI_DRAFT',
        resourceId: draftId,
        outcome: 'SUCCESS',
        summary: `${params.existingDraft ? 'بازنویسی' : 'ایجاد'} پیش‌نویس ${AI_DRAFT_TYPE_LABELS_FA[reqValidation.data.documentType]} «${safeTitle}» (نسخه ${nextVersionNumber})`,
        createdAt: nowTs,
      });
    },
    `firms/${params.firm.firmId}/aiDrafts/${draftId}`,
  );

  return { draftId, versionId };
}

export async function saveManualDraftRevision(params: {
  firm: FirmDoc;
  memberships: readonly FirmMembershipDoc[];
  policy: AiGovernancePolicyDoc;
  actorUid: string;
  actorName: string;
  actorRoles: readonly string[];
  existingDraft: AiDraftDoc;
  title?: string;
  content: string;
  changeSummaryFa: string;
  citations?: AiCitationItem[];
  riskCaveats?: string[];
  repo?: FirmRepository;
}): Promise<{ versionId: string; versionNumber: number }> {
  if (!hasPermission(params.actorRoles, 'ai.assistant.use')) {
    throw new Error('نقش فعلی شما مجوز ویرایش پیش‌نویس حقوقی را ندارد.');
  }
  if (!params.policy.aiEnabled) {
    throw new Error('بخش هوش مصنوعی و پیش‌نویس‌سازی در سیاست موسسه غیرفعال است.');
  }

  const parsed = saveManualDraftVersionSchema.safeParse({
    content: params.content,
    changeSummaryFa: params.changeSummaryFa,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'متن پیش‌نویس یا شرح تغییر معتبر نیست.');
  }

  const repo = params.repo ?? defaultFirmRepository;
  const firmCtx = buildDraftScope(params.firm, params.actorUid);
  assertValidResourceId(params.existingDraft.draftId, 'شناسه پیش‌نویس');

  const versionId = generateId('ver');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(params.firm, params.memberships, params.actorUid);
  const nowTs = repo.adapter.serverTimestamp();

  const resolvedVersionNumber = await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveDraft = await tx.getScoped<AiDraftDoc>(['aiDrafts', params.existingDraft.draftId]);
      if (liveDraft.status === 'FINALIZED') {
        throw new Error('پیش‌نویس نهایی‌شده قفل است و امکان ثبت نسخه جدید روی آن وجود ندارد.');
      }

      const nextVersionNumber = liveDraft.currentVersionNumber + 1;
      const nextTitle = (params.title?.trim() || liveDraft.title).slice(0, 180);

      tx.updateScoped(
        ['aiDrafts', liveDraft.draftId],
        {
          title: nextTitle,
          currentVersionNumber: nextVersionNumber,
          currentVersionId: versionId,
          currentContent: parsed.data.content,
          enabledSources: liveDraft.enabledSources,
          modelName: liveDraft.modelName,
          status: 'PENDING_LAWYER_REVIEW',
          staffAccessUids,
        },
        { allowedKeys: AI_DRAFT_MUTABLE_KEYS },
      );

      tx.setScoped(['aiDrafts', liveDraft.draftId, 'versions', versionId], {
        versionId,
        draftId: liveDraft.draftId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        versionNumber: nextVersionNumber,
        changeOrigin: 'LAWYER_MANUAL_EDIT',
        changeSummaryFa: parsed.data.changeSummaryFa,
        content: parsed.data.content,
        citations: (params.citations ?? []).slice(0, 20),
        riskCaveats: (params.riskCaveats ?? []).slice(0, 15),
        modelName: liveDraft.modelName,
        authorUid: params.actorUid,
        authorName: params.actorName.trim(),
        staffAccessUids,
        createdByUid: params.actorUid,
        createdAt: nowTs,
      });

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        actorUid: params.actorUid,
        action: 'AI_DRAFT_MANUAL_REVISION',
        resourceType: 'AI_DRAFT',
        resourceId: liveDraft.draftId,
        outcome: 'SUCCESS',
        summary: `ویرایش دستی پیش‌نویس «${nextTitle}» توسط ${params.actorName} (نسخه ${nextVersionNumber})`,
        createdAt: nowTs,
      });

      return nextVersionNumber;
    },
    `firms/${params.firm.firmId}/aiDrafts/${params.existingDraft.draftId}`,
  );

  return { versionId, versionNumber: resolvedVersionNumber };
}

export async function reviewOrFinalizeAiDraft(params: {
  firm: FirmDoc;
  actorUid: string;
  actorName: string;
  actorRoles: readonly string[];
  draft: AiDraftDoc;
  decision: 'APPROVED' | 'NEEDS_REVISION' | 'REJECTED' | 'FINALIZED';
  reviewNote?: string;
  repo?: FirmRepository;
}): Promise<void> {
  if (!hasPermission(params.actorRoles, 'ai.draft.approve')) {
    throw new Error('تنها مالک موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تایید یا نهایی‌سازی پیش‌نویس است.');
  }

  const parsed = reviewAiDraftSchema.safeParse({
    decision: params.decision,
    reviewNote: params.reviewNote,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'اطلاعات تصمیم وکیل نامعتبر است.');
  }

  const repo = params.repo ?? defaultFirmRepository;
  const firmCtx = buildDraftScope(params.firm, params.actorUid);
  assertValidResourceId(params.draft.draftId, 'شناسه پیش‌نویس');

  const auditId = generateId('aud');
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveDraft = await tx.getScoped<AiDraftDoc>(['aiDrafts', params.draft.draftId]);
      if (liveDraft.status === 'FINALIZED') {
        throw new Error('این پیش‌نویس قبلاً نهایی و قفل شده است.');
      }
      if (parsed.data.decision === 'FINALIZED' && !canFinalizeAiDraft(liveDraft.status)) {
        throw new Error('پیش‌نویس پیش از نهایی‌سازی باید ابتدا توسط وکیل تایید (APPROVED) شود.');
      }

      if (parsed.data.decision === 'FINALIZED') {
        tx.updateScoped(
          ['aiDrafts', liveDraft.draftId],
          {
            status: 'FINALIZED',
            finalizedByUid: params.actorUid,
            finalizedByName: params.actorName.trim(),
            finalizedAt: nowTs,
          },
          { allowedKeys: AI_DRAFT_MUTABLE_KEYS },
        );
        tx.setScoped(['auditLogs', auditId], {
          logId: auditId,
          firmId: params.firm.firmId,
          firmOwnerUid: params.firm.ownerUid,
          actorUid: params.actorUid,
          action: 'AI_DRAFT_FINALIZED',
          resourceType: 'AI_DRAFT',
          resourceId: liveDraft.draftId,
          outcome: 'SUCCESS',
          summary: `نهایی‌سازی و قفل پیش‌نویس «${liveDraft.title}» (نسخه ${liveDraft.currentVersionNumber}) توسط ${params.actorName}`,
          createdAt: nowTs,
        });
      } else {
        const updatePayload: Record<string, unknown> = {
          status: parsed.data.decision,
          reviewedByUid: params.actorUid,
          reviewedByName: params.actorName.trim(),
          reviewedAt: nowTs,
        };
        if (parsed.data.reviewNote?.trim()) {
          updatePayload.reviewNote = parsed.data.reviewNote.trim();
        }
        tx.updateScoped(['aiDrafts', liveDraft.draftId], updatePayload, {
          allowedKeys: AI_DRAFT_MUTABLE_KEYS,
        });
        tx.setScoped(['auditLogs', auditId], {
          logId: auditId,
          firmId: params.firm.firmId,
          firmOwnerUid: params.firm.ownerUid,
          actorUid: params.actorUid,
          action: 'AI_DRAFT_REVIEWED',
          resourceType: 'AI_DRAFT',
          resourceId: liveDraft.draftId,
          outcome: 'SUCCESS',
          summary: `ثبت نظر وکیل (${parsed.data.decision}) روی پیش‌نویس «${liveDraft.title}»`,
          createdAt: nowTs,
        });
      }
    },
    `firms/${params.firm.firmId}/aiDrafts/${params.draft.draftId}`,
  );
}
