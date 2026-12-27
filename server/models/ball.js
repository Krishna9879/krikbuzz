import mongoose from 'mongoose';

const wicketSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['bowled', 'caught', 'lbw', 'run out'], required: true },
    playerOut: { type: String, required: true },
  },
  { _id: false }
);

const ballSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  seq: { type: Number, required: true },
  cycle: { type: Number, required: true, index: true },
  innings: { type: Number, required: true },
  over: { type: Number, required: true }, // 1-based (1..20)
  ball: { type: Number, required: true }, // ball number in current over
  batter: { type: String, required: true },
  nonStriker: { type: String, required: true },
  bowler: { type: String, required: true },
  runsOffBat: { type: Number, required: true, default: 0 },
  extraType: { type: String, enum: [null, 'wide', 'noball', 'bye', 'legbye'], default: null },
  extraRuns: { type: Number, required: true, default: 0 },
  totalRuns: { type: Number, required: true, default: 0 },
  legal: { type: Boolean, required: true },
  wicket: { type: wicketSchema, default: null },
  scoreAfter: { type: mongoose.Schema.Types.Mixed, required: true },
  commentary: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
});

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycle: 1, seq: 1 });

export const Ball = mongoose.models.Ball || mongoose.model('Ball', ballSchema);

