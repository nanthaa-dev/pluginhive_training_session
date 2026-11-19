import mongoose from 'mongoose';

const shipmentHistorySchema = new mongoose.Schema(
  {
    carrier: { type: String, required: true },
    eventId: { type: String, required: true },
    tracking: { type: String, required: true },
    fromStatus: { type: String, required: true },
    toStatus: { type: String, required: true },
    occurredAt: { type: Date, required: true }
  },
  { timestamps: true, versionKey: false }
);
shipmentHistorySchema.index({ carrier: 1, eventId: 1 }, { unique: true });

export default mongoose.model('ShipmentHistory', shipmentHistorySchema);
