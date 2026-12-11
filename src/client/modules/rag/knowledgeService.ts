import type { Timestamp } from 'firebase/firestore';
import { hasPermission } from '../../../shared/auth/roles.ts';
import type { AiSourceCategory } from '../../../shared/ai/aiTypes.ts';
import {
  ingestKnowledgeSourceSchema,
  isUnverifiedKnowledgeStatus,
  normalizePersianForSearch,
  rankKnowledgeChunks,
  verifyKnowledgeSourceSchema,
  type KnowledgeChunk,
  type KnowledgeSource,
  type KnowledgeSourceType,
  type KnowledgeVerificationStatus,
  type RankedKnowledgeHit,
} from '../../../shared/rag/ragTypes.ts';
import { fetchApiWithTimeout } from '../../lib/apiClient.ts';
import { auth } from '../../lib/firebase.ts';
import {
  assertFirmScopeContext,
  assertValidResourceId,
  ClientRepositoryError,
  defaultFirmRepository,
  type FirmRepository,
  type FirmScopeContext,
} from '../../lib/firestoreRepository.ts';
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

const KNOWLEDGE_SOURCE_VERIFY_KEYS = new Set<string>([
  'verificationStatus',
  'isActive',
  'verifiedByUid',
  'verifiedByName',
  'verifiedAt',
  'staffAccessUids',
]);

const KNOWLEDGE_CHUNK_VERIFY_KEYS = new Set<string>([
  'verificationStatus',
  'isActive',
  'staffAccessUids',
]);

const MAX_RAG_QUERY_CACHE_ENTRIES = 64;
const RAG_QUERY_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_INGEST_DEDUP_ENTRIES = 128;

interface CachedQueryEmbeddingEntry {
  firmId: string;
  modelName: string;
  embeddingVector: number[];
  expiresAtMs: number;
}

interface IngestDedupEntry {
  firmId: string;
  digestHex: string;
  sourceId: string;
  chunkCount: number;
  modelName: string;
}

const ragQueryEmbeddingCache = new Map<string, CachedQueryEmbeddingEntry>();
const ragIngestDedupRegistry = new Map<string, IngestDedupEntry>();

export function clearRagCaches(firmId?: string): void {
  if (!firmId) {
    ragQueryEmbeddingCache.clear();
    ragIngestDedupRegistry.clear();
    return;
  }
  for (const [key, entry] of ragQueryEmbeddingCache.entries()) {
    if (entry.firmId === firmId) {
      ragQueryEmbeddingCache.delete(key);
    }
  }
  for (const [key, entry] of ragIngestDedupRegistry.entries()) {
    if (entry.firmId === firmId) {
      ragIngestDedupRegistry.delete(key);
    }
  }
}

export function getRagCacheStats(): {
  queryCacheSize: number;
  ingestRegistrySize: number;
} {
  return {
    queryCacheSize: ragQueryEmbeddingCache.size,
    ingestRegistrySize: ragIngestDedupRegistry.size,
  };
}

function buildQueryEmbeddingCacheKey(
  firmId: string,
  activeMatterId: string | null | undefined,
  queryText: string,
): string {
  const normalizedQuery = normalizePersianForSearch(queryText.slice(0, 2000));
  return `${firmId}::${activeMatterId ?? '*'}::${normalizedQuery}`;
}

