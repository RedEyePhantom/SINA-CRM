import { z } from 'zod';
import type { LocaleMode } from '../localization/locale.ts';
import {
  AI_SOURCE_CATEGORIES,
  sanitizeUntrustedContextText,
  type AiContextSnippet,
  type AiSourceCategory,
} from '../ai/aiTypes.ts';
import { toLatinDigits } from '../localization/jalali.ts';
import { nonEmptyPersianTextSchema } from '../validation/primitives.ts';

export const KNOWLEDGE_SOURCE_TYPES = [
  'STATUTE',
  'JUDICIAL_PRECEDENT',
  'FIRM_TEMPLATE',
  'MATTER_MEMO',
  'DOCTRINE',
] as const;

export type KnowledgeSourceType = (typeof KNOWLEDGE_SOURCE_TYPES)[number];

export const KNOWLEDGE_SOURCE_TYPE_LABELS_FA: Record<KnowledgeSourceType, string> = {
  STATUTE: 'قانون و مقرره رسمی',
  JUDICIAL_PRECEDENT: 'رای وحدت رویه / رویه قضایی',
  FIRM_TEMPLATE: 'الگو و لایحه نمونه موسسه',
  MATTER_MEMO: 'یادداشت و تحلیل حقوقی پرونده',
  DOCTRINE: 'دکترین و پژوهش حقوقی',
};

export const KNOWLEDGE_SOURCE_TYPE_LABELS_EN: Record<KnowledgeSourceType, string> = {
  STATUTE: 'Statute & Official Regulation',
  JUDICIAL_PRECEDENT: 'Judicial Precedent / Appellate Ruling',
  FIRM_TEMPLATE: 'Firm Brief & Contract Template',
  MATTER_MEMO: 'Matter Legal Memorandum',
  DOCTRINE: 'Legal Doctrine & Commentary',
};

export function getKnowledgeSourceTypeLabel(type: KnowledgeSourceType, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? KNOWLEDGE_SOURCE_TYPE_LABELS_EN : KNOWLEDGE_SOURCE_TYPE_LABELS_FA)[type] ?? type;
}

export const KNOWLEDGE_VERIFICATION_STATUSES = [
  'PENDING_VERIFICATION',
  'VERIFIED_FIRM_PRECEDENT',
  'VERIFIED_OFFICIAL_STATUTE',
  'UNVERIFIED_EXTERNAL',
] as const;

export type KnowledgeVerificationStatus = (typeof KNOWLEDGE_VERIFICATION_STATUSES)[number];

export const KNOWLEDGE_VERIFICATION_LABELS_FA: Record<KnowledgeVerificationStatus, string> = {
  PENDING_VERIFICATION: 'در انتظار راستی‌آزمایی وکیل',
  VERIFIED_FIRM_PRECEDENT: 'سابقه تاییدشده موسسه',
  VERIFIED_OFFICIAL_STATUTE: 'متن رسمی تاییدشده',
  UNVERIFIED_EXTERNAL: 'منبع تاییدنشده / بیرونی',
};

export const KNOWLEDGE_VERIFICATION_LABELS_EN: Record<KnowledgeVerificationStatus, string> = {
  PENDING_VERIFICATION: 'Pending Attorney Verification',
  VERIFIED_FIRM_PRECEDENT: 'Verified Firm Precedent',
  VERIFIED_OFFICIAL_STATUTE: 'Verified Official Statute',
  UNVERIFIED_EXTERNAL: 'Unverified External Source',
};

export function getKnowledgeVerificationLabel(
  status: KnowledgeVerificationStatus,
  locale: LocaleMode = 'fa',
): string {
  return (locale === 'en' ? KNOWLEDGE_VERIFICATION_LABELS_EN : KNOWLEDGE_VERIFICATION_LABELS_FA)[status] ?? status;
}

export const MAX_KNOWLEDGE_INGEST_CHARS = 35_000;
export const MAX_KNOWLEDGE_CHUNK_CHARS = 1_400;
export const KNOWLEDGE_CHUNK_OVERLAP_CHARS = 180;
export const MAX_CHUNKS_PER_SOURCE = 25;

const PERSIAN_STOP_WORDS = new Set([
  'از',
  'به',
  'در',
  'با',
  'برای',
  'این',
  'آن',
  'که',
  'را',
  'است',
  'بود',
  'شد',
  'یا',
  'و',
  'تا',
  'بر',
  'هم',
  'هر',
  'یک',
  'می',
  'های',
  'ها',
]);

