import { GoogleGenAI, Type, type GenerateContentResponse } from '@google/genai';
import {
  buildIsolatedLegalPrompt,
  type AiCitationItem,
  type AiContextSnippet,
  type AiSourceCategory,
  type AiTaskMode,
} from '../../shared/ai/aiTypes.ts';
import {
  buildIsolatedDocumentAnalysisPrompt,
  buildIsolatedLegalDraftPrompt,
  MAX_DRAFT_BODY_CHARS,
  type AiAnalysisFocusMode,
  type AiClauseRiskItem,
  type AiDocumentAnalysisResult,
  type AiDocumentTimelineItem,
  type AiDraftDocumentType,
} from '../../shared/ai/draftingTypes.ts';
import type { AllowedDocumentMimeType } from '../../shared/documents/documentTypes.ts';
import {
  chunkKnowledgeText,
  type ChunkedKnowledgeSlice,
} from '../../shared/rag/ragTypes.ts';

export const OCR_MODEL_NAME = 'gemini-4-hydrogen';
export const LEGAL_ASSISTANT_MODEL_NAME = 'gemini-4-hydrogen';
export const LEGAL_EMBEDDING_MODEL_NAME = 'gemini-embedding-2';

export interface OcrExtractionInput {
  fileName: string;
  mimeType: AllowedDocumentMimeType;
  base64Data: string;
  docTitle?: string;
}

export interface OcrExtractionOutput {
  modelName: string;
  confidenceLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  summaryFa: string;
  extractedText: string;
  detectedDates: string[];
  detectedParties: string[];
}

export type OcrExtractor = (input: OcrExtractionInput) => Promise<OcrExtractionOutput>;

export interface LegalAssistantInput {
  taskMode: AiTaskMode;
  prompt: string;
  enabledSources: AiSourceCategory[];
  matterTitle?: string;
  matterInternalRef?: string;
  contextSnippets?: AiContextSnippet[];
}

export interface LegalAssistantOutput {
  modelName: string;
  answerFa: string;
  citations: AiCitationItem[];
  riskCaveatsFa: string[];
  recommendedNextStepsFa: string[];
  needsHumanReview: true;
  sanitizedSnippetsCount: number;
}

export type LegalAssistantRunner = (input: LegalAssistantInput) => Promise<LegalAssistantOutput>;

export interface RagEmbedInput {
  title: string;
  rawText: string;
}

export interface RagEmbedChunkOutput extends ChunkedKnowledgeSlice {
  embeddingVector: number[];
}

export interface RagEmbedOutput {
  modelName: string;
  dimensions: number;
  charCount: number;
  chunks: RagEmbedChunkOutput[];
}

export type RagEmbedder = (input: RagEmbedInput) => Promise<RagEmbedOutput>;

export interface RagQueryEmbedInput {
  queryText: string;
}

export interface RagQueryEmbedOutput {
  modelName: string;
  dimensions: number;
  embeddingVector: number[];
}

export type RagQueryEmbedder = (input: RagQueryEmbedInput) => Promise<RagQueryEmbedOutput>;

export interface LegalDocAnalysisInput {
  documentTitle: string;
  documentText: string;
  focusMode: AiAnalysisFocusMode;
  enabledSources: AiSourceCategory[];
  matterTitle?: string;
  matterInternalRef?: string;
  contextSnippets?: AiContextSnippet[];
}

export type LegalDocAnalysisRunner = (
  input: LegalDocAnalysisInput,
) => Promise<AiDocumentAnalysisResult>;

export interface LegalDraftInput {
  title: string;
  documentType: AiDraftDocumentType;
  instructions: string;
  enabledSources: AiSourceCategory[];
  matterTitle?: string;
  matterInternalRef?: string;
  existingDraftContent?: string;
  contextSnippets?: AiContextSnippet[];
}

export interface LegalDraftOutput {
  modelName: string;
  draftTitle: string;
  draftBodyFa: string;
  citations: AiCitationItem[];
  riskCaveatsFa: string[];
  changeSummaryFa: string;
  needsHumanReview: true;
  sanitizedSnippetsCount: number;
}

