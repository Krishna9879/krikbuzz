import { describe, it, expect } from 'vitest';
import {
  bucketForRuns,
  scorePrediction,
  isOverLocked,
  getPredictableOvers,
} from '../../server/services/predictions.js';

describe('predictions rules', () => {
  it('maps runs to the right bucket', () => {
    expect(bucketForRuns(0)).toBe('0-5');
    expect(bucketForRuns(5)).toBe('0-5');
    expect(bucketForRuns(6)).toBe('6-10');
    expect(bucketForRuns(10)).toBe('6-10');
    expect(bucketForRuns(11)).toBe('11+');
    expect(bucketForRuns(24)).toBe('11+');
  });

  it('scores 10 for exact, 3 for neighbour, and 0 for opposite bucket', () => {
    expect(scorePrediction('0-5', 4).points).toBe(10);
    expect(scorePrediction('6-10', 8).points).toBe(10);
    expect(scorePrediction('11+', 15).points).toBe(10);

    expect(scorePrediction('0-5', 7).points).toBe(3);
    expect(scorePrediction('6-10', 3).points).toBe(3);
    expect(scorePrediction('6-10', 12).points).toBe(3);
    expect(scorePrediction('11+', 9).points).toBe(3);

    expect(scorePrediction('0-5', 14).points).toBe(0);
    expect(scorePrediction('11+', 2).points).toBe(0);
  });

  it('locks overs once their first ball is recorded', () => {
    expect(isOverLocked({ innings: 1, over: 0 }, 1, 1)).toBe(false);
    expect(isOverLocked({ innings: 1, over: 1 }, 1, 1)).toBe(true);
    expect(isOverLocked({ innings: 1, over: 1 }, 1, 2)).toBe(false);
    expect(isOverLocked({ innings: 2, over: 1 }, 1, 20)).toBe(true);
  });

  it('opens next innings early when over >= 19 or 9 wickets down', () => {
    const opts19 = getPredictableOvers({
      cycle: 1,
      startedOver: { innings: 1, over: 19 },
      snapshot: { innings: 1, currentOver: 19, wickets: 3, remainingRuns: null },
    });
    expect(opts19).toEqual([
      { cycle: 1, innings: 1, over: 20 },
      { cycle: 1, innings: 2, over: 1 },
    ]);

    const opts9w = getPredictableOvers({
      cycle: 1,
      startedOver: { innings: 1, over: 5 },
      snapshot: { innings: 1, currentOver: 5, wickets: 9, remainingRuns: null },
    });
    expect(opts9w).toEqual([
      { cycle: 1, innings: 1, over: 6 },
      { cycle: 1, innings: 2, over: 1 },
    ]);
  });

  it('opens next match cycle over 1 when innings 2 needs <= 12 runs', () => {
    const opts = getPredictableOvers({
      cycle: 3,
      startedOver: { innings: 2, over: 14 },
      snapshot: { innings: 2, currentOver: 14, wickets: 4, remainingRuns: 10 },
    });
    expect(opts).toEqual([
      { cycle: 3, innings: 2, over: 15 },
      { cycle: 4, innings: 1, over: 1 },
    ]);
  });
});

