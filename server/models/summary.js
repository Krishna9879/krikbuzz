import mongoose from 'mongoose';

const summarySchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true },
    innings: { type: Number, required: true },
    highlights: {
      type: [String],
      validate: [(arr) => arr.length === 3, 'Summary must have exactly 3 highlights'],
      required: true,
    },
  },
  { timestamps: true }
);

summarySchema.index({ matchId: 1, cycle: 1, innings: 1 }, { unique: true });

export const Summary = mongoose.models.Summary || mongoose.model('Summary', summarySchema);