export type LegalDraftGeneratorRunner = (input: LegalDraftInput) => Promise<LegalDraftOutput>;

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error('کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات سرور تعریف نشده است.');
    (err as Error & { code?: string }).code = 'GEMINI_API_KEY_MISSING';
    throw err;
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function extractDocumentOcrWithGemini(
  input: OcrExtractionInput,
): Promise<OcrExtractionOutput> {
  const ai = createGeminiClient();

  const promptText = [
    `شما متخصص استخراج دقیق متن (OCR) و تحلیل اسناد حقوقی فارسی هستید.`,
    `نام سند: ${input.docTitle ?? input.fileName}`,
    `لطفاً کل متن قابل خواندن داخل تصویر یا فایل PDF را با حفظ امانت، دقت کامل املایی فارسی و ساختار بندها استخراج کنید.`,
    `در خروجی JSON موارد زیر را دقیق ارائه دهید:`,
    `- extractedText: متن کامل استخراج‌شده از سند بدون حذفیات یا حدس‌زدن عبارات نامشخص.`,
    `- summaryFa: خلاصه دقیق و بی‌طرفانه ۲ تا ۴ جمله‌ای از موضوع حقوقی سند به فارسی.`,
    `- detectedDates: آرایه‌ای از تاریخ‌های جلالی یا میلادی صریح موجود در متن (در صورت نبودن، آرایه خالی).`,
    `- detectedParties: آرایه‌ای از نام اشخاص، سازمان‌ها یا مراجع قضایی ذکرشده در متن (در صورت نبودن، آرایه خالی).`,
    `- confidenceLevel: یکی از مقادیر HIGH یا MEDIUM یا LOW بر اساس وضوح سند.`,
  ].join('\n');

  const contentPart =
    input.mimeType === 'text/plain'
      ? { text: Buffer.from(input.base64Data, 'base64').toString('utf8').slice(0, 200_000) }
      : {
          inlineData: {
            mimeType: input.mimeType,
            data: input.base64Data,
          },
        };

  const response: GenerateContentResponse = await ai.models.generateContent({
    model: OCR_MODEL_NAME,
    contents: {
      parts: [contentPart, { text: promptText }],
    },
    config: {
      systemInstruction:
        'تنها بر اساس محتوای واقعی سند ارسالی متن را استخراج کن. هرگز محتوایی از خودت نساز. اگر بخشی ناخوانا بود، با [ناخوانا] علامت بزن.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          extractedText: { type: Type.STRING },
          summaryFa: { type: Type.STRING },
          detectedDates: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          detectedParties: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          confidenceLevel: {
            type: Type.STRING,
            enum: ['HIGH', 'MEDIUM', 'LOW'],
          },
        },
        required: ['extractedText', 'summaryFa', 'detectedDates', 'detectedParties', 'confidenceLevel'],
      },
    },
  });

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new Error('پاسخی از سرویس استخراج متن دریافت نشد.');
  }

  const parsed = JSON.parse(rawJson) as {
    extractedText?: string;
    summaryFa?: string;
    detectedDates?: unknown[];
    detectedParties?: unknown[];
    confidenceLevel?: 'HIGH' | 'MEDIUM' | 'LOW';
  };

  const extractedText = (parsed.extractedText ?? '').trim().slice(0, 300_000);
  if (!extractedText) {
    throw new Error('متن قابل استخراجی در سند شناسایی نشد.');
  }

  return {
    modelName: OCR_MODEL_NAME,
    confidenceLevel:
      parsed.confidenceLevel === 'HIGH' ||
      parsed.confidenceLevel === 'MEDIUM' ||
      parsed.confidenceLevel === 'LOW'
        ? parsed.confidenceLevel
        : 'MEDIUM',
    summaryFa: (parsed.summaryFa ?? 'خلاصه سند در دسترس نیست.').trim().slice(0, 1200),
    extractedText,
    detectedDates: Array.isArray(parsed.detectedDates)
      ? parsed.detectedDates.map((d) => String(d)).slice(0, 50)
      : [],
    detectedParties: Array.isArray(parsed.detectedParties)
      ? parsed.detectedParties.map((p) => String(p)).slice(0, 50)
      : [],
  };
}

