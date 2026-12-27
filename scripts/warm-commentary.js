import { loadConfig } from '../server/config.js';
import { connectDb, disconnectDb } from '../server/db.js';
import { CommentaryCache } from '../server/models/index.js';
import { TEAMS } from '../server/engine/teams.js';
import { createLlmClient } from '../server/services/llm.js';
import { validateCommentaryLine } from '../server/services/commentary.js';

/**
 * Pre-generates commentary lines for common (outcome, batter, bowler) combos.
 * Usage: npm run warm
 * Resumable: skips keys that already exist in MongoDB CommentaryCache.
 */
const BATCH_SIZE = 40;
const PACE_DELAY_MS = 2500;

function buildAllEntries() {
  const entries = [];
  const outcomes = [
    { outcome: 'runs:0', runsOffBat: 0, extraType: null, extraRuns: 0, wicket: null },
    { outcome: 'runs:1', runsOffBat: 1, extraType: null, extraRuns: 0, wicket: null },
    { outcome: 'runs:2', runsOffBat: 2, extraType: null, extraRuns: 0, wicket: null },
    { outcome: 'runs:4', runsOffBat: 4, extraType: null, extraRuns: 0, wicket: null },
    { outcome: 'runs:6', runsOffBat: 6, extraType: null, extraRuns: 0, wicket: null },
    { outcome: 'wicket:bowled', runsOffBat: 0, extraType: null, extraRuns: 0, wicket: { kind: 'bowled' } },
    { outcome: 'wicket:caught', runsOffBat: 0, extraType: null, extraRuns: 0, wicket: { kind: 'caught' } },
    { outcome: 'wicket:lbw', runsOffBat: 0, extraType: null, extraRuns: 0, wicket: { kind: 'lbw' } },
  ];

  const pairings = [
    [TEAMS[0], TEAMS[1]],
    [TEAMS[1], TEAMS[0]],
  ];

  for (const [batTeam, bowlTeam] of pairings) {
    for (const bowler of bowlTeam.bowlers) {
      // Extras keyed by outcome|bowler
      entries.push({
        key: `wide:1|${bowler}`,
        outcome: 'wide:1',
        batter: null,
        bowler,
        runsOffBat: 0,
        extraRuns: 1,
        wicket: null,
      });
      entries.push({
        key: `noball:0|${bowler}`,
        outcome: 'noball:0',
        batter: null,
        bowler,
        runsOffBat: 0,
        extraRuns: 1,
        wicket: null,
      });

      // Top 6 batters per team to stay well within free limits
      for (const batter of batTeam.players.slice(0, 6)) {
        for (const o of outcomes) {
          entries.push({
            key: `${o.outcome}|${batter}|${bowler}`,
            outcome: o.outcome,
            batter,
            bowler,
            runsOffBat: o.runsOffBat,
            extraRuns: o.extraRuns,
            totalRuns: o.runsOffBat + o.extraRuns,
            wicket: o.wicket ? { ...o.wicket, playerOut: batter } : null,
          });
        }
      }
    }
  }

  return entries;
}

async function main() {
  const config = loadConfig();
  const llm = createLlmClient({
    groqApiKey: config.groqApiKey,
    groqModel: config.groqModel,
    geminiApiKey: config.geminiApiKey,
    geminiModel: config.geminiModel,
  });

  if (!llm.hasAnyProvider()) {
    console.error('[warm] No GROQ_API_KEY or GEMINI_API_KEY configured. Exiting.');
    process.exit(1);
  }

  await connectDb(config.mongodbUri);

  const existingDocs = await CommentaryCache.find({}).select('key').lean();
  const existingKeys = new Set(existingDocs.map((d) => d.key));
  const todo = buildAllEntries().filter((e) => !existingKeys.has(e.key));

  console.log(`[warm] Existing: ${existingKeys.size} | To generate: ${todo.length}`);

  let savedCount = 0;
  for (let i = 0; i < todo.length; i += BATCH_SIZE) {
    const batch = todo.slice(i, i + BATCH_SIZE);
    const system =
      'Write one crisp, exciting cricket commentary line (max 100 chars) for each item. Use ONLY the provided batter, bowler, runs, or wicket kind. Never invent numbers or mention other players. Return a JSON object mapping each "key" to its line string.';

    const raw = await llm.generate({
      system,
      user: JSON.stringify(
        batch.map(({ key, outcome, batter, bowler, runsOffBat, extraRuns, wicket }) => ({
          key,
          outcome,
          batter,
          bowler,
          runsOffBat,
          extraRuns,
          wicket: wicket?.kind || null,
        }))
      ),
      timeoutMs: 12000,
      maxTokens: 1600,
      json: true,
    });

    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        for (const entry of batch) {
          const line = parsed[entry.key];
          if (!validateCommentaryLine(line, entry)) continue;
          await CommentaryCache.updateOne(
            { key: entry.key },
            { $set: { text: line.trim() } },
            { upsert: true }
          );
          savedCount += 1;
        }
      } catch {
        console.warn('[warm] Failed to parse batch JSON, skipping batch.');
      }
    }

    console.log(
      `[warm] Progress: ${Math.min(i + BATCH_SIZE, todo.length)}/${todo.length} | Saved: ${savedCount}`
    );
    await new Promise((r) => setTimeout(r, PACE_DELAY_MS));
  }

  await disconnectDb();
  console.log(`[warm] Done! Total newly saved: ${savedCount}`);
}

main().catch((err) => {
  console.error('[warm] Fatal:', err.message);
  process.exit(1);
});

