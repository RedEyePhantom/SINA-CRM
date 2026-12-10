import {
  doc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import type { AiSourceCategory } from '../../../shared/ai/aiTypes.ts';
import {
  ingestKnowledgeSourceSchema,
  isUnverifiedKnowledgeStatus,
  rankKnowledgeChunks,
  verifyKnowledgeSourceSchema,
  type KnowledgeChunk,
  type KnowledgeSource,
  type KnowledgeSourceType,
  type KnowledgeVerificationStatus,
  type RankedKnowledgeHit,
} from '../../../shared/rag/ragTypes.ts';
import { auth, db } from '../../lib/firebase.ts';
import { handleFirestoreError, OperationType } from '../../lib/firestoreErrors.ts';
import { buildStaffAccessUids } from '../crm/crmService.ts';
import type { FirmDoc, FirmMembershipDoc } from '../identity/identityService.ts';
import type { MatterDoc } from '../matters/matterService.ts';

export interface KnowledgeSourceDoc extends KnowledgeSource {
  verifiedAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface KnowledgeChunkDoc extends KnowledgeChunk {
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

interface RagEmbedApiResponse {
  modelName: string;
  dimensions: number;
  charCount: number;
  chunks: Array<{
    chunkIndex: number;
    textContent: string;
    normalizedKeywords: string[];
    tokenEstimate: number;
    embeddingVector: number[];
  }>;
}

interface RagQueryEmbedApiResponse {
  modelName: string;
  dimensions: number;
  embeddingVector: number[];
}

function generateId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${raw}`;
}

export async function ingestKnowledgeSource(params: {
  firm: FirmDoc;
  memberships: readonly FirmMembershipDoc[];
  actorUid: string;
  actorName: string;
  actorRoles: readonly string[];
  matter: MatterDoc | null;
  linkedDocumentId?: string;
  input: {
    title: string;
    sourceType: KnowledgeSourceType;
    sourceCategory: AiSourceCategory;
    verificationStatus: KnowledgeVerificationStatus;
    citationRef?: string;
    matterId?: string;
    rawText: string;
  };
}): Promise<{ sourceId: string; chunkCount: number; modelName: string }> {
  if (!hasPermission(params.actorRoles, 'ai.knowledge.write')) {
    throw new Error('نقش فعلی شما مجوز افزودن منبع به پایگاه دانش حقوقی را ندارد.');
  }

  const parsed = ingestKnowledgeSourceSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'اطلاعات منبع پایگاه دانش معتبر نیست.');
  }

  const canVerify = hasPermission(params.actorRoles, 'ai.knowledge.verify');
  const effectiveVerificationStatus: KnowledgeVerificationStatus =
    canVerify || isUnverifiedKnowledgeStatus(parsed.data.verificationStatus)
      ? parsed.data.verificationStatus
      : 'PENDING_VERIFICATION';

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('نشست کاربری فعال نیست. لطفاً مجدداً وارد شوید.');
  }

  const idToken = await currentUser.getIdToken();
  const response = await fetch('/api/v1/rag/embed', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      firmId: params.firm.firmId,
      ...(params.matter?.matterId ? { matterId: params.matter.matterId } : {}),
      title: parsed.data.title,
      rawText: parsed.data.rawText,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | (RagEmbedApiResponse & { error?: undefined })
    | { error?: { code?: string; message?: string } }
    | null;

  if (!response.ok || !payload || ('error' in payload && payload.error)) {
    const errMsg =
      (payload && 'error' in payload ? payload.error?.message : undefined) ??
      'تولید بردارهای معنایی پایگاه دانش در سرور انجام نشد.';
    throw new Error(errMsg);
  }

  const embedData = payload as RagEmbedApiResponse;
  if (!Array.isArray(embedData.chunks) || embedData.chunks.length === 0) {
    throw new Error('هیچ قطعه قابل نمایه‌سازی از متن دریافتی تولید نشد.');
  }

  const sourceId = generateId('ksrc');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(params.firm, params.memberships, params.actorUid);
  const nowServer = serverTimestamp();

  const sourcePayload: Record<string, unknown> = {
    sourceId,
    firmId: params.firm.firmId,
    firmOwnerUid: params.firm.ownerUid,
    title: parsed.data.title.trim(),
    sourceType: parsed.data.sourceType,
    sourceCategory: parsed.data.sourceCategory,
    verificationStatus: effectiveVerificationStatus,
    chunkCount: embedData.chunks.length,
    charCount: embedData.charCount,
    embeddingModel: embedData.modelName,
    embeddingDimensions: embedData.dimensions,
    isActive: true,
    staffAccessUids,
    createdByUid: params.actorUid,
    createdByName: params.actorName.trim(),
    createdAt: nowServer,
    updatedAt: nowServer,
  };

  if (parsed.data.citationRef?.trim()) {
    sourcePayload.citationRef = parsed.data.citationRef.trim();
  }
  if (params.matter) {
    sourcePayload.matterId = params.matter.matterId;
    sourcePayload.matterInternalRef = params.matter.internalRef;
    sourcePayload.matterTitle = params.matter.title;
  }
  if (params.linkedDocumentId) {
    sourcePayload.linkedDocumentId = params.linkedDocumentId;
  }
  if (!isUnverifiedKnowledgeStatus(effectiveVerificationStatus)) {
    sourcePayload.verifiedByUid = params.actorUid;
    sourcePayload.verifiedByName = params.actorName.trim();
    sourcePayload.verifiedAt = nowServer;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'firms', params.firm.firmId, 'knowledgeSources', sourceId), sourcePayload);

  for (const slice of embedData.chunks) {
    const chunkId = `${sourceId}_c${slice.chunkIndex}`;
    const chunkPayload: Record<string, unknown> = {
      chunkId,
      sourceId,
      firmId: params.firm.firmId,
      firmOwnerUid: params.firm.ownerUid,
      chunkIndex: slice.chunkIndex,
      sourceTitle: parsed.data.title.trim(),
      sourceType: parsed.data.sourceType,
      sourceCategory: parsed.data.sourceCategory,
      verificationStatus: effectiveVerificationStatus,
      textContent: slice.textContent,
      normalizedKeywords: slice.normalizedKeywords,
      tokenEstimate: slice.tokenEstimate,
      embeddingModel: embedData.modelName,
      embeddingDimensions: slice.embeddingVector.length,
      embeddingVector: slice.embeddingVector,
      isActive: true,
      staffAccessUids,
      createdByUid: params.actorUid,
      createdAt: nowServer,
      updatedAt: nowServer,
    };

    if (parsed.data.citationRef?.trim()) {
      chunkPayload.citationRef = parsed.data.citationRef.trim();
    }
    if (params.matter) {
      chunkPayload.matterId = params.matter.matterId;
      chunkPayload.matterInternalRef = params.matter.internalRef;
    }

    batch.set(doc(db, 'firms', params.firm.firmId, 'knowledgeChunks', chunkId), chunkPayload);
  }

  batch.set(doc(db, 'firms', params.firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: params.firm.firmId,
    firmOwnerUid: params.firm.ownerUid,
    actorUid: params.actorUid,
    action: 'KNOWLEDGE_SOURCE_INGESTED',
    resourceType: 'KNOWLEDGE_SOURCE',
    resourceId: sourceId,
    outcome: 'SUCCESS',
    summary: `ثبت منبع حقوقی «${parsed.data.title.trim().slice(0, 60)}» (${embedData.chunks.length} قطعه · ${effectiveVerificationStatus})`,
    createdAt: nowServer,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `firms/${params.firm.firmId}/knowledgeSources/${sourceId}`);
  }

  return {
    sourceId,
    chunkCount: embedData.chunks.length,
    modelName: embedData.modelName,
  };
}

export async function verifyKnowledgeSourceAndChunks(params: {
  firm: FirmDoc;
  memberships: readonly FirmMembershipDoc[];
  actorUid: string;
  actorName: string;
  actorRoles: readonly string[];
  source: KnowledgeSourceDoc;
  sourceChunks: readonly KnowledgeChunkDoc[];
  verificationStatus: KnowledgeVerificationStatus;
  isActive: boolean;
}): Promise<void> {
  if (!hasPermission(params.actorRoles, 'ai.knowledge.verify')) {
    throw new Error('تنها مالک، مدیر موسسه یا وکیل مسئول مجاز به تایید یا تغییر وضعیت منابع پایگاه دانش است.');
  }

  const parsed = verifyKnowledgeSourceSchema.safeParse({
    verificationStatus: params.verificationStatus,
    isActive: params.isActive,
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'اطلاعات تایید منبع نامعتبر است.');
  }

  const staffAccessUids = buildStaffAccessUids(params.firm, params.memberships, params.actorUid);
  const auditId = generateId('aud');
  const nowServer = serverTimestamp();

  const batch = writeBatch(db);
  batch.update(doc(db, 'firms', params.firm.firmId, 'knowledgeSources', params.source.sourceId), {
    verificationStatus: parsed.data.verificationStatus,
    isActive: parsed.data.isActive,
    verifiedByUid: params.actorUid,
    verifiedByName: params.actorName.trim(),
    verifiedAt: nowServer,
    staffAccessUids,
    updatedAt: nowServer,
  });

  for (const chunk of params.sourceChunks) {
    batch.update(doc(db, 'firms', params.firm.firmId, 'knowledgeChunks', chunk.chunkId), {
      verificationStatus: parsed.data.verificationStatus,
      isActive: parsed.data.isActive,
      staffAccessUids,
      updatedAt: nowServer,
    });
  }

  batch.set(doc(db, 'firms', params.firm.firmId, 'auditLogs', auditId), {
    logId: auditId,
    firmId: params.firm.firmId,
    firmOwnerUid: params.firm.ownerUid,
    actorUid: params.actorUid,
    action: 'KNOWLEDGE_SOURCE_VERIFIED',
    resourceType: 'KNOWLEDGE_SOURCE',
    resourceId: params.source.sourceId,
    outcome: 'SUCCESS',
    summary: `به‌روزرسانی وضعیت اعتبار منبع «${params.source.title.slice(0, 60)}» به ${parsed.data.verificationStatus} (${parsed.data.isActive ? 'فعال' : 'غیرفعال'})`,
    createdAt: nowServer,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `firms/${params.firm.firmId}/knowledgeSources/${params.source.sourceId}`,
    );
  }
}

export async function retrieveGroundedRagHits(params: {
  firmId: string;
  chunks: readonly KnowledgeChunkDoc[];
  queryText: string;
  allowedSources: readonly AiSourceCategory[];
  activeMatterId?: string | null;
  restrictToMatter?: boolean;
  topK?: number;
}): Promise<{ hits: RankedKnowledgeHit[]; embeddingModel: string | null }> {
  const allowedSet = new Set<AiSourceCategory>(params.allowedSources);
  const eligible = params.chunks.filter((chunk) => {
    if (!chunk.isActive) return false;
    if (!allowedSet.has(chunk.sourceCategory)) return false;
    if (chunk.matterId && params.activeMatterId && chunk.matterId !== params.activeMatterId) return false;
    if (params.restrictToMatter && params.activeMatterId && !chunk.matterId && chunk.sourceCategory === 'PRIVATE_FIRM') {
      return false;
    }
    return true;
  });

  if (eligible.length === 0) {
    return { hits: [], embeddingModel: null };
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('نشست کاربری برای جستجوی معنایی فعال نیست.');
  }

  const idToken = await currentUser.getIdToken();
  const response = await fetch('/api/v1/rag/query-embed', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      firmId: params.firmId,
      ...(params.activeMatterId ? { activeMatterId: params.activeMatterId } : {}),
      queryText: params.queryText.slice(0, 2000),
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | (RagQueryEmbedApiResponse & { error?: undefined })
    | { error?: { code?: string; message?: string } }
    | null;

  if (!response.ok || !payload || ('error' in payload && payload.error)) {
    const errMsg =
      (payload && 'error' in payload ? payload.error?.message : undefined) ??
      'تولید بردار جستجوی معنایی پایگاه دانش ناموفق بود.';
    throw new Error(errMsg);
  }

  const queryData = payload as RagQueryEmbedApiResponse;
  const hits = rankKnowledgeChunks({
    chunks: eligible,
    queryText: params.queryText,
    queryVector: queryData.embeddingVector,
    allowedSources: params.allowedSources,
    activeMatterId: params.activeMatterId,
    restrictToMatter: params.restrictToMatter,
    topK: params.topK ?? 3,
  });

  return {
    hits,
    embeddingModel: queryData.modelName,
  };
}
