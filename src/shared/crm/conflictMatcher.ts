import { toLatinDigits } from '../localization/jalali.ts';
import type { LocaleMode } from '../localization/locale.ts';

export type ConflictTargetType =
  | 'CLIENT'
  | 'OPPOSING_PARTY'
  | 'INQUIRY'
  | 'ORGANIZATION'
  | 'MATTER';

export type ConflictSignalType =
  | 'EXACT_IDENTIFIER'
  | 'EXACT_CONTACT'
  | 'EXACT_NAME'
  | 'APPROXIMATE_NAME';

export interface ConflictCandidateRecord {
  targetType: ConflictTargetType;
  targetId: string;
  targetName: string;
  nationalId?: string;
  mobile?: string;
  email?: string;
  organizationName?: string;
  contextLabel?: string;
}

export interface ConflictQueryInput {
  subjectName: string;
  subjectNationalId?: string;
  subjectMobile?: string;
  subjectEmail?: string;
  opposingPartyName?: string;
  relatedOrgName?: string;
  thresholdPercent?: number;
}

export interface ConflictMatchResult {
  targetType: ConflictTargetType;
  targetId: string;
  targetName: string;
  signalType: ConflictSignalType;
  matchScore: number;
  matchReason: string;
  requiresHumanReview: true;
}

export interface ConflictEvaluationSummary {
  matches: ConflictMatchResult[];
  highestScore: number;
  reviewStatus: 'PENDING_HUMAN_REVIEW';
  autoDeclaredConflict: false;
}

const TITLE_STOPWORDS = new Set([
  'آقای',
  'خانم',
  'شرکت',
  'موسسه',
  'سازمان',
  'مهندس',
  'دکتر',
  'حاج',
  'سهامی',
  'خاص',
  'عام',
]);

export function normalizeIdentifier(input?: string): string {
  if (!input) return '';
  return toLatinDigits(input).replace(/[\s\-_./\\()]+/g, '').trim();
}

export function normalizePhoneNumber(input?: string): string {
  if (!input) return '';
  let digits = toLatinDigits(input).replace(/\D/g, '');
  if (digits.startsWith('0098')) {
    digits = `0${digits.slice(4)}`;
  } else if (digits.startsWith('98') && digits.length === 12) {
    digits = `0${digits.slice(2)}`;
  } else if (digits.length === 10 && digits.startsWith('9')) {
    digits = `0${digits}`;
  }
  return digits;
}

