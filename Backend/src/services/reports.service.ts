import { FilterQuery, Types } from 'mongoose';
import { apiError } from '../i18n/errorCodes.js';
import { MediaBase } from '../models/media.model.js';
import Report from '../models/report.model.js';
import User from '../models/user.model.js';
import { IReport, IUser, userRoles } from '../types.js';
import { applyMediaUpdate } from './mediaUpdate.service.js';
import { createNotification, createNotifications } from './notifications.service.js';
import {
  buildMediaUpdate,
  MEDIA_REPORT_REASONS,
  MediaReportReason,
  parseMediaChanges,
  readReportDetails,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
  ReportStatus,
  ReportTargetType,
  USER_REPORT_REASONS,
  UserReportReason,
} from './reportRules.js';

export const MAX_OPEN_REPORTS = 20;
const PAGE_SIZE = 20;

function detailsRequired() {
  return apiError('report.detailsRequired', 400, 'Describe the problem');
}

async function assertOpenReportLimit(reporter: Types.ObjectId) {
  const openReports = await Report.countDocuments({ reporter, status: 'open' });
  if (openReports >= MAX_OPEN_REPORTS) {
    throw apiError(
      'report.tooManyOpen',
      429,
      `You already have ${MAX_OPEN_REPORTS} open reports. Wait for their review before you send more.`,
      { max: MAX_OPEN_REPORTS }
    );
  }
}

/** Tell the moderators that the queue has reports. Repeated events share one row. */
async function notifyModerators(excluded: Types.ObjectId[]) {
  try {
    const moderators = await User.find({
      roles: { $in: [userRoles.admin, userRoles.mod] },
      _id: { $nin: excluded },
    })
      .select('_id')
      .lean();
    await createNotifications(
      moderators.map((moderator) => moderator._id),
      {
        type: 'report_received',
        title: 'There are new reports to review',
        titleKey: 'report.received',
        link: '/reports',
        groupKey: 'reports:open',
      }
    );
  } catch (error) {
    console.error('Failed to notify moderators of a report:', error);
  }
}

export async function createUserReport(
  reporter: IUser,
  username: string,
  input: { reason?: unknown; details?: unknown }
) {
  const reason = input.reason as UserReportReason;
  if (!USER_REPORT_REASONS.includes(reason)) {
    throw apiError('report.invalidReason', 400, 'A valid reason is required');
  }
  const details = readReportDetails(input.details);
  if (reason === 'other' && !details) throw detailsRequired();

  const reportedUser = await User.findOne({ username }).select('_id').lean();
  if (!reportedUser) throw apiError('user.notFound', 404, 'User not found');
  if (String(reportedUser._id) === String(reporter._id)) {
    throw apiError('report.self', 400, 'You cannot report yourself');
  }

  const alreadyReported = await Report.exists({
    reporter: reporter._id,
    reportedUser: reportedUser._id,
    status: 'open',
  });
  if (alreadyReported) {
    throw apiError(
      'report.alreadyOpen',
      409,
      'You already have an open report about this user'
    );
  }
  await assertOpenReportLimit(reporter._id);

  const report = await Report.create({
    reporter: reporter._id,
    targetType: 'user',
    reason,
    details,
    reportedUser: reportedUser._id,
  });
  await notifyModerators([reporter._id, reportedUser._id]);
  return report;
}

export async function createMediaReport(
  reporter: IUser,
  input: {
    mediaId?: unknown;
    mediaType?: unknown;
    reason?: unknown;
    details?: unknown;
    changes?: unknown;
  }
) {
  const reason = input.reason as MediaReportReason;
  if (!MEDIA_REPORT_REASONS.includes(reason)) {
    throw apiError('report.invalidReason', 400, 'A valid reason is required');
  }
  const details = readReportDetails(input.details);

  if (typeof input.mediaId !== 'string' || typeof input.mediaType !== 'string') {
    throw apiError('media.notFound', 404, 'Media not found');
  }
  const media = await MediaBase.findOne({
    contentId: input.mediaId,
    type: input.mediaType,
  });
  if (!media) throw apiError('media.notFound', 404, 'Media not found');

  const changes = parseMediaChanges(media, input.changes);
  if (!details && changes.length === 0) throw detailsRequired();
  await assertOpenReportLimit(reporter._id);

  const report = await Report.create({
    reporter: reporter._id,
    targetType: 'media',
    reason,
    details,
    media: {
      contentId: media.contentId,
      type: media.type,
      title: media.title.contentTitleNative,
    },
    changes,
  });
  await notifyModerators([reporter._id]);
  return report;
}