export async function runLegalAssistantWithGemini(
  input: LegalAssistantInput,
): Promise<LegalAssistantOutput> {
  const ai = createGeminiClient();
  const isolated = buildIsolatedLegalPrompt({
    taskMode: input.taskMode,
    prompt: input.prompt,
    enabledSources: input.enabledSources,
    matterTitle: input.matterTitle,
    matterInternalRef: input.matterInternalRef,
    contextSnippets: input.contextSnippets,
  });

  const response: GenerateContentResponse = await ai.models.generateContent({
    model: LEGAL_ASSISTANT_MODEL_NAME,
    contents: isolated.userPrompt,
    config: {
      systemInstruction: isolated.systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answerFa: { type: Type.STRING },
          citations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceCategory: {
                  type: Type.STRING,
                  enum: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL', 'INTERNET_RESEARCH'],
                },
                title: { type: Type.STRING },
                referenceNote: { type: Type.STRING },
                verifiedStatus: {
                  type: Type.STRING,
                  enum: ['GROUNDED_FIRM', 'UNVERIFIED_EXTERNAL'],
                },
              },
              required: ['sourceCategory', 'title', 'referenceNote', 'verifiedStatus'],
            },
          },
          riskCaveatsFa: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          recommendedNextStepsFa: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          needsHumanReview: { type: Type.BOOLEAN },
        },
        required: ['answerFa', 'citations', 'riskCaveatsFa', 'recommendedNextStepsFa', 'needsHumanReview'],
      },
    },
  });

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new Error('پاسخی از سرویس دستیار هوشمند حقوقی دریافت نشد.');
  }

  const parsed = JSON.parse(rawJson) as {
    answerFa?: string;
    citations?: Array<{
      sourceCategory?: string;
      title?: string;
      referenceNote?: string;
      verifiedStatus?: string;
    }>;
    riskCaveatsFa?: unknown[];
    recommendedNextStepsFa?: unknown[];
  };

  const answerFa = (parsed.answerFa ?? '').trim().slice(0, 24_000);
  if (!answerFa) {
    throw new Error('پاسخ متنی معتبری از دستیار هوشمند دریافت نشد.');
  }

  const allowedSet = new Set<AiSourceCategory>(input.enabledSources);
  const fallbackCategory = input.enabledSources[0] ?? 'OFFICIAL_LEGAL';

  const citations: AiCitationItem[] = Array.isArray(parsed.citations)
    ? parsed.citations
        .slice(0, 15)
        .map((c) => {
          const cat = (
            c.sourceCategory && allowedSet.has(c.sourceCategory as AiSourceCategory)
              ? c.sourceCategory
              : fallbackCategory
          ) as AiSourceCategory;

          const verifiedStatus: AiCitationItem['verifiedStatus'] =
            cat === 'PRIVATE_FIRM' &&
            isolated.sanitizedSnippetsCount > 0 &&
            c.verifiedStatus === 'GROUNDED_FIRM'
              ? 'GROUNDED_FIRM'
              : 'UNVERIFIED_EXTERNAL';

          return {
            sourceCategory: cat,
            title: String(c.title ?? 'منبع حقوقی').trim().slice(0, 160),
            referenceNote: String(c.referenceNote ?? 'نیازمند تطبیق توسط وکیل').trim().slice(0, 300),
            verifiedStatus,
          };
        })
        .filter((c) => c.title.length > 0)
    : [];

  const riskCaveatsFa = Array.isArray(parsed.riskCaveatsFa)
    ? parsed.riskCaveatsFa.map((r) => String(r).trim().slice(0, 300)).filter(Boolean).slice(0, 10)
    : [];

  if (riskCaveatsFa.length === 0) {
    riskCaveatsFa.push(
      'خروجی فوق توسط هوش مصنوعی تولید شده و پیش از هرگونه استناد یا ارسال برای موکل و مرجع قضایی باید توسط وکیل مسئول بازبینی و تایید شود.',
    );
  }

  const recommendedNextStepsFa = Array.isArray(parsed.recommendedNextStepsFa)
    ? parsed.recommendedNextStepsFa
        .map((s) => String(s).trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, 10)
    : [];

  return {
    modelName: LEGAL_ASSISTANT_MODEL_NAME,
    answerFa,
    citations,
    riskCaveatsFa,
    recommendedNextStepsFa,
    needsHumanReview: true,
    sanitizedSnippetsCount: isolated.sanitizedSnippetsCount,
  };
}

