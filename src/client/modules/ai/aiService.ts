import { Timestamp } from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import {
  AI_TASK_MODE_LABELS_FA,
  DEFAULT_CONSENT_NOTICE_FA,
  aiAssistantRequestSchema,
  aiGovernancePolicySchema,
  reviewAiMessageSchema,
  type AiCitationItem,
  type AiContextSnippet,
  type AiRetentionPolicy,
  type AiReviewStatus,
  type AiSourceCategory,
  type AiTaskMode,
} from '../../../shared/ai/aiTypes.ts';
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

export interface AiGovernancePolicyDoc {
  policyId: 'default';
  firmId: string;
  firmOwnerUid: string;
  aiEnabled: boolean;
  requireMatterConsent: boolean;
  requireLawyerApproval: boolean;
  allowPrivateFirmContext: boolean;
  allowOfficialLegalSources: boolean;
  allowInternetSources: boolean;
  retentionPolicy: AiRetentionPolicy;
  consentNoticeFa: string;
  updatedByUid: string;
  staffAccessUids: string[];
  updatedAt?: Timestamp;
}

export interface AiAssistantSessionDoc {
  sessionId: string;
  firmId: string;
  firmOwnerUid: string;
  title: string;
  taskMode: AiTaskMode;
  matterId?: string;
  matterInternalRef?: string;
  matterTitle?: string;
  enabledSources: AiSourceCategory[];
  consentAcknowledged: boolean;
  lastModelName?: string;
  messageCount: number;
  staffAccessUids: string[];
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AiAssistantMessageDoc {
  messageId: string;
  sessionId: string;
  firmId: string;
  firmOwnerUid: string;
  senderType: 'USER' | 'ASSISTANT';
  authorUid: string;
  authorName: string;
  taskMode: AiTaskMode;
  enabledSources: AiSourceCategory[];
  promptText: string;
  answerText: string;
  citations: AiCitationItem[];
  riskCaveats: string[];
  recommendedNextSteps: string[];
  modelName?: string;
  needsHumanReview: boolean;
  reviewStatus: AiReviewStatus;
  reviewNote?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAt?: Timestamp;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AiUsageLogDoc {
  logId: string;
  firmId: string;
  firmOwnerUid: string;
  sessionId: string;
  messageId: string;
  matterId?: string;
  matterInternalRef?: string;
  taskMode: AiTaskMode;
  enabledSources: AiSourceCategory[];
  modelName: string;
  consentAcknowledged: boolean;
  contextItemCount: number;
  promptCharCount: number;
  actorUid: string;
  actorName: string;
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

export function getEffectiveAiPolicy(
  policy: AiGovernancePolicyDoc | null,
  firm: FirmDoc,
): AiGovernancePolicyDoc {
  if (policy) {
    return {
      ...policy,
      policyId: 'default',
      firmId: policy.firmId || firm.firmId,
      firmOwnerUid: policy.firmOwnerUid || firm.ownerUid,
      aiEnabled: policy.aiEnabled ?? true,
      requireMatterConsent: policy.requireMatterConsent ?? true,
      requireLawyerApproval: policy.requireLawyerApproval ?? true,
      allowPrivateFirmContext: policy.allowPrivateFirmContext ?? true,
      allowOfficialLegalSources: policy.allowOfficialLegalSources ?? true,
      allowInternetSources: policy.allowInternetSources ?? false,
      retentionPolicy: policy.retentionPolicy ?? 'ZERO_DATA_RETENTION',
      consentNoticeFa:
        typeof policy.consentNoticeFa === 'string' && policy.consentNoticeFa.trim().length > 0
          ? policy.consentNoticeFa
          : DEFAULT_CONSENT_NOTICE_FA,
      updatedByUid: policy.updatedByUid || firm.ownerUid,
      staffAccessUids: Array.isArray(policy.staffAccessUids) ? policy.staffAccessUids : [firm.ownerUid],
    };
  }
  return {
    policyId: 'default',
    firmId: firm.firmId,
    firmOwnerUid: firm.ownerUid,
    aiEnabled: true,
    requireMatterConsent: true,
    requireLawyerApproval: true,
    allowPrivateFirmContext: true,
    allowOfficialLegalSources: true,
    allowInternetSources: false,
    retentionPolicy: 'ZERO_DATA_RETENTION',
    consentNoticeFa: DEFAULT_CONSENT_NOTICE_FA,
    updatedByUid: firm.ownerUid,
    staffAccessUids: [firm.ownerUid],
  };
}

const AI_POLICY_MUTABLE_KEYS = new Set<string>([
  'aiEnabled',
  'requireMatterConsent',
  'requireLawyerApproval',
  'allowPrivateFirmContext',
  'allowOfficialLegalSources',
  'allowInternetSources',
  'retentionPolicy',
  'consentNoticeFa',
  'updatedByUid',
  'staffAccessUids',
]);

const AI_SESSION_MUTABLE_KEYS = new Set<string>([
  'enabledSources',
  'lastModelName',
  'messageCount',
  'staffAccessUids',
]);

const AI_MESSAGE_REVIEW_KEYS = new Set<string>([
  'reviewStatus',
  'reviewNote',
  'reviewedByUid',
  'reviewedByName',
  'reviewedAt',
]);

export async function saveAiGovernancePolicy(params: {
  firm: FirmDoc;
  memberships: readonly FirmMembershipDoc[];
  actorUid: string;
  actorRoles: readonly string[];
  existingPolicy: AiGovernancePolicyDoc | null;
  input: {
    aiEnabled: boolean;
    requireMatterConsent: boolean;
    requireLawyerApproval: true;
    allowPrivateFirmContext: boolean;
    allowOfficialLegalSources: boolean;
    allowInternetSources: boolean;
    retentionPolicy: AiRetentionPolicy;
    consentNoticeFa: string;
  };
  repo?: FirmRepository;
}): Promise<void> {
  if (!hasPermission(params.actorRoles, 'ai.config.manage')) {
    throw new Error('تنها مالک یا مدیر موسسه مجاز به تغییر سیاست‌های دستیار هوش مصنوعی است.');
  }

  const parsed = aiGovernancePolicySchema.safeParse(params.input);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'تنظیمات حاکمیت هوش مصنوعی نامعتبر است.');
  }

  const repo = params.repo ?? defaultFirmRepository;
  const firmCtx: FirmScopeContext = {
    firmId: params.firm.firmId,
    ownerUid: params.firm.ownerUid,
    actorUid: params.actorUid,
  };
  assertFirmScopeContext(firmCtx);

  const staffAccessUids = buildStaffAccessUids(params.firm, params.memberships, params.actorUid);
  const auditId = generateId('aud');
  const nowTs = repo.adapter.serverTimestamp();

  const payload = {
    policyId: 'default' as const,
    firmId: params.firm.firmId,
    firmOwnerUid: params.firm.ownerUid,
    aiEnabled: parsed.data.aiEnabled,
    requireMatterConsent: parsed.data.requireMatterConsent,
    requireLawyerApproval: true,
    allowPrivateFirmContext: parsed.data.allowPrivateFirmContext,
    allowOfficialLegalSources: parsed.data.allowOfficialLegalSources,
    allowInternetSources: parsed.data.allowInternetSources,
    retentionPolicy: parsed.data.retentionPolicy,
    consentNoticeFa: parsed.data.consentNoticeFa.trim(),
    updatedByUid: params.actorUid,
    staffAccessUids,
    updatedAt: nowTs,
  };

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const livePolicy = await tx.getOptionalScoped<AiGovernancePolicyDoc>(['aiPolicies', 'default']);
      if (livePolicy) {
        tx.updateScoped(
          ['aiPolicies', 'default'],
          {
            aiEnabled: payload.aiEnabled,
            requireMatterConsent: payload.requireMatterConsent,
            requireLawyerApproval: true,
            allowPrivateFirmContext: payload.allowPrivateFirmContext,
            allowOfficialLegalSources: payload.allowOfficialLegalSources,
            allowInternetSources: payload.allowInternetSources,
            retentionPolicy: payload.retentionPolicy,
            consentNoticeFa: payload.consentNoticeFa,
            updatedByUid: payload.updatedByUid,
            staffAccessUids: payload.staffAccessUids,
          },
          { allowedKeys: AI_POLICY_MUTABLE_KEYS },
        );
      } else {
        tx.setScoped(['aiPolicies', 'default'], payload);
      }

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        actorUid: params.actorUid,
        action: 'AI_GOVERNANCE_UPDATED',
        resourceType: 'AI_POLICY',
        resourceId: 'default',
        outcome: 'SUCCESS',
        summary: `به‌روزرسانی سیاست دستیار هوش مصنوعی (${payload.aiEnabled ? 'فعال' : 'غیرفعال'})`,
        createdAt: nowTs,
      });
    },
    `firms/${params.firm.firmId}/aiPolicies/default`,
  );
}

