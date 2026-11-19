import mongoose from 'mongoose';

const shipmentNotificationSchema = new mongoose.Schema(
  {
    carrier: { type: String, required: true },
    eventId: { type: String, required: true },
    tracking: { type: String, required: true },
    status: { type: String, required: true },
    occurredAt: { type: Date, required: true },
    deliveryStatus: { type: String, enum: ['pending', 'sent'], default: 'pending', required: true }
  },
  { timestamps: true, versionKey: false }
);
shipmentNotificationSchema.index({ carrier: 1, eventId: 1 }, { unique: true });

export default mongoose.model('ShipmentNotification', shipmentNotificationSchema);
