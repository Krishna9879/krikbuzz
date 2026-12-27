import mongoose from 'mongoose';

const matchSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, unique: true, trim: true },
    cycle: { type: Number, required: true, default: 1 },
    lastSeq: { type: Number, required: true, default: 0 },
    startedOver: {
      innings: { type: Number, default: 1 },
      over: { type: Number, default: 0 },
    },
    snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

export const Match = mongoose.models.Match || mongoose.model('Match', matchSchema);