export async function embedKnowledgeTextWithGemini(
  input: RagEmbedInput,
): Promise<RagEmbedOutput> {
  const ai = createGeminiClient();
  const slices = chunkKnowledgeText(input.rawText);
  if (slices.length === 0) {
    throw new Error('متن معتبری برای قطعه‌بندی و نمایه‌سازی یافت نشد.');
  }

  const response = await ai.models.embedContent({
    model: LEGAL_EMBEDDING_MODEL_NAME,
    contents: slices.map((slice) => `${input.title.trim()}\n\n${slice.textContent}`),
  });

  const embeddings = response.embeddings ?? [];
  if (embeddings.length !== slices.length) {
    throw new Error('تعداد بردارهای بازگشتی از سرویس embedding با قطعات متن همخوانی ندارد.');
  }

  const chunks: RagEmbedChunkOutput[] = slices.map((slice, idx) => {
    const rawValues = embeddings[idx]?.values ?? [];
    const embeddingVector = rawValues
      .filter((val) => typeof val === 'number' && Number.isFinite(val))
      .slice(0, 4096);

    if (embeddingVector.length === 0) {
      throw new Error(`بردار معنایی معتبری برای قطعه ${idx + 1} تولید نشد.`);
    }

    return {
      ...slice,
      embeddingVector,
    };
  });

  const dimensions = chunks[0]?.embeddingVector.length ?? 0;
  return {
    modelName: LEGAL_EMBEDDING_MODEL_NAME,
    dimensions,
    charCount: input.rawText.trim().length,
    chunks,
  };
}

export async function embedRagQueryWithGemini(
  input: RagQueryEmbedInput,
): Promise<RagQueryEmbedOutput> {
  const ai = createGeminiClient();
  const response = await ai.models.embedContent({
    model: LEGAL_EMBEDDING_MODEL_NAME,
    contents: [input.queryText.trim()],
  });

  const rawValues = response.embeddings?.[0]?.values ?? [];
  const embeddingVector = rawValues
    .filter((val) => typeof val === 'number' && Number.isFinite(val))
    .slice(0, 4096);

  if (embeddingVector.length === 0) {
    throw new Error('تولید بردار معنایی برای پرسش حقوقی ناموفق بود.');
  }

  return {
    modelName: LEGAL_EMBEDDING_MODEL_NAME,
    dimensions: embeddingVector.length,
    embeddingVector,
  };
}

function normalizeCitations(
  rawCitations: unknown,
  enabledSources: AiSourceCategory[],
  hasContextSnippets: boolean,
): AiCitationItem[] {
  const allowedSet = new Set<AiSourceCategory>(enabledSources);
  const fallbackCategory = enabledSources[0] ?? 'OFFICIAL_LEGAL';

  if (!Array.isArray(rawCitations)) return [];

  return rawCitations
    .slice(0, 15)
    .map((item) => {
      const c = item as {
        sourceCategory?: string;
        title?: string;
        referenceNote?: string;
        verifiedStatus?: string;
      };
      const cat = (
        c.sourceCategory && allowedSet.has(c.sourceCategory as AiSourceCategory)
          ? c.sourceCategory
          : fallbackCategory
      ) as AiSourceCategory;

      const verifiedStatus: AiCitationItem['verifiedStatus'] =
        cat === 'PRIVATE_FIRM' && hasContextSnippets && c.verifiedStatus === 'GROUNDED_FIRM'
          ? 'GROUNDED_FIRM'
          : 'UNVERIFIED_EXTERNAL';

      return {
        sourceCategory: cat,
        title: String(c.title ?? 'منبع حقوقی').trim().slice(0, 160),
        referenceNote: String(c.referenceNote ?? 'نیازمند تطبیق توسط وکیل').trim().slice(0, 300),
        verifiedStatus,
      };
    })
    .filter((c) => c.title.length > 0);
}

