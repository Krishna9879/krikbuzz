import mongoose from 'mongoose';

const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;

const chatMessageSchema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true },
  text: { type: String, required: true, maxlength: 200 },
  createdAt: { type: Date, default: Date.now, expires: SEVEN_DAYS_SECONDS },
});

export const ChatMessage =
  mongoose.models.ChatMessage || mongoose.model('ChatMessage', chatMessageSchema);

