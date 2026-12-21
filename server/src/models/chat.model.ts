import { Schema, model } from 'mongoose';
import type { InferSchemaType, Types } from 'mongoose';


/** Title a chat keeps until its first message is named. */

export const DEFAULT_CHAT_TITLE = 'New chat';

interface ChatFields {
  userId: Types.ObjectId;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

const chatSchema = new Schema<ChatFields>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, default: DEFAULT_CHAT_TITLE, maxlength: 80 },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, record) => {
        const { _id, __v, ...data } = record;
        void __v;
        return { ...data, id: _id.toString() };
      },
    },
  },
);

/** Mongoose model for a user's conversation container. */
export const ChatModel = model('Chat', chatSchema);
export type ChatRecord = InferSchemaType<typeof chatSchema>;