export interface KnowledgeSource {
  sourceId: string;
  firmId: string;
  firmOwnerUid: string;
  title: string;
  sourceType: KnowledgeSourceType;
  sourceCategory: AiSourceCategory;
  verificationStatus: KnowledgeVerificationStatus;
  citationRef?: string;
  matterId?: string;
  matterInternalRef?: string;
  matterTitle?: string;
  linkedDocumentId?: string;
  chunkCount: number;
  charCount: number;
  embeddingModel: string;
  embeddingDimensions: number;
  isActive: boolean;
  verifiedByUid?: string;
  verifiedByName?: string;
  verifiedAt?: unknown;
  staffAccessUids: string[];
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KnowledgeChunk {
  chunkId: string;
  sourceId: string;
  firmId: string;
  firmOwnerUid: string;
  chunkIndex: number;
  sourceTitle: string;
  sourceType: KnowledgeSourceType;
  sourceCategory: AiSourceCategory;
  verificationStatus: KnowledgeVerificationStatus;
  citationRef?: string;
  matterId?: string;
  matterInternalRef?: string;
  textContent: string;
  normalizedKeywords: string[];
  tokenEstimate: number;
  embeddingModel: string;
  embeddingDimensions: number;
  embeddingVector: number[];
  isActive: boolean;
  staffAccessUids: string[];
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChunkedKnowledgeSlice {
  chunkIndex: number;
  textContent: string;
  normalizedKeywords: string[];
  tokenEstimate: number;
}

export interface RankedKnowledgeHit {
  chunk: KnowledgeChunk;
  semanticScore: number;
  lexicalScore: number;
  combinedScore: number;
  isUnverified: boolean;
}

export const ingestKnowledgeSourceSchema = z.object({
  title: nonEmptyPersianTextSchema(3, 180),
  sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES),
  sourceCategory: z.enum(AI_SOURCE_CATEGORIES),
  verificationStatus: z.enum(KNOWLEDGE_VERIFICATION_STATUSES),
  citationRef: z.string().trim().max(180).optional(),
  matterId: z.string().trim().max(128).optional(),
  rawText: nonEmptyPersianTextSchema(20, MAX_KNOWLEDGE_INGEST_CHARS),
});

export const verifyKnowledgeSourceSchema = z.object({
  verificationStatus: z.enum(KNOWLEDGE_VERIFICATION_STATUSES),
  isActive: z.boolean(),
});

export const ragEmbedRequestSchema = z.object({
  firmId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{3,128}$/, 'شناسه موسسه نامعتبر است.'),
  matterId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/, 'شناسه پرونده نامعتبر است.')
    .optional(),
  sourceId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/, 'شناسه منبع دانش نامعتبر است.')
    .optional(),
  title: nonEmptyPersianTextSchema(3, 180),
  rawText: nonEmptyPersianTextSchema(20, MAX_KNOWLEDGE_INGEST_CHARS),
});

export const ragQueryEmbedRequestSchema = z.object({
  firmId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{3,128}$/, 'شناسه موسسه نامعتبر است.'),
  activeMatterId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/, 'شناسه پرونده نامعتبر است.')
    .optional(),
  queryText: nonEmptyPersianTextSchema(3, 2000),
});

export function normalizePersianForSearch(raw: string): string {
  return toLatinDigits(raw)
    .replace(/[\u064A]/g, '\u06CC') // Arabic Yeh -> Persian Yeh
    .replace(/[\u0643]/g, '\u06A9') // Arabic Kaf -> Persian Kaf
    .replace(/[\u0623\u0625]/g, '\u0627') // Alef with Hamza above/below -> Alef
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Arabic diacritics & tatweel
    .replace(/\u200C/g, ' ') // ZWNJ -> space
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function extractNormalizedKeywords(rawText: string, limit = 20): string[] {
  const normalized = normalizePersianForSearch(rawText);
  if (!normalized) return [];
  const counts = new Map<string, number>();

  for (const token of normalized.split(' ')) {
    if (token.length < 2 || PERSIAN_STOP_WORDS.has(token)) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word]) => word);
}

export function chunkKnowledgeText(
  rawText: string,
  options: { maxChunkChars?: number; overlapChars?: number; maxChunks?: number } = {},
): ChunkedKnowledgeSlice[] {
  const maxChunkChars = Math.min(Math.max(options.maxChunkChars ?? MAX_KNOWLEDGE_CHUNK_CHARS, 250), 2200);
  const overlapChars = Math.min(Math.max(options.overlapChars ?? KNOWLEDGE_CHUNK_OVERLAP_CHARS, 0), 400);
  const maxChunks = Math.min(Math.max(options.maxChunks ?? MAX_CHUNKS_PER_SOURCE, 1), MAX_CHUNKS_PER_SOURCE);

  const cleanText = sanitizeUntrustedContextText(rawText, MAX_KNOWLEDGE_INGEST_CHARS)
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleanText) return [];

  const slices: ChunkedKnowledgeSlice[] = [];
  let cursor = 0;

  while (cursor < cleanText.length && slices.length < maxChunks) {
    let end = Math.min(cursor + maxChunkChars, cleanText.length);

    if (end < cleanText.length) {
      const searchStart = Math.max(cursor + Math.floor(maxChunkChars * 0.55), cursor + 100);
      const windowText = cleanText.slice(searchStart, end);
      const paragraphIdx = windowText.lastIndexOf('\n\n');
      const sentenceIdx = Math.max(
        windowText.lastIndexOf('. '),
        windowText.lastIndexOf('.\n'),
        windowText.lastIndexOf('؛ '),
        windowText.lastIndexOf('\n'),
      );
      const spaceIdx = windowText.lastIndexOf(' ');

      if (paragraphIdx >= 0) {
        end = searchStart + paragraphIdx;
      } else if (sentenceIdx >= 0) {
        end = searchStart + sentenceIdx + 1;
      } else if (spaceIdx >= 0) {
        end = searchStart + spaceIdx;
      }
    }

    const chunkBody = cleanText.slice(cursor, end).trim();
    if (chunkBody.length > 0) {
      slices.push({
        chunkIndex: slices.length,
        textContent: chunkBody,
        normalizedKeywords: extractNormalizedKeywords(chunkBody, 20),
        tokenEstimate: Math.max(1, Math.ceil(chunkBody.length / 4)),
      });
    }

    if (end >= cleanText.length) {
      break;
    }

    const nextCursor = Math.max(cursor + 1, end - overlapChars);
    cursor = nextCursor;
  }

  return slices;
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

