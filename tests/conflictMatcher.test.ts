import { describe, expect, it } from 'vitest';
import {
  computeNameSimilarityPercent,
  evaluateConflictCandidates,
  normalizePersianText,
  type ConflictCandidateRecord,
} from '../src/shared/crm/conflictMatcher.ts';

describe('Conflict-of-interest matching engine', () => {
  const candidates: ConflictCandidateRecord[] = [
    {
      targetType: 'CLIENT',
      targetId: 'cli_1',
      targetName: 'علیرضا محمدی',
      nationalId: '0079421792',
      mobile: '09121112233',
      organizationName: 'شرکت دادآفرین',
    },
    {
      targetType: 'OPPOSING_PARTY',
      targetId: 'pty_1',
      targetName: 'حسین کریمی',
      nationalId: '1234567891',
      mobile: '09354445566',
    },
  ];

  it('normalizes Arabic/Persian characters, ZWNJ, and digits consistently', () => {
    expect(normalizePersianText('علي‌رضا كریمی ۱۲۳')).toBe('علی رضا کریمی 123');
    expect(computeNameSimilarityPercent('شرکت دادآفرین', 'موسسه دادآفرین')).toBe(100);
    expect(computeNameSimilarityPercent('حسین كريمی', 'حسین کریمی')).toBe(100);
  });

  it('flags exact National ID and contact matches while forcing human review', () => {
    const res = evaluateConflictCandidates(
      {
        subjectName: 'فرد جدید',
        subjectNationalId: '۰۰۷۹۴۲۱۷۹۲',
      },
      candidates,
    );

    expect(res.matches).toHaveLength(1);
    expect(res.matches[0]?.signalType).toBe('EXACT_IDENTIFIER');
    expect(res.matches[0]?.matchScore).toBe(100);
    expect(res.matches[0]?.requiresHumanReview).toBe(true);
    expect(res.reviewStatus).toBe('PENDING_HUMAN_REVIEW');
    expect(res.autoDeclaredConflict).toBe(false);
  });

  it('detects opposing party matches via declared opposingPartyName', () => {
    const res = evaluateConflictCandidates(
      {
        subjectName: 'موکل تازه',
        opposingPartyName: 'حسين كريمي',
        thresholdPercent: 65,
      },
      candidates,
    );

    expect(res.matches.length).toBeGreaterThan(0);
    expect(res.matches[0]?.targetId).toBe('pty_1');
    expect(res.reviewStatus).toBe('PENDING_HUMAN_REVIEW');
    expect(res.autoDeclaredConflict).toBe(false);
  });

  it('respects configurable thresholdPercent for approximate name matching and never auto-declares conflict', () => {
    const lowThreshold = evaluateConflictCandidates(
      {
        subjectName: 'حسین کریمیان',
        thresholdPercent: 60,
      },
      candidates,
    );
    const highThreshold = evaluateConflictCandidates(
      {
        subjectName: 'حسین کریمیان',
        thresholdPercent: 95,
      },
      candidates,
    );

    expect(lowThreshold.matches.length).toBeGreaterThan(0);
    expect(lowThreshold.matches[0]?.signalType).toBe('APPROXIMATE_NAME');
    expect(lowThreshold.autoDeclaredConflict).toBe(false);
    expect(highThreshold.matches).toHaveLength(0);
  });
});