export async function analyzeDocumentWithGemini(
  input: LegalDocAnalysisInput,
): Promise<AiDocumentAnalysisResult> {
  const ai = createGeminiClient();
  const isolated = buildIsolatedDocumentAnalysisPrompt({
    documentTitle: input.documentTitle,
    documentText: input.documentText,
    focusMode: input.focusMode,
    enabledSources: input.enabledSources,
    matterTitle: input.matterTitle,
    matterInternalRef: input.matterInternalRef,
    contextSnippets: input.contextSnippets,
  });

  const response: GenerateContentResponse = await ai.models.generateContent({
    model: LEGAL_ASSISTANT_MODEL_NAME,
    contents: isolated.userPrompt,
    config: {
      systemInstruction: isolated.systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummaryFa: { type: Type.STRING },
          extractedFactsFa: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          timelineItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                dateLabel: { type: Type.STRING },
                eventSummaryFa: { type: Type.STRING },
                sourceQuote: { type: Type.STRING },
              },
              required: ['dateLabel', 'eventSummaryFa'],
            },
          },
          clauseRisks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                clauseTitle: { type: Type.STRING },
                riskLevel: { type: Type.STRING, enum: ['HIGH', 'MEDIUM', 'LOW'] },
                analysisFa: { type: Type.STRING },
              },
              required: ['clauseTitle', 'riskLevel', 'analysisFa'],
            },
          },
          inconsistenciesFa: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          recommendedActionsFa: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          citations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceCategory: {
                  type: Type.STRING,
                  enum: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL', 'INTERNET_RESEARCH'],
                },
                title: { type: Type.STRING },
                referenceNote: { type: Type.STRING },
                verifiedStatus: {
                  type: Type.STRING,
                  enum: ['GROUNDED_FIRM', 'UNVERIFIED_EXTERNAL'],
                },
              },
              required: ['sourceCategory', 'title', 'referenceNote', 'verifiedStatus'],
            },
          },
          needsHumanReview: { type: Type.BOOLEAN },
        },
        required: [
          'executiveSummaryFa',
          'extractedFactsFa',
          'timelineItems',
          'clauseRisks',
          'inconsistenciesFa',
          'recommendedActionsFa',
          'citations',
          'needsHumanReview',
        ],
      },
    },
  });

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new Error('پاسخی از سرویس تحلیل عمیق سند دریافت نشد.');
  }

  const parsed = JSON.parse(rawJson) as {
    executiveSummaryFa?: string;
    extractedFactsFa?: unknown[];
    timelineItems?: Array<{ dateLabel?: string; eventSummaryFa?: string; sourceQuote?: string }>;
    clauseRisks?: Array<{ clauseTitle?: string; riskLevel?: string; analysisFa?: string }>;
    inconsistenciesFa?: unknown[];
    recommendedActionsFa?: unknown[];
    citations?: unknown[];
  };

  const executiveSummaryFa = (parsed.executiveSummaryFa ?? '').trim().slice(0, 6000);
  if (!executiveSummaryFa) {
    throw new Error('خلاصه تحلیلی معتبری از سند تولید نشد.');
  }

  const timelineItems: AiDocumentTimelineItem[] = Array.isArray(parsed.timelineItems)
    ? parsed.timelineItems
        .slice(0, 25)
        .map((item) => ({
          dateLabel: String(item.dateLabel ?? 'تاریخ نامشخص').trim().slice(0, 80),
          eventSummaryFa: String(item.eventSummaryFa ?? '').trim().slice(0, 500),
          ...(item.sourceQuote
            ? { sourceQuote: String(item.sourceQuote).trim().slice(0, 300) }
            : {}),
        }))
        .filter((item) => item.eventSummaryFa.length > 0)
    : [];

  const clauseRisks: AiClauseRiskItem[] = Array.isArray(parsed.clauseRisks)
    ? parsed.clauseRisks
        .slice(0, 20)
        .map((item) => ({
          clauseTitle: String(item.clauseTitle ?? 'بند نیازمند بررسی').trim().slice(0, 140),
          riskLevel: (
            item.riskLevel === 'HIGH' || item.riskLevel === 'MEDIUM' || item.riskLevel === 'LOW'
              ? item.riskLevel
              : 'MEDIUM'
          ) as AiClauseRiskItem['riskLevel'],
          analysisFa: String(item.analysisFa ?? '').trim().slice(0, 800),
        }))
        .filter((item) => item.analysisFa.length > 0)
    : [];

  return {
    modelName: LEGAL_ASSISTANT_MODEL_NAME,
    focusMode: input.focusMode,
    documentTitle: input.documentTitle.trim().slice(0, 180),
    executiveSummaryFa,
    extractedFactsFa: Array.isArray(parsed.extractedFactsFa)
      ? parsed.extractedFactsFa.map((f) => String(f).trim().slice(0, 400)).filter(Boolean).slice(0, 25)
      : [],
    timelineItems,
    clauseRisks,
    inconsistenciesFa: Array.isArray(parsed.inconsistenciesFa)
      ? parsed.inconsistenciesFa.map((i) => String(i).trim().slice(0, 400)).filter(Boolean).slice(0, 20)
      : [],
    recommendedActionsFa: Array.isArray(parsed.recommendedActionsFa)
      ? parsed.recommendedActionsFa.map((a) => String(a).trim().slice(0, 400)).filter(Boolean).slice(0, 15)
      : [],
    citations: normalizeCitations(parsed.citations, input.enabledSources, isolated.sanitizedSnippetsCount > 0),
    needsHumanReview: true,
    sanitizedSnippetsCount: isolated.sanitizedSnippetsCount,
  };
}

