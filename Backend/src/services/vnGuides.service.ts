import { Types } from 'mongoose';
import { MediaBase } from '../models/media.model.js';
import VnGuide, {
  IVnGuide,
  IVnGuideRoute,
  IVnGuideSource,
} from '../models/vnGuide.model.js';
import VnGuideProgress from '../models/vnGuideProgress.model.js';
import { apiError } from '../i18n/errorCodes.js';
import { IUser, userRoles } from '../types.js';
import {
  IVnGuideSummary,
  VnGuideQuality,
  checkableStepIds,
  currentCheckedIds,
  parseVnGuideProgressChange,
  vnGuideProgressPipeline,
} from './vnGuides.js';

export interface IVnGuideListItem {
  guideId: string;
  title: string;
  source: IVnGuideSource;
  quality: VnGuideQuality;
  summary: IVnGuideSummary;
  routes: { id: string; name: string; vnRoute: string | null }[];
  hidden: boolean;
  /** Percentage of checked steps. Null without a session. */
  progress: number | null;
}

export interface IVnGuideListResponse {
  guides: IVnGuideListItem[];
}

export interface IVnGuideView {
  guideId: string;
  mediaId: string;
  title: string;
  source: IVnGuideSource;
  author: string | null;
  quality: VnGuideQuality;
  summary: IVnGuideSummary;
  routes: (Omit<IVnGuideRoute, 'vnRoute'> & { vnRoute: string | null })[];
  hidden: boolean;
  isAdult: boolean;
  /** Null without a session */
  checked: string[] | null;
}

type GuideSteps = Pick<IVnGuide, 'guideId' | 'mediaId' | 'hidden'> & {
  routes: Pick<IVnGuideRoute, 'steps'>[];
};

const STEP_ID_FIELDS = 'guideId mediaId hidden routes.steps.id routes.steps.checkable';

function isModerator(user: IUser | undefined): boolean {
  return Boolean(
    user?.roles?.includes(userRoles.admin) || user?.roles?.includes(userRoles.mod)
  );
}

async function findVn(mediaId: string): Promise<{ isAdult: boolean }> {
  const media = /^v\d+$/.test(mediaId)
    ? await MediaBase.findOne({ contentId: mediaId, type: 'vn' })
        .select('isAdult')
        .lean<{ isAdult?: boolean }>()
    : null;
  if (!media) throw apiError('vnGuide.mediaNotFound', 404, 'Visual novel not found');
  return { isAdult: Boolean(media.isAdult) };
}

/** Guides of adult VNs have explicit text, so a user who hides adult works gets none. */
function hidesAdultGuide(isAdult: boolean, viewer: IUser | undefined): boolean {
  return isAdult && viewer?.settings?.hideAdultFromSearch === true;
}

async function findGuide<T extends { mediaId: string; hidden: boolean }>(
  guideId: string,
  viewer: IUser | undefined,
  fields = ''
): Promise<{ guide: T; isAdult: boolean }> {
  const guide = await VnGuide.findOne({ guideId }).select(fields).lean<T>();
  if (!guide || (guide.hidden && !isModerator(viewer))) {
    throw apiError('vnGuide.notFound', 404, 'Guide not found');
  }
  const { isAdult } = await findVn(guide.mediaId);
  if (hidesAdultGuide(isAdult, viewer)) {
    throw apiError('vnGuide.adultHidden', 403, 'Your settings hide adult content');
  }
  return { guide, isAdult };
}

/** Percentage of checked steps for the guides that the viewer started. */
async function getViewerProgress(
  mediaId: string,
  viewer: IUser
): Promise<Map<string, number>> {
  const entries = await VnGuideProgress.find({ user: viewer._id, mediaId })
    .select('guideId checked')
    .lean<{ guideId: string; checked: string[] }[]>();
  const started = entries.filter((entry) => entry.checked.length > 0);
  if (started.length === 0) return new Map();

  const guides = await VnGuide.find({
    guideId: { $in: started.map((entry) => entry.guideId) },
  })
    .select(STEP_ID_FIELDS)
    .lean<GuideSteps[]>();
  const checkedByGuide = new Map(
    started.map((entry) => [entry.guideId, entry.checked])
  );
  return new Map(
    guides.map((guide) => {
      const checkable = checkableStepIds(guide.routes);
      const checked = currentCheckedIds(
        checkedByGuide.get(guide.guideId) ?? [],
        checkable
      );
      const percent = checkable.size ? (checked.length / checkable.size) * 100 : 0;
      return [guide.guideId, Math.floor(percent)];
    })
  );
}