interface AssistantApiResponse {
  modelName: string;
  answerFa: string;
  citations: AiCitationItem[];
  riskCaveatsFa: string[];
  recommendedNextStepsFa: string[];
  needsHumanReview: true;
  sanitizedSnippetsCount: number;
}

export async function runAndSaveAiAssistantTurn(params: {
  firm: FirmDoc;
  memberships: readonly FirmMembershipDoc[];
  policy: AiGovernancePolicyDoc;
  actorUid: string;
  actorName: string;
  actorRoles: readonly string[];
  existingSession: AiAssistantSessionDoc | null;
  matter: MatterDoc | null;
  taskMode: AiTaskMode;
  prompt: string;
  enabledSources: AiSourceCategory[];
  consentAcknowledged: boolean;
  contextSnippets: AiContextSnippet[];
  repo?: FirmRepository;
  fetchImpl?: typeof fetch;
}): Promise<{ sessionId: string; messageId: string }> {
  if (!hasPermission(params.actorRoles, 'ai.assistant.use')) {
    throw new Error('نقش فعلی شما مجوز استفاده از دستیار هوشمند حقوقی را ندارد.');
  }

  if (!params.policy.aiEnabled) {
    throw new Error('استفاده از دستیار هوش مصنوعی در تنظیمات حاکمیتی این موسسه غیرفعال شده است.');
  }

  const allowedSources = params.enabledSources.filter((src) => {
    if (src === 'PRIVATE_FIRM') return params.policy.allowPrivateFirmContext;
    if (src === 'OFFICIAL_LEGAL') return params.policy.allowOfficialLegalSources;
    return params.policy.allowInternetSources;
  });

  if (allowedSources.length === 0) {
    throw new Error('هیچ‌یک از منابع انتخاب‌شده بر اساس سیاست حاکمیتی موسسه مجاز نیستند.');
  }

  const filteredContextSnippets = params.contextSnippets
    .filter(
      (snippet) =>
        snippet.sourceType === 'KNOWLEDGE_RAG' || allowedSources.includes('PRIVATE_FIRM'),
    )
    .slice(0, 6);

  const reqValidation = aiAssistantRequestSchema.safeParse({
    firmId: params.firm.firmId,
    taskMode: params.taskMode,
    prompt: params.prompt,
    enabledSources: allowedSources,
    consentAcknowledged: params.consentAcknowledged,
    matterId: params.matter?.matterId,
    matterTitle: params.matter?.title,
    matterInternalRef: params.matter?.internalRef,
    contextSnippets: filteredContextSnippets,
  });

  if (!reqValidation.success) {
    throw new Error(reqValidation.error.issues[0]?.message ?? 'ورودی درخواست دستیار هوشمند معتبر نیست.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('نشست کاربری فعال نیست. لطفاً مجدداً وارد شوید.');
  }

  const repo = params.repo ?? defaultFirmRepository;
  const fetchImpl = params.fetchImpl ?? fetch;
  const firmCtx: FirmScopeContext = {
    firmId: params.firm.firmId,
    ownerUid: params.firm.ownerUid,
    actorUid: params.actorUid,
  };
  assertFirmScopeContext(firmCtx);
  if (params.existingSession) {
    assertValidResourceId(params.existingSession.sessionId, 'شناسه نشست هوش مصنوعی');
  }

  const idToken = await currentUser.getIdToken();
  const response = await fetchApiWithTimeout(
    fetchImpl,
    '/api/v1/ai/assistant',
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
    | (AssistantApiResponse & { error?: undefined })
    | { error?: { code?: string; message?: string } }
    | null;

  if (!response.ok || !payload || ('error' in payload && payload.error)) {
    const errMsg =
      (payload && 'error' in payload ? payload.error?.message : undefined) ??
      'ارتباط با سرویس دستیار هوشمند برقرار نشد.';
    throw new Error(errMsg);
  }

  const assistantData = payload as AssistantApiResponse;
  const sessionId = params.existingSession?.sessionId ?? generateId('ais');
  const messageId = generateId('aim');
  const logId = generateId('ail');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(params.firm, params.memberships, params.actorUid);

  const sessionTitleRaw = params.matter
    ? `${AI_TASK_MODE_LABELS_FA[params.taskMode]} · ${params.matter.internalRef}`
    : reqValidation.data.prompt.slice(0, 64);
  const sessionTitle = sessionTitleRaw.trim().length >= 3 ? sessionTitleRaw.trim() : 'نشست دستیار حقوقی';
  const nowTs = repo.adapter.serverTimestamp();

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      if (params.existingSession) {
        const liveSession = await tx.getScoped<AiAssistantSessionDoc>(['aiSessions', sessionId]);
        tx.updateScoped(
          ['aiSessions', sessionId],
          {
            enabledSources: allowedSources,
            lastModelName: assistantData.modelName,
            messageCount: liveSession.messageCount + 1,
            staffAccessUids,
          },
          { allowedKeys: AI_SESSION_MUTABLE_KEYS },
        );
      } else {
        const newSessionDoc: Record<string, unknown> = {
          sessionId,
          firmId: params.firm.firmId,
          firmOwnerUid: params.firm.ownerUid,
          title: sessionTitle.slice(0, 140),
          taskMode: params.taskMode,
          enabledSources: allowedSources,
          consentAcknowledged: true,
          lastModelName: assistantData.modelName,
          messageCount: 1,
          staffAccessUids,
          createdByUid: params.actorUid,
          createdByName: params.actorName.trim(),
          createdAt: nowTs,
          updatedAt: nowTs,
        };
        if (params.matter) {
          newSessionDoc.matterId = params.matter.matterId;
          newSessionDoc.matterInternalRef = params.matter.internalRef;
          newSessionDoc.matterTitle = params.matter.title;
        }
        tx.setScoped(['aiSessions', sessionId], newSessionDoc);
      }

      tx.setScoped(['aiSessions', sessionId, 'messages', messageId], {
        messageId,
        sessionId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        senderType: 'ASSISTANT',
        authorUid: params.actorUid,
        authorName: params.actorName.trim(),
        taskMode: params.taskMode,
        enabledSources: allowedSources,
        promptText: reqValidation.data.prompt,
        answerText: assistantData.answerFa,
        citations: assistantData.citations,
        riskCaveats: assistantData.riskCaveatsFa,
        recommendedNextSteps: assistantData.recommendedNextStepsFa,
        modelName: assistantData.modelName,
        needsHumanReview: true,
        reviewStatus: 'PENDING_LAWYER_REVIEW',
        staffAccessUids,
        createdByUid: params.actorUid,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      const usageLogPayload: Record<string, unknown> = {
        logId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        sessionId,
        messageId,
        taskMode: params.taskMode,
        enabledSources: allowedSources,
        modelName: assistantData.modelName,
        consentAcknowledged: true,
        contextItemCount: assistantData.sanitizedSnippetsCount,
        promptCharCount: reqValidation.data.prompt.length,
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
      tx.setScoped(['aiUsageLogs', logId], usageLogPayload);

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        actorUid: params.actorUid,
        action: 'AI_ASSISTANT_QUERIED',
        resourceType: 'AI_SESSION',
        resourceId: sessionId,
        outcome: 'SUCCESS',
        summary: `اجرای دستیار هوشمند (${AI_TASK_MODE_LABELS_FA[params.taskMode]}) توسط ${params.actorName} — در انتظار تایید وکیل`,
        createdAt: nowTs,
      });
    },
    `firms/${params.firm.firmId}/aiSessions/${sessionId}`,
  );

  return { sessionId, messageId };
}

export async function reviewAiAssistantMessage(params: {
  firm: FirmDoc;
  actorUid: string;
  actorName: string;
  actorRoles: readonly string[];
  message: AiAssistantMessageDoc;
  reviewStatus: 'APPROVED' | 'NEEDS_REVISION' | 'REJECTED';
  reviewNote?: string;
  repo?: FirmRepository;
}): Promise<void> {
  if (!hasPermission(params.actorRoles, 'ai.draft.approve')) {
    throw new Error('تنها مالک موسسه، وکیل ارشد یا وکیل پایه یک مجاز به تایید یا رد خروجی هوش مصنوعی است.');
  }

  const parsed = reviewAiMessageSchema.safeParse({
    reviewStatus: params.reviewStatus,
    reviewNote: params.reviewNote,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'اطلاعات بررسی وکیل نامعتبر است.');
  }

  const repo = params.repo ?? defaultFirmRepository;
  const firmCtx: FirmScopeContext = {
    firmId: params.firm.firmId,
    ownerUid: params.firm.ownerUid,
    actorUid: params.actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(params.message.sessionId, 'شناسه نشست');
  assertValidResourceId(params.message.messageId, 'شناسه پیام');

  const auditId = generateId('aud');
  const nowTs = repo.adapter.serverTimestamp();

  const updatePayload: Record<string, unknown> = {
    reviewStatus: parsed.data.reviewStatus,
    reviewedByUid: params.actorUid,
    reviewedByName: params.actorName.trim(),
    reviewedAt: nowTs,
  };
  if (parsed.data.reviewNote?.trim()) {
    updatePayload.reviewNote = parsed.data.reviewNote.trim();
  }

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      await tx.getScoped<AiAssistantMessageDoc>([
        'aiSessions',
        params.message.sessionId,
        'messages',
        params.message.messageId,
      ]);
      tx.updateScoped(
        ['aiSessions', params.message.sessionId, 'messages', params.message.messageId],
        updatePayload,
        { allowedKeys: AI_MESSAGE_REVIEW_KEYS },
      );
      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        actorUid: params.actorUid,
        action: 'AI_OUTPUT_REVIEWED',
        resourceType: 'AI_MESSAGE',
        resourceId: params.message.messageId,
        outcome: 'SUCCESS',
        summary: `ثبت نظر وکیل (${parsed.data.reviewStatus}) روی خروجی هوش مصنوعی نشست ${params.message.sessionId}`,
        createdAt: nowTs,
      });
    },
    `firms/${params.firm.firmId}/aiSessions/${params.message.sessionId}/messages/${params.message.messageId}`,
  );
}
