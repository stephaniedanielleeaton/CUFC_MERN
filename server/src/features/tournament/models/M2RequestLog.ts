import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IM2RequestLog extends Document {
  operation: 'addPersonToEvent';
  m2EventId: number;
  eventName?: string;
  registrantId?: Types.ObjectId;
  request: {
    method: string;
    url: string;
    body?: string;
  };
  startedAt: Date;
  completedAt: Date;
  responseReceived: boolean;
  response?: {
    status?: number;
    statusText?: string;
    headers?: Record<string, string>;
    body?: string;
  };
  error?: {
    name?: string;
    message?: string;
    code?: string;
  };
  createdAt?: Date;
  updatedAt?: Date;
}

const M2RequestLogSchema = new Schema<IM2RequestLog>({
  operation: { type: String, required: true, enum: ['addPersonToEvent'], index: true },
  m2EventId: { type: Number, required: true, index: true },
  eventName: { type: String },
  registrantId: { type: Schema.Types.ObjectId, ref: 'Registrant', index: true },
  request: {
    method: { type: String, required: true },
    url: { type: String, required: true },
    body: { type: String },
  },
  startedAt: { type: Date, required: true },
  completedAt: { type: Date, required: true },
  responseReceived: { type: Boolean, required: true, index: true },
  response: {
    status: { type: Number },
    statusText: { type: String },
    headers: { type: Schema.Types.Mixed },
    body: { type: String },
  },
  error: {
    name: { type: String },
    message: { type: String },
    code: { type: String },
  },
}, { timestamps: true });

export const M2RequestLog = mongoose.model<IM2RequestLog>('M2RequestLog', M2RequestLogSchema);
