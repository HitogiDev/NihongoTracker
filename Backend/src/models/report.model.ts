import { Schema, model } from 'mongoose';
import { IReport } from '../types.js';
import {
  MEDIA_CHANGE_FIELDS,
  MEDIA_REPORT_REASONS,
  REPORT_DETAILS_MAX_LENGTH,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
  USER_REPORT_REASONS,
} from '../services/reportRules.js';

const ReportSchema = new Schema<IReport>(
  {
    // Null when the reporter deleted the account.
    reporter: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    targetType: { type: String, enum: REPORT_TARGET_TYPES, required: true },
    reason: {
      type: String,
      enum: [...new Set([...USER_REPORT_REASONS, ...MEDIA_REPORT_REASONS])],
      required: true,
    },
    details: { type: String, trim: true, maxlength: REPORT_DETAILS_MAX_LENGTH },
    reportedUser: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // A copy of the title and IDs, so the queue does not read the media collection.
    media: {
      type: new Schema(
        {
          contentId: { type: String, required: true },
          type: { type: String, required: true },
          title: { type: String, required: true },
        },
        { _id: false }
      ),
      default: null,
    },
    changes: {
      type: [
        new Schema(
          {
            field: { type: String, enum: MEDIA_CHANGE_FIELDS, required: true },
            current: { type: String, default: '' },
            value: { type: String, required: true },
            applied: { type: Boolean, default: false },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    status: { type: String, enum: REPORT_STATUSES, default: 'open' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: {
      type: String,
      trim: true,
      maxlength: REPORT_DETAILS_MAX_LENGTH,
    },
  },
  { timestamps: true }
);

// In production, create indexes with npm run migrate:indexes:prod.
if (process.env.NODE_ENV === 'development') {
  ReportSchema.index({ status: 1, createdAt: -1 });
  ReportSchema.index({ reporter: 1, status: 1 });
  ReportSchema.index({ reportedUser: 1, status: 1 });
}

export default model<IReport>('Report', ReportSchema);