async function computeKnowledgeDigestHex(canonicalInput: string): Promise<string> {
  const encoded = new TextEncoder().encode(canonicalInput);
  const hashBuf = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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
  existingSources?: readonly KnowledgeSourceDoc[];
  forceReingest?: boolean;
  input: {
    title: string;
    sourceType: KnowledgeSourceType;
    sourceCategory: AiSourceCategory;
    verificationStatus: KnowledgeVerificationStatus;
    citationRef?: string;
    matterId?: string;
    rawText: string;
  };
  repo?: FirmRepository;
  fetchImpl?: typeof fetch;
  idTokenProvider?: () => Promise<string>;
}): Promise<{ sourceId: string; chunkCount: number; modelName: string; deduplicated?: boolean }> {
  const repo = params.repo ?? defaultFirmRepository;
  const fetchImpl = params.fetchImpl ?? fetch;
  const firmCtx: FirmScopeContext = {
    firmId: params.firm.firmId,
    ownerUid: params.firm.ownerUid,
    actorUid: params.actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(params.actorUid, 'شناسه کاربر');

  if (params.matter) {
    assertValidResourceId(params.matter.matterId, 'شناسه پرونده');
    if (params.matter.firmId !== params.firm.firmId) {
      throw new ClientRepositoryError('TENANT_ISOLATION_VIOLATION', 'پرونده متعلق به این موسسه نیست.');
    }
  }
  if (params.linkedDocumentId) {
    assertValidResourceId(params.linkedDocumentId, 'شناسه سند');
  }

  if (!hasPermission(params.actorRoles, 'ai.knowledge.write')) {
    throw new Error('نقش فعلی شما مجوز افزودن منبع به پایگاه دانش حقوقی را ندارد.');
  }

  const parsed = ingestKnowledgeSourceSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'اطلاعات منبع پایگاه دانش معتبر نیست.');
  }

  const canonicalDigest = await computeKnowledgeDigestHex(
    [
      params.firm.firmId,
      params.matter?.matterId ?? '',
      parsed.data.sourceType,
      parsed.data.sourceCategory,
      normalizePersianForSearch(parsed.data.title),
      normalizePersianForSearch(parsed.data.rawText),
    ].join('\u0000'),
  );
  const dedupKey = `${params.firm.firmId}::${canonicalDigest}`;

  if (!params.forceReingest) {
    const existingEntry = ragIngestDedupRegistry.get(dedupKey);
    if (existingEntry && existingEntry.firmId === params.firm.firmId) {
      const stillActiveInCallerSources =
        !params.existingSources ||
        params.existingSources.some(
          (src) =>
            src.firmId === params.firm.firmId &&
            src.sourceId === existingEntry.sourceId &&
            src.isActive,
        );
      if (stillActiveInCallerSources) {
        return {
          sourceId: existingEntry.sourceId,
          chunkCount: existingEntry.chunkCount,
          modelName: existingEntry.modelName,
          deduplicated: true,
        };
      }
      ragIngestDedupRegistry.delete(dedupKey);
    }
  }

  const canVerify = hasPermission(params.actorRoles, 'ai.knowledge.verify');
  const effectiveVerificationStatus: KnowledgeVerificationStatus =
    canVerify || isUnverifiedKnowledgeStatus(parsed.data.verificationStatus)
      ? parsed.data.verificationStatus
      : 'PENDING_VERIFICATION';

  let idToken: string;
  if (params.idTokenProvider) {
    idToken = await params.idTokenProvider();
  } else {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('نشست کاربری فعال نیست. لطفاً مجدداً وارد شوید.');
    }
    idToken = await currentUser.getIdToken();
  }
  const response = await fetchApiWithTimeout(
    fetchImpl,
    '/api/v1/rag/embed',
    {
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
    },
    { timeoutMs: 45_000, retryOnGetOnly: true, maxGetRetries: 0 },
  );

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
  if (embedData.chunks.length > 25) {
    throw new ClientRepositoryError(
      'VALIDATION_FAILED',
      'تعداد قطعات دانش بیش از سقف مجاز (۲۵ قطعه) است.',
    );
  }

  const sourceId = generateId('ksrc');
  const auditId = generateId('aud');
  const staffAccessUids = buildStaffAccessUids(params.firm, params.memberships, params.actorUid);
  const nowServer = repo.adapter.serverTimestamp();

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

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      tx.setScoped(['knowledgeSources', sourceId], sourcePayload);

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

        tx.setScoped(['knowledgeChunks', chunkId], chunkPayload);
      }

      tx.setScoped(['auditLogs', auditId], {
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
    },
    `firms/${params.firm.firmId}/knowledgeSources/${sourceId}`,
  );

  if (ragIngestDedupRegistry.size >= MAX_INGEST_DEDUP_ENTRIES) {
    const oldestKey = ragIngestDedupRegistry.keys().next().value;
    if (oldestKey !== undefined) {
      ragIngestDedupRegistry.delete(oldestKey);
    }
  }
  ragIngestDedupRegistry.set(dedupKey, {
    firmId: params.firm.firmId,
    digestHex: canonicalDigest,
    sourceId,
    chunkCount: embedData.chunks.length,
    modelName: embedData.modelName,
  });

  return {
    sourceId,
    chunkCount: embedData.chunks.length,
    modelName: embedData.modelName,
    deduplicated: false,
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
  repo?: FirmRepository;
}): Promise<void> {
  const repo = params.repo ?? defaultFirmRepository;
  const firmCtx: FirmScopeContext = {
    firmId: params.firm.firmId,
    ownerUid: params.firm.ownerUid,
    actorUid: params.actorUid,
  };
  assertFirmScopeContext(firmCtx);
  assertValidResourceId(params.actorUid, 'شناسه کاربر');
  assertValidResourceId(params.source.sourceId, 'شناسه منبع');

  for (const chunk of params.sourceChunks) {
    assertValidResourceId(chunk.chunkId, 'شناسه قطعه دانش');
    if (chunk.firmId !== params.firm.firmId || chunk.sourceId !== params.source.sourceId) {
      throw new ClientRepositoryError(
        'TENANT_ISOLATION_VIOLATION',
        'قطعه دانش متعلق به این منبع یا موسسه نیست.',
      );
    }
  }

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

  await repo.runFirmTransaction(
    firmCtx,
    async (tx) => {
      const liveSource = await tx.getScoped<KnowledgeSourceDoc>([
        'knowledgeSources',
        params.source.sourceId,
      ]);
      const nowServer = repo.adapter.serverTimestamp();

      tx.updateScoped(
        ['knowledgeSources', liveSource.sourceId],
        {
          verificationStatus: parsed.data.verificationStatus,
          isActive: parsed.data.isActive,
          verifiedByUid: params.actorUid,
          verifiedByName: params.actorName.trim(),
          verifiedAt: nowServer,
          staffAccessUids,
        },
        { allowedKeys: KNOWLEDGE_SOURCE_VERIFY_KEYS },
      );

      for (const chunk of params.sourceChunks) {
        tx.updateScoped(
          ['knowledgeChunks', chunk.chunkId],
          {
            verificationStatus: parsed.data.verificationStatus,
            isActive: parsed.data.isActive,
            staffAccessUids,
          },
          { allowedKeys: KNOWLEDGE_CHUNK_VERIFY_KEYS },
        );
      }

      tx.setScoped(['auditLogs', auditId], {
        logId: auditId,
        firmId: params.firm.firmId,
        firmOwnerUid: params.firm.ownerUid,
        actorUid: params.actorUid,
        action: 'KNOWLEDGE_SOURCE_VERIFIED',
        resourceType: 'KNOWLEDGE_SOURCE',
        resourceId: liveSource.sourceId,
        outcome: 'SUCCESS',
        summary: `به‌روزرسانی وضعیت اعتبار منبع «${liveSource.title.slice(0, 60)}» به ${parsed.data.verificationStatus} (${parsed.data.isActive ? 'فعال' : 'غیرفعال'})`,
        createdAt: nowServer,
      });
    },
    `firms/${params.firm.firmId}/knowledgeSources/${params.source.sourceId}`,
  );
}

