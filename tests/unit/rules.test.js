import { describe, it, expect } from 'vitest';
import {
  createInitialMatchState,
  applyBall,
  formatOvers,
  calcRunRate,
  pickBowler,
  MAX_BALLS,
  MAX_WICKETS,
} from '../../server/engine/rules.js';
import { replayCycleBalls } from '../../server/engine/state.js';

describe('cricket engine rules', () => {
  it('formats overs and run rate accurately', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(69)).toBe('11.3');
    expect(calcRunRate(0, 0)).toBe(0);
    expect(calcRunRate(12, 6)).toBe(12);
    expect(calcRunRate(45, 34)).toBe(7.94);
  });

  it('swaps strike on odd runs off bat and keeps on even runs', () => {
    let state = createInitialMatchState('demo', 1, 0);
    const opener1 = state.inningsData[1].striker;
    const opener2 = state.inningsData[1].nonStriker;

    // 1 run -> swap
    ({ state } = applyBall(state, { runsOffBat: 1 }, 1));
    expect(state.inningsData[1].striker).toBe(opener2);
    expect(state.inningsData[1].nonStriker).toBe(opener1);
    expect(state.inningsData[1].runs).toBe(1);
    expect(state.inningsData[1].legalBalls).toBe(1);

    // 4 runs -> no swap
    ({ state } = applyBall(state, { runsOffBat: 4 }, 2));
    expect(state.inningsData[1].striker).toBe(opener2);
    expect(state.inningsData[1].batters[opener2].fours).toBe(1);
    expect(state.inningsData[1].runs).toBe(5);
  });

  it('handles wides and no-balls without advancing legal ball count or allowing wickets', () => {
    let state = createInitialMatchState('demo', 1, 0);
    const bowler = state.inningsData[1].currentBowler;
    const striker = state.inningsData[1].striker;

    // Wide with attempted wicket -> illegal, 1 penalty run, wicket ignored, no ball faced
    let res = applyBall(
      state,
      { extraType: 'wide', extraRuns: 1, wicket: { kind: 'bowled', playerOut: striker } },
      1
    );
    state = res.state;
    expect(res.ballRecord.legal).toBe(false);
    expect(res.ballRecord.wicket).toBeNull();
    expect(state.inningsData[1].legalBalls).toBe(0);
    expect(state.inningsData[1].runs).toBe(1);
    expect(state.inningsData[1].wickets).toBe(0);
    expect(state.inningsData[1].batters[striker].balls).toBe(0);
    expect(state.inningsData[1].bowlers[bowler].wides).toBe(1);

    // No-ball with 3 runs off bat -> illegal, 4 total, odd bat runs swaps strike
    const nonStriker = state.inningsData[1].nonStriker;
    res = applyBall(
      state,
      { extraType: 'noball', extraRuns: 1, runsOffBat: 3, wicket: { kind: 'caught', playerOut: striker } },
      2
    );
    state = res.state;
    expect(res.ballRecord.legal).toBe(false);
    expect(res.ballRecord.totalRuns).toBe(4);
    expect(res.ballRecord.wicket).toBeNull();
    expect(state.inningsData[1].runs).toBe(5);
    expect(state.inningsData[1].legalBalls).toBe(0);
    expect(state.inningsData[1].striker).toBe(nonStriker);
  });

  it('counts byes and legbyes for team only, not batter or bowler', () => {
    let state = createInitialMatchState('demo', 1, 0);
    const striker = state.inningsData[1].striker;
    const nonStriker = state.inningsData[1].nonStriker;
    const bowler = state.inningsData[1].currentBowler;

    const res = applyBall(state, { extraType: 'legbye', extraRuns: 1 }, 1);
    state = res.state;
    expect(res.ballRecord.legal).toBe(true);
    expect(state.inningsData[1].runs).toBe(1);
    expect(state.inningsData[1].legalBalls).toBe(1);
    expect(state.inningsData[1].batters[striker].runs).toBe(0);
    expect(state.inningsData[1].batters[striker].balls).toBe(1);
    expect(state.inningsData[1].bowlers[bowler].runsConceded).toBe(0);
    expect(state.inningsData[1].striker).toBe(nonStriker);
  });

  it('completes over, swaps strike at over end, and avoids consecutive overs by same bowler', () => {
    let state = createInitialMatchState('demo', 1, 0);
    const opener1 = state.inningsData[1].striker;
    const opener2 = state.inningsData[1].nonStriker;
    const firstBowler = state.inningsData[1].currentBowler;

    for (let i = 1; i <= 5; i++) {
      ({ state } = applyBall(state, { runsOffBat: 0 }, i));
    }
    // 6th ball: 1 run -> swap for odd run, then swap for end of over -> opener1 still on strike
    const res = applyBall(state, { runsOffBat: 1 }, 6);
    state = res.state;
    expect(res.overCompleted).toBe(true);
    expect(res.ballRecord.over).toBe(1);
    expect(state.inningsData[1].legalBalls).toBe(6);
    expect(state.inningsData[1].striker).toBe(opener1);
    expect(state.inningsData[1].nonStriker).toBe(opener2);
    expect(state.inningsData[1].lastBowler).toBe(firstBowler);

    const nextBowler = pickBowler(state.inningsData[1], () => 0);
    expect(nextBowler).not.toBe(firstBowler);
  });

  it('replaces dismissed batter at their end and does not credit bowler for run out', () => {
    let state = createInitialMatchState('demo', 1, 0);
    const bowler = state.inningsData[1].currentBowler;
    const opener1 = state.inningsData[1].striker;
    const batter3 = state.inningsData[1].battingOrder[2];
    const batter4 = state.inningsData[1].battingOrder[3];

    // Bowled -> bowler gets wicket, batter3 takes striker's end
    ({ state } = applyBall(state, { wicket: { kind: 'bowled', playerOut: opener1 } }, 1));
    expect(state.inningsData[1].wickets).toBe(1);
    expect(state.inningsData[1].striker).toBe(batter3);
    expect(state.inningsData[1].bowlers[bowler].wickets).toBe(1);

    // Run out -> bowler does NOT get wicket, batter4 replaces batter3
    ({ state } = applyBall(state, { wicket: { kind: 'run out', playerOut: batter3 } }, 2));
    expect(state.inningsData[1].wickets).toBe(2);
    expect(state.inningsData[1].striker).toBe(batter4);
    expect(state.inningsData[1].bowlers[bowler].wickets).toBe(1);
  });

  it('ends innings 1 at 10 wickets and ends innings 2 when target is chased', () => {
    let state = createInitialMatchState('demo', 1, 0);
    let seq = 1;
    // Score 4 runs then lose 10 wickets
    ({ state } = applyBall(state, { runsOffBat: 4 }, seq++));
    for (let w = 0; w < MAX_WICKETS; w++) {
      ({ state } = applyBall(state, { wicket: { kind: 'bowled', playerOut: state.inningsData[1].striker } }, seq++));
    }
    expect(state.innings).toBe(2);
    expect(state.target).toBe(5);
    expect(state.inningsData[1].complete).toBe(true);

    // Chase target of 5 with a 6
    const chase = applyBall(state, { runsOffBat: 6 }, seq++);
    expect(chase.inningsEnded).toBe(true);
    expect(chase.matchEnded).toBe(true);
    expect(chase.state.matchOver).toBe(true);
    expect(chase.state.result).toContain('won by 10 wickets');
  });

  it('ends innings 1 after 120 legal balls and replays identically', () => {
    let state = createInitialMatchState('demo', 1, 0);
    const balls = [];
    for (let i = 1; i <= MAX_BALLS; i++) {
      const res = applyBall(state, { runsOffBat: 1 }, i);
      state = res.state;
      balls.push(res.ballRecord);
    }
    expect(state.innings).toBe(2);
    expect(state.inningsData[1].runs).toBe(120);
    expect(state.target).toBe(121);

    const replayed = replayCycleBalls('demo', 1, balls, 120);
    expect(replayed.innings).toBe(2);
    expect(replayed.inningsData[1].runs).toBe(120);
    expect(replayed.lastSeq).toBe(120);
  });
});

