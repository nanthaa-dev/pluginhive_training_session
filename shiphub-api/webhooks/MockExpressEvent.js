import mongoose from 'mongoose';

const mockExpressEventSchema = new mongoose.Schema(
  {
    carrier: { type: String, required: true },
    eventId: { type: String, required: true },
    tracking: { type: String, required: true },
    carrierStatus: { type: String, required: true },
    occurredAt: { type: Date, required: true },
    processed: { type: Boolean, default: false, required: true }
  },
  { timestamps: true, versionKey: false }
);
mockExpressEventSchema.index({ carrier: 1, eventId: 1 }, { unique: true });

export default mongoose.model('MockExpressEvent', mockExpressEventSchema);