export function isUnverifiedKnowledgeStatus(status: KnowledgeVerificationStatus): boolean {
  return status === 'PENDING_VERIFICATION' || status === 'UNVERIFIED_EXTERNAL';
}

export function rankKnowledgeChunks(params: {
  chunks: readonly KnowledgeChunk[];
  queryText: string;
  queryVector?: readonly number[];
  allowedSources: readonly AiSourceCategory[];
  activeMatterId?: string | null;
  restrictToMatter?: boolean;
  topK?: number;
}): RankedKnowledgeHit[] {
  const allowedSet = new Set<AiSourceCategory>(params.allowedSources);
  const queryKeywords = extractNormalizedKeywords(params.queryText, 24);
  const queryVector = params.queryVector ?? [];
  const topK = Math.min(Math.max(params.topK ?? 4, 1), 6);

  const hits: RankedKnowledgeHit[] = [];

  for (const chunk of params.chunks) {
    if (!chunk.isActive) continue;
    if (!allowedSet.has(chunk.sourceCategory)) continue;

    // Permission / matter isolation boundary: when scoped to an active matter,
    // never pull private chunks belonging to a different matter.
    if (chunk.matterId && params.activeMatterId && chunk.matterId !== params.activeMatterId) {
      continue;
    }
    if (params.restrictToMatter && params.activeMatterId && !chunk.matterId && chunk.sourceCategory === 'PRIVATE_FIRM') {
      continue;
    }

    const semanticScore =
      queryVector.length > 0 && chunk.embeddingVector.length === queryVector.length
        ? cosineSimilarity(queryVector, chunk.embeddingVector)
        : 0;

    let lexicalOverlap = 0;
    if (queryKeywords.length > 0) {
      const chunkKwSet = new Set(chunk.normalizedKeywords);
      let normalizedContent: string | null = null;
      let matched = 0;
      for (const kw of queryKeywords) {
        if (chunkKwSet.has(kw)) {
          matched += 1;
          continue;
        }
        if (normalizedContent === null) {
          normalizedContent = normalizePersianForSearch(chunk.textContent);
        }
        if (normalizedContent.includes(kw)) {
          matched += 1;
        }
      }
      lexicalOverlap = matched / queryKeywords.length;
    }

    const hasSemantic = queryVector.length > 0 && chunk.embeddingVector.length === queryVector.length;
    const baseScore = hasSemantic
      ? semanticScore * 0.65 + lexicalOverlap * 0.35
      : lexicalOverlap;

    const unverified = isUnverifiedKnowledgeStatus(chunk.verificationStatus);
    const verifiedBonus = unverified ? 0 : 0.05;
    const matterBonus = params.activeMatterId && chunk.matterId === params.activeMatterId ? 0.08 : 0;

    const combinedScore = Number(Math.min(1, baseScore + verifiedBonus + matterBonus).toFixed(4));
    if (combinedScore <= 0.05 && semanticScore <= 0.1 && lexicalOverlap === 0) {
      continue;
    }

    hits.push({
      chunk,
      semanticScore: Number(semanticScore.toFixed(4)),
      lexicalScore: Number(lexicalOverlap.toFixed(4)),
      combinedScore,
      isUnverified: unverified,
    });
  }

  return hits.sort((a, b) => b.combinedScore - a.combinedScore).slice(0, topK);
}

export function buildRagContextSnippets(hits: readonly RankedKnowledgeHit[]): AiContextSnippet[] {
  return hits.map((hit) => {
    const verificationBadge = hit.isUnverified
      ? 'منبع تاییدنشده — نیازمند راستی‌آزمایی وکیل'
      : KNOWLEDGE_VERIFICATION_LABELS_FA[hit.chunk.verificationStatus];
    const refPart = hit.chunk.citationRef ? ` (${hit.chunk.citationRef})` : '';
    const label = `پایگاه دانش: ${hit.chunk.sourceTitle}${refPart} [${verificationBadge}]`;
    return {
      sourceType: 'KNOWLEDGE_RAG',
      label: sanitizeUntrustedContextText(label, 120),
      content: sanitizeUntrustedContextText(
        `قطعه شماره ${hit.chunk.chunkIndex + 1} · دسته‌بندی: ${hit.chunk.sourceCategory} · وضعیت اعتبار: ${verificationBadge}\n${hit.chunk.textContent}`,
        2600,
      ),
    };
  });
}