export function normalizePersianText(input: string): string {
  const withLatinDigits = toLatinDigits(input ?? '');
  return withLatinDigits
    .replace(/\u064A/g, '\u06CC') // Arabic Yeh -> Persian Yeh
    .replace(/\u0649/g, '\u06CC') // Alef Maksura -> Persian Yeh
    .replace(/\u0626/g, '\u06CC') // Yeh with Hamza -> Persian Yeh
    .replace(/\u0643/g, '\u06A9') // Arabic Kaf -> Persian Kaf
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627') // Alef variants / Hamzas -> Alef
    .replace(/\u0624/g, '\u0648') // Waw with Hamza -> Waw
    .replace(/\u0629/g, '\u0647') // Teh Marbuta -> Heh
    .replace(/[\u200C\u200B\u0640]/g, ' ') // ZWNJ & Tatweel -> space
    .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic diacritics
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function tokenizeSignificant(input: string): string[] {
  return normalizePersianText(input)
    .split(' ')
    .filter((token) => token.length > 1 && !TITLE_STOPWORDS.has(token));
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

export function computeNameSimilarityPercent(leftRaw: string, rightRaw: string): number {
  const left = tokenizeSignificant(leftRaw).join(' ');
  const right = tokenizeSignificant(rightRaw).join(' ');
  if (!left || !right) return 0;
  if (left === right) return 100;

  const leftTokens = new Set(left.split(' '));
  const rightTokens = new Set(right.split(' '));
  let overlap = 0;
  for (const t of leftTokens) {
    if (rightTokens.has(t)) overlap += 1;
  }
  const tokenJaccard = (2 * overlap) / (leftTokens.size + rightTokens.size);

  const maxLen = Math.max(left.length, right.length);
  const editRatio = 1 - levenshteinDistance(left, right) / maxLen;

  return Math.round(Math.max(tokenJaccard, editRatio) * 100);
}

/**
 * Deterministic Conflict-of-Interest Matcher.
 *
 * CRITICAL INVARIANT (Spec 6.3):
 * Potential conflicts are NEVER automatically declared as confirmed legal conflicts,
 * even on high scores or approximate name matching; every result enters
 * `PENDING_HUMAN_REVIEW` for explicit human lawyer verification.
 */
export function evaluateConflictCandidates(
  query: ConflictQueryInput,
  candidates: readonly ConflictCandidateRecord[],
): ConflictEvaluationSummary {
  const threshold = Math.min(95, Math.max(50, query.thresholdPercent ?? 65));
  const matches: ConflictMatchResult[] = [];

  const qNid = normalizeIdentifier(query.subjectNationalId);
  const qMobile = normalizePhoneNumber(query.subjectMobile);
  const qEmail = (query.subjectEmail ?? '').trim().toLowerCase();

  const probeNames = [
    { label: 'نام متقاضی/موکل', value: query.subjectName },
    ...(query.opposingPartyName ? [{ label: 'طرف مقابل اعلام‌شده', value: query.opposingPartyName }] : []),
    ...(query.relatedOrgName ? [{ label: 'سازمان مرتبط', value: query.relatedOrgName }] : []),
  ];

  for (const candidate of candidates) {
    let bestSignal: ConflictSignalType | null = null;
    let bestScore = 0;
    let bestReason = '';

    const cNid = normalizeIdentifier(candidate.nationalId);
    const cMobile = normalizePhoneNumber(candidate.mobile);
    const cEmail = (candidate.email ?? '').trim().toLowerCase();

    if (qNid && cNid && qNid === cNid) {
      bestSignal = 'EXACT_IDENTIFIER';
      bestScore = 100;
      bestReason = 'تطابق دقیق شناسه ملی/ثبتی با رکورد ثبت‌شده';
    } else if ((qMobile && cMobile && qMobile === cMobile) || (qEmail && cEmail && qEmail === cEmail)) {
      bestSignal = 'EXACT_CONTACT';
      bestScore = 95;
      bestReason = 'تطابق دقیق شماره موبایل یا نشانی ایمیل';
    } else {
      const candidateNames = [
        candidate.targetName,
        ...(candidate.organizationName ? [candidate.organizationName] : []),
      ];

      for (const probe of probeNames) {
        for (const cName of candidateNames) {
          const score = computeNameSimilarityPercent(probe.value, cName);
          if (score === 100 && score > bestScore) {
            bestSignal = 'EXACT_NAME';
            bestScore = 90;
            bestReason = `تطابق کامل نام (${probe.label}) — نیازمند بررسی انسانی`;
          } else if (score >= threshold && score > bestScore) {
            bestSignal = 'APPROXIMATE_NAME';
            bestScore = Math.min(84, score);
            bestReason = `تشابه اسمی حدود ${score}٪ (${probe.label}) — اعلام قطعی ممنوع، نیازمند بررسی وکیل`;
          }
        }
      }
    }

    if (bestSignal) {
      matches.push({
        targetType: candidate.targetType,
        targetId: candidate.targetId,
        targetName: candidate.targetName,
        signalType: bestSignal,
        matchScore: bestScore,
        matchReason: bestReason,
        requiresHumanReview: true,
      });
    }
  }

  matches.sort((a, b) => b.matchScore - a.matchScore);
  const boundedMatches = matches.slice(0, 20);

  return {
    matches: boundedMatches,
    highestScore: boundedMatches[0]?.matchScore ?? 0,
    reviewStatus: 'PENDING_HUMAN_REVIEW',
    autoDeclaredConflict: false,
  };
}

export function getConflictMatchReason(
  match: ConflictMatchResult,
  locale: LocaleMode = 'fa',
): string {
  if (locale === 'fa') {
    return match.matchReason;
  }
  if (match.signalType === 'EXACT_IDENTIFIER') {
    return 'Exact National / Corporate ID match with an existing record';
  }
  if (match.signalType === 'EXACT_CONTACT') {
    return 'Exact mobile number or email address match';
  }
  if (match.signalType === 'EXACT_NAME') {
    return 'Exact name match — requires human attorney review';
  }
  return `Approximate name similarity (~${match.matchScore}%) — requires attorney verification`;
}
