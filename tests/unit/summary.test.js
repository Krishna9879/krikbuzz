import { describe, it, expect } from 'vitest';
import {
  computeInningsFacts,
  buildTemplateHighlights,
  validateSummaryHighlights,
} from '../../server/services/summary.js';

describe('innings summary grounding and validation', () => {
  const balls = [
    {
      innings: 1,
      batter: 'Aarav Kulkarni',
      bowler: 'Raghav Murthy',
      runsOffBat: 6,
      extraType: null,
      extraRuns: 0,
      totalRuns: 6,
      legal: true,
      wicket: null,
      scoreAfter: { battingTeam: 'Mumbai Mavericks' },
    },
    {
      innings: 1,
      batter: 'Aarav Kulkarni',
      bowler: 'Raghav Murthy',
      runsOffBat: 0,
      extraType: null,
      extraRuns: 0,
      totalRuns: 0,
      legal: true,
      wicket: { kind: 'bowled', playerOut: 'Aarav Kulkarni' },
      scoreAfter: { battingTeam: 'Mumbai Mavericks' },
    },
  ];

  it('computes facts and builds 3 grounded template highlights', () => {
    const facts = computeInningsFacts(balls, 1);
    expect(facts.runs).toBe(6);
    expect(facts.wickets).toBe(1);
    expect(facts.sixes).toBe(1);
    expect(facts.topBatter.name).toBe('Aarav Kulkarni');
    expect(facts.topBowler.name).toBe('Raghav Murthy');

    const highlights = buildTemplateHighlights(facts);
    expect(highlights).toHaveLength(3);
    expect(validateSummaryHighlights(highlights, facts)).toBe(true);
  });

  it('rejects highlights with invented numbers or wrong count', () => {
    const facts = computeInningsFacts(balls, 1);
    expect(
      validateSummaryHighlights(
        [
          'Mumbai Mavericks scored 180 runs!', // invented 180!
          'Aarav Kulkarni hit 6 runs.',
          'Raghav Murthy took 1 wicket.',
        ],
        facts
      )
    ).toBe(false);
    expect(validateSummaryHighlights(['Only one highlight'], facts)).toBe(false);
  });
});

