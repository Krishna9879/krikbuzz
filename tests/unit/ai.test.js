import { describe, it, expect } from 'vitest';
import {
  getCommentaryCacheKey,
  templateCommentary,
  validateCommentaryLine,
} from '../../server/services/commentary.js';
import {
  classifyByRules,
  computeMatchStats,
  buildAnswerFromStats,
} from '../../server/services/ask.js';

describe('commentary keys, templates, and validation', () => {
  const sampleBall = {
    batter: 'Aarav Kulkarni',
    bowler: 'Raghav Murthy',
    runsOffBat: 4,
    extraType: null,
    extraRuns: 0,
    totalRuns: 4,
    wicket: null,
  };

  it('builds cache keys omitting batter for wides and no-balls', () => {
    expect(getCommentaryCacheKey(sampleBall)).toBe('runs:4|Aarav Kulkarni|Raghav Murthy');
    expect(
      getCommentaryCacheKey({
        ...sampleBall,
        extraType: 'wide',
        extraRuns: 1,
        runsOffBat: 0,
      })
    ).toBe('wide:1|Raghav Murthy');
  });

  it('rejects lines that mention other players, unsupported numbers, or exceed 100 chars', () => {
    expect(
      validateCommentaryLine('Aarav Kulkarni punches Raghav Murthy for 4!', sampleBall)
    ).toBe(true);
    expect(
      validateCommentaryLine('Vivaan Reddy watches as Aarav hits 4!', sampleBall)
    ).toBe(false);
    expect(
      validateCommentaryLine('What a massive 6 by Aarav Kulkarni!', sampleBall)
    ).toBe(false);
    expect(validateCommentaryLine('A'.repeat(101), sampleBall)).toBe(false);
  });

  it('generates grounded template fallback commentary for every outcome', () => {
    expect(templateCommentary(sampleBall)).toContain('FOUR');
    expect(
      templateCommentary({
        ...sampleBall,
        runsOffBat: 0,
        wicket: { kind: 'bowled', playerOut: 'Aarav Kulkarni' },
      })
    ).toContain('WICKET');
  });
});

describe('ask the match grounded stats and refusals', () => {
  const balls = [
    {
      innings: 1,
      over: 1,
      ball: 1,
      batter: 'Aarav Kulkarni',
      bowler: 'Raghav Murthy',
      runsOffBat: 4,
      extraType: null,
      extraRuns: 0,
      totalRuns: 4,
      legal: true,
      wicket: null,
    },
    {
      innings: 1,
      over: 1,
      ball: 2,
      batter: 'Rohan Deshmukh',
      bowler: 'Raghav Murthy',
      runsOffBat: 4,
      extraType: null,
      extraRuns: 0,
      totalRuns: 4,
      legal: true,
      wicket: null,
    },
    {
      innings: 1,
      over: 1,
      ball: 3,
      batter: 'Aarav Kulkarni',
      bowler: 'Raghav Murthy',
      runsOffBat: 0,
      extraType: null,
      extraRuns: 0,
      totalRuns: 0,
      legal: true,
      wicket: { kind: 'bowled', playerOut: 'Aarav Kulkarni' },
    },
  ];
  const matchDoc = {
    snapshot: {
      innings: 1,
      battingTeam: 'Mumbai Mavericks',
      bowlingTeam: 'Bengaluru Blazers',
      target: null,
      remainingRuns: null,
      requiredRate: 0,
    },
  };

  it('refuses opinions, predictions, world cup, and off-topic questions', () => {
    expect(classifyByRules('Who will win the world cup?').intent).toBe('unsupported');
    expect(classifyByRules('What is Virat Kohli score?').intent).toBe('unsupported');
    const stats = computeMatchStats(balls, matchDoc);
    const ans = buildAnswerFromStats({ intent: 'unsupported' }, stats);
    expect(ans).toMatch(/cannot answer/i);
  });

  it('computes exact tied top scorers, wickets, fours, and runs in over', () => {
    const stats = computeMatchStats(balls, matchDoc);
    const tied = buildAnswerFromStats({ intent: 'top_scorer' }, stats);
    expect(tied).toContain('Tied at the top');
    expect(tied).toContain('Aarav Kulkarni');
    expect(tied).toContain('Rohan Deshmukh');
    expect(tied).toContain('4 runs');

    expect(buildAnswerFromStats({ intent: 'score' }, stats)).toContain('8/1 in 0.3 overs');
    expect(buildAnswerFromStats({ intent: 'fours' }, stats)).toContain('2 fours');
    expect(buildAnswerFromStats({ intent: 'runs_in_over', over: 1 }, stats)).toContain('8 runs');
    expect(buildAnswerFromStats({ intent: 'top_wicket_taker' }, stats)).toContain('Raghav Murthy');
  });
});