export async function listVnGuides(
  mediaId: string,
  viewer?: IUser
): Promise<IVnGuideListResponse> {
  const { isAdult } = await findVn(mediaId);
  if (hidesAdultGuide(isAdult, viewer)) return { guides: [] };

  const [guides, progress] = await Promise.all([
    VnGuide.find({
      mediaId,
      ...(isModerator(viewer) ? {} : { hidden: { $ne: true } }),
    })
      .select(
        '-_id guideId title source quality summary hidden routes.id routes.name routes.vnRoute'
      )
      .sort({ 'source.siteName': 1, 'source.platform': 1, guideId: 1 })
      .lean<IVnGuide[]>(),
    viewer ? getViewerProgress(mediaId, viewer) : null,
  ]);
  return {
    guides: guides.map((guide) => ({
      guideId: guide.guideId,
      title: guide.title,
      source: guide.source,
      quality: guide.quality,
      summary: guide.summary,
      routes: guide.routes.map((route) => ({
        id: route.id,
        name: route.name,
        vnRoute: route.vnRoute ? String(route.vnRoute) : null,
      })),
      hidden: Boolean(guide.hidden),
      progress: progress ? (progress.get(guide.guideId) ?? 0) : null,
    })),
  };
}

export async function getVnGuide(
  guideId: string,
  viewer?: IUser
): Promise<IVnGuideView> {
  const { guide, isAdult } = await findGuide<IVnGuide>(guideId, viewer);
  const progress = viewer
    ? await VnGuideProgress.findOne({ user: viewer._id, guideId })
        .select('checked')
        .lean<{ checked: string[] }>()
    : null;
  return {
    guideId: guide.guideId,
    mediaId: guide.mediaId,
    title: guide.title,
    source: guide.source,
    author: guide.author ? String(guide.author) : null,
    quality: guide.quality,
    summary: guide.summary,
    routes: guide.routes.map((route) => ({
      ...route,
      vnRoute: route.vnRoute ? String(route.vnRoute) : null,
    })),
    hidden: Boolean(guide.hidden),
    isAdult,
    checked: viewer
      ? currentCheckedIds(progress?.checked ?? [], checkableStepIds(guide.routes))
      : null,
  };
}

export async function updateVnGuideProgress(
  guideId: string,
  user: IUser,
  body: unknown
): Promise<{ checked: string[] }> {
  const { guide } = await findGuide<GuideSteps>(guideId, user, STEP_ID_FIELDS);
  const checkable = checkableStepIds(guide.routes);
  const change = parseVnGuideProgressChange(body, checkable);
  if (!change) {
    throw apiError(
      'vnGuide.invalidSteps',
      400,
      'The change has steps that cannot be checked'
    );
  }

  const save = () =>
    VnGuideProgress.findOneAndUpdate(
      { user: user._id, guideId },
      vnGuideProgressPipeline(guide.mediaId, change),
      { upsert: true, new: true }
    ).lean<{ checked: string[] }>();
  let progress: { checked: string[] } | null;
  try {
    progress = await save();
  } catch (error) {
    // Two first changes at the same time can both try to insert. The second attempt updates.
    if ((error as { code?: number }).code !== 11000) throw error;
    progress = await save();
  }
  return { checked: currentCheckedIds(progress?.checked ?? [], checkable) };
}

/** Skip the guide checks, so users can always delete their own progress. */
export async function resetVnGuideProgress(
  guideId: string,
  user: IUser
): Promise<void> {
  await VnGuideProgress.deleteOne({ user: user._id, guideId });
}

export async function deleteVnGuideDataForUser(userId: Types.ObjectId): Promise<void> {
  await VnGuideProgress.deleteMany({ user: userId });
}