/** Moderators do not see or review reports about themselves. */
function visibleToModerator(viewer: IUser): FilterQuery<IReport> {
  return { reportedUser: { $ne: viewer._id } };
}

export async function listReports(
  viewer: IUser,
  query: { status?: unknown; targetType?: unknown; page?: unknown }
) {
  const page = Math.max(1, Number.parseInt(String(query.page), 10) || 1);
  const filter: FilterQuery<IReport> = visibleToModerator(viewer);
  if (REPORT_STATUSES.includes(query.status as ReportStatus)) {
    filter.status = query.status;
  }
  if (REPORT_TARGET_TYPES.includes(query.targetType as ReportTargetType)) {
    filter.targetType = query.targetType;
  }

  const [reports, total, openCount] = await Promise.all([
    Report.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate('reporter', 'username displayName avatar')
      .populate('reportedUser', 'username displayName avatar')
      .populate('reviewedBy', 'username')
      .lean(),
    Report.countDocuments(filter),
    Report.countDocuments({ ...visibleToModerator(viewer), status: 'open' }),
  ]);

  return {
    reports,
    page,
    totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    total,
    openCount,
  };
}

async function notifyReporter(
  report: IReport,
  reviewer: IUser,
  status: 'resolved' | 'dismissed'
) {
  if (!report.reporter || String(report.reporter) === String(reviewer._id)) return;

  if (report.targetType === 'user') {
    // Do not disclose the outcome or the moderator note to the reporter.
    await createNotification({
      recipient: report.reporter,
      type: 'report_resolved',
      title: 'Your report about a user was reviewed. Thank you for your help.',
      titleKey: 'report.userReviewed',
      entityType: 'report',
      entityId: String(report._id),
    });
    return;
  }
  if (!report.media) return;

  const { title, type, contentId } = report.media;
  const resolved = status === 'resolved';
  await createNotification({
    recipient: report.reporter,
    type: resolved ? 'report_resolved' : 'report_dismissed',
    title: resolved
      ? `Your report about "${title}" was accepted`
      : `Your report about "${title}" was dismissed`,
    titleKey: resolved ? 'report.mediaResolved' : 'report.mediaDismissed',
    body: report.reviewNote || undefined,
    link: `/${encodeURIComponent(type)}/${encodeURIComponent(contentId)}`,
    entityType: 'report',
    entityId: String(report._id),
    meta: { title },
  });
}

export async function reviewReport(
  reportId: string,
  reviewer: IUser,
  input: { action?: unknown; reviewNote?: unknown; applyFields?: unknown }
) {
  if (!Types.ObjectId.isValid(reportId)) {
    throw apiError('report.notFound', 404, 'Report not found');
  }
  if (input.action !== 'resolve' && input.action !== 'dismiss') {
    throw apiError(
      'report.invalidAction',
      400,
      'action must be "resolve" or "dismiss"'
    );
  }
  const reviewNote = readReportDetails(input.reviewNote);

  const report = await Report.findOne({
    _id: reportId,
    ...visibleToModerator(reviewer),
  }).lean<IReport>();
  if (!report) throw apiError('report.notFound', 404, 'Report not found');

  const alreadyReviewed = () =>
    apiError('report.alreadyReviewed', 409, 'This report was already reviewed');
  if (report.status !== 'open') throw alreadyReviewed();

  const applyFields =
    input.action === 'resolve' && Array.isArray(input.applyFields)
      ? input.applyFields
      : [];
  const accepted = report.changes.filter((change) =>
    applyFields.includes(change.field)
  );

  // Apply the edits first. A failure then leaves the report open.
  if (accepted.length > 0 && report.media) {
    const media = await MediaBase.findOne({
      contentId: report.media.contentId,
      type: report.media.type,
    });
    if (!media) throw apiError('media.notFound', 404, 'Media not found');
    await applyMediaUpdate(media, buildMediaUpdate(media, accepted));
  }

  const status = input.action === 'resolve' ? 'resolved' : 'dismissed';
  const reviewed = await Report.findOneAndUpdate(
    { _id: report._id, status: 'open' },
    {
      $set: {
        status,
        reviewedBy: reviewer._id,
        reviewedAt: new Date(),
        reviewNote,
        changes: report.changes.map((change) => ({
          ...change,
          applied: accepted.includes(change),
        })),
      },
    },
    { new: true }
  ).lean<IReport>();
  if (!reviewed) throw alreadyReviewed();

  await notifyReporter(reviewed, reviewer, status);
  return reviewed;
}
