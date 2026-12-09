import { Schema, model } from 'mongoose';
import {
  DUEL_METRICS,
  DUEL_PARTICIPANT_STATUSES,
  DUEL_SCOPES,
  DUEL_STATUSES,
  DUEL_VISIBILITIES,
  IDuel,
  IDuelMedia,
  IDuelParticipant,
} from '../types.js';
import { isValidGoalMediaType } from '../services/goalMediaType.js';

const DuelMediaSchema = new Schema<IDuelMedia>(
  {
    mediaId: { type: String, required: true },
    mediaType: { type: String, required: true },
    title: {
      contentTitleNative: { type: String, required: true },
      contentTitleRomaji: { type: String, default: null },
      contentTitleEnglish: { type: String, default: null },
    },
    image: { type: String, default: null },
    isAdult: { type: Boolean, default: false },
  },
  { _id: false }
);

const DuelParticipantSchema = new Schema<IDuelParticipant>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: DUEL_PARTICIPANT_STATUSES,
      required: true,
    },
    joinedAt: { type: Date },
    respondedAt: { type: Date },
    media: { type: [DuelMediaSchema], default: [] },
  },
  { _id: false }
);

const DuelSchema = new Schema<IDuel>(
  {
    challenger: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    opponent: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    participants: { type: [DuelParticipantSchema], default: [] },
    visibility: {
      type: String,
      enum: DUEL_VISIBILITIES,
      default: 'private',
    },
    scope: { type: String, enum: DUEL_SCOPES },
    metric: { type: String, enum: DUEL_METRICS, required: true },
    // An open-ended streak duel has a target of 0.
    target: { type: Number, required: true, min: 0 },
    mediaType: {
      type: String,
      default: null,
      validate: {
        validator: (value: string | null) =>
          value === null || isValidGoalMediaType(value),
        message: 'Invalid duel media type',
      },
    },
    mediaTypes: {
      type: [String],
      default: [],
      validate: {
        validator: (values: string[]) => values.every(isValidGoalMediaType),
        message: 'Invalid duel media type',
      },
    },
    media: { type: [DuelMediaSchema], default: [] },
    // 0 means an open-ended streak duel without an end date.
    durationDays: { type: Number, required: true, min: 0, max: 90 },
    status: {
      type: String,
      enum: DUEL_STATUSES,
      default: 'pending',
      required: true,
    },
    startDate: { type: Date },
    endDate: { type: Date },
    acceptedAt: { type: Date },
    winner: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    isDraw: { type: Boolean, default: false },
    drawn: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [] },
    callOffVotes: {
      type: [{ type: Schema.Types.ObjectId, ref: 'User' }],
      default: [],
    },
    finishedAt: { type: Date },
    rematchOf: { type: Schema.Types.ObjectId, ref: 'Duel', default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

DuelSchema.path('endDate').validate(function validateEndDate(
  endDate: Date | undefined
) {
  return !endDate || !this.startDate || endDate > this.startDate;
}, 'Duel end date must be after its start date');

DuelSchema.index({ challenger: 1, status: 1, endDate: 1 });
DuelSchema.index({ opponent: 1, status: 1, endDate: 1 });
DuelSchema.index({ 'participants.user': 1, status: 1, endDate: 1 });
DuelSchema.index({ status: 1, endDate: 1 });
DuelSchema.index({ status: 1, expiresAt: 1 });
DuelSchema.index({ visibility: 1, status: 1, createdAt: -1 });

export default model<IDuel>('Duel', DuelSchema);
