import mongoose from 'mongoose';

const commentaryCacheSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    text: { type: String, required: true },
  },
  { timestamps: true }
);

export const CommentaryCache =
  mongoose.models.CommentaryCache ||
  mongoose.model('CommentaryCache', commentaryCacheSchema);