export async function generateLegalDraftWithGemini(
  input: LegalDraftInput,
): Promise<LegalDraftOutput> {
  const ai = createGeminiClient();
  const isolated = buildIsolatedLegalDraftPrompt({
    title: input.title,
    documentType: input.documentType,
    instructions: input.instructions,
    enabledSources: input.enabledSources,
    matterTitle: input.matterTitle,
    matterInternalRef: input.matterInternalRef,
    existingDraftContent: input.existingDraftContent,
    contextSnippets: input.contextSnippets,
  });

  const response: GenerateContentResponse = await ai.models.generateContent({
    model: LEGAL_ASSISTANT_MODEL_NAME,
    contents: isolated.userPrompt,
    config: {
      systemInstruction: isolated.systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          draftTitle: { type: Type.STRING },
          draftBodyFa: { type: Type.STRING },
          changeSummaryFa: { type: Type.STRING },
          citations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceCategory: {
                  type: Type.STRING,
                  enum: ['PRIVATE_FIRM', 'OFFICIAL_LEGAL', 'INTERNET_RESEARCH'],
                },
                title: { type: Type.STRING },
                referenceNote: { type: Type.STRING },
                verifiedStatus: {
                  type: Type.STRING,
                  enum: ['GROUNDED_FIRM', 'UNVERIFIED_EXTERNAL'],
                },
              },
              required: ['sourceCategory', 'title', 'referenceNote', 'verifiedStatus'],
            },
          },
          riskCaveatsFa: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          needsHumanReview: { type: Type.BOOLEAN },
        },
        required: [
          'draftTitle',
          'draftBodyFa',
          'changeSummaryFa',
          'citations',
          'riskCaveatsFa',
          'needsHumanReview',
        ],
      },
    },
  });

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new Error('پاسخی از سرویس پیش‌نویس‌سازی حقوقی دریافت نشد.');
  }

  const parsed = JSON.parse(rawJson) as {
    draftTitle?: string;
    draftBodyFa?: string;
    changeSummaryFa?: string;
    citations?: unknown[];
    riskCaveatsFa?: unknown[];
  };

  const draftBodyFa = (parsed.draftBodyFa ?? '').trim().slice(0, MAX_DRAFT_BODY_CHARS);
  if (draftBodyFa.length < 20) {
    throw new Error('متن پیش‌نویس حقوقی معتبری از سرویس هوش مصنوعی دریافت نشد.');
  }

  const riskCaveatsFa = Array.isArray(parsed.riskCaveatsFa)
    ? parsed.riskCaveatsFa.map((r) => String(r).trim().slice(0, 300)).filter(Boolean).slice(0, 12)
    : [];

  if (riskCaveatsFa.length === 0) {
    riskCaveatsFa.push(
      'این پیش‌نویس برای بازبینی و تایید وکیل تولید شده و هیچ‌گونه ارسال خودکار به مراجع قضایی یا موکل انجام نمی‌شود.',
    );
  }

  return {
    modelName: LEGAL_ASSISTANT_MODEL_NAME,
    draftTitle: (parsed.draftTitle ?? input.title).trim().slice(0, 180) || input.title.trim().slice(0, 180),
    draftBodyFa,
    citations: normalizeCitations(parsed.citations, input.enabledSources, isolated.sanitizedSnippetsCount > 0),
    riskCaveatsFa,
    changeSummaryFa:
      (parsed.changeSummaryFa ?? '').trim().slice(0, 240) ||
      (input.existingDraftContent?.trim()
        ? 'بازنویسی و اصلاح ساختار پیش‌نویس با هوش مصنوعی'
        : 'تولید نخستین نسخه ساختاریافته پیش‌نویس'),
    needsHumanReview: true,
    sanitizedSnippetsCount: isolated.sanitizedSnippetsCount,
  };
}