export async function retrieveGroundedRagHits(params: {
  firmId: string;
  chunks: readonly KnowledgeChunkDoc[];
  queryText: string;
  allowedSources: readonly AiSourceCategory[];
  activeMatterId?: string | null;
  restrictToMatter?: boolean;
  topK?: number;
  fetchImpl?: typeof fetch;
  idTokenProvider?: () => Promise<string>;
}): Promise<{ hits: RankedKnowledgeHit[]; embeddingModel: string | null }> {
  assertValidResourceId(params.firmId, 'شناسه موسسه');
  if (params.activeMatterId) {
    assertValidResourceId(params.activeMatterId, 'شناسه پرونده');
  }
  const fetchImpl = params.fetchImpl ?? fetch;

  const allowedSet = new Set<AiSourceCategory>(params.allowedSources);
  const eligible = params.chunks.filter((chunk) => {
    if (chunk.firmId !== params.firmId) return false;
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

  const cacheKey = buildQueryEmbeddingCacheKey(
    params.firmId,
    params.activeMatterId,
    params.queryText,
  );
  const nowMs = Date.now();
  const cached = ragQueryEmbeddingCache.get(cacheKey);

  let queryVector: number[];
  let embeddingModel: string;

  if (cached && cached.firmId === params.firmId && cached.expiresAtMs > nowMs) {
    queryVector = cached.embeddingVector;
    embeddingModel = cached.modelName;
  } else {
    if (cached) {
      ragQueryEmbeddingCache.delete(cacheKey);
    }
    let idToken: string;
    if (params.idTokenProvider) {
      idToken = await params.idTokenProvider();
    } else {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('نشست کاربری برای جستجوی معنایی فعال نیست.');
      }
      idToken = await currentUser.getIdToken();
    }
    const response = await fetchApiWithTimeout(
      fetchImpl,
      '/api/v1/rag/query-embed',
      {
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
      },
      { timeoutMs: 45_000, retryOnGetOnly: true, maxGetRetries: 0 },
    );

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
    queryVector = queryData.embeddingVector;
    embeddingModel = queryData.modelName;

    if (ragQueryEmbeddingCache.size >= MAX_RAG_QUERY_CACHE_ENTRIES) {
      const oldestKey = ragQueryEmbeddingCache.keys().next().value;
      if (oldestKey !== undefined) {
        ragQueryEmbeddingCache.delete(oldestKey);
      }
    }
    ragQueryEmbeddingCache.set(cacheKey, {
      firmId: params.firmId,
      modelName: embeddingModel,
      embeddingVector: queryVector,
      expiresAtMs: nowMs + RAG_QUERY_CACHE_TTL_MS,
    });
  }

  const hits = rankKnowledgeChunks({
    chunks: eligible,
    queryText: params.queryText,
    queryVector,
    allowedSources: params.allowedSources,
    activeMatterId: params.activeMatterId,
    restrictToMatter: params.restrictToMatter,
    topK: params.topK ?? 3,
  });

  return {
    hits,
    embeddingModel,
  };
}
