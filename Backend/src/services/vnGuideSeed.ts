import type { IVnGuideRoute, IVnGuideSource } from '../models/vnGuide.model.js';
import {
  IVnGuideStep,
  IVnGuideSummary,
  VN_GUIDE_QUALITIES,
  VN_GUIDE_STEP_TYPES,
  VnGuideQuality,
  VnGuideStepType,
} from './vnGuides.js';

export interface IVnGuideSeedRecord {
  guideId: string;
  mediaId: string;
  title: string;
  source: Omit<IVnGuideSource, 'kind'>;
  quality: VnGuideQuality;
  summary: IVnGuideSummary;
  routes: Omit<IVnGuideRoute, 'vnRoute'>[];
}

/** Fields that an import replaces. `hidden` and the user progress are not here. */
export interface IVnGuideSeedContent
  extends Omit<IVnGuideSeedRecord, 'source' | 'routes'> {
  source: IVnGuideSource;
  routes: (Omit<IVnGuideRoute, 'vnRoute'> & { vnRoute: string | null })[];
}

export type VnGuideSeedSkip =
  | 'source'
  | 'quality'
  | 'vnNotFound'
  | 'duplicate'
  | 'invalid';

export interface IVnGuideSeedPlanInput {
  records: readonly (IVnGuideSeedRecord | null)[];
  /** Sources that the operator named. An empty list imports nothing. */
  sources: readonly string[];
  /** `good` leaves out partial guides. `partial` accepts both. */
  quality: VnGuideQuality;
  existingVnIds: ReadonlySet<string>;
  existingGuideIds: ReadonlySet<string>;
  /** Route ID for each `vnGuideRouteKey` */
  routes: ReadonlyMap<string, string>;
}

export interface IVnGuideSeedPlan {
  create: IVnGuideSeedContent[];
  update: IVnGuideSeedContent[];
  linkedRoutes: number;
  skipped: Record<VnGuideSeedSkip, number>;
}

export function vnGuideRouteKey(mediaId: string, characterId: string): string {
  return `${mediaId}:${characterId}`;
}

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;
const textOrNull = (value: unknown) => (isText(value) ? value : null);
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const count = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
const isWebUrl = (value: unknown): value is string =>
  isText(value) && /^https?:\/\//.test(value);

function parseStep(value: unknown): IVnGuideStep | null {
  if (!isObject(value) || !isText(value.id)) return null;
  if (!VN_GUIDE_STEP_TYPES.includes(value.type as VnGuideStepType)) return null;
  const step: IVnGuideStep = {
    id: value.id,
    type: value.type as VnGuideStepType,
    checkable: value.checkable === true,
  };
  if (isText(value.text)) step.text = value.text;
  if (isText(value.alt)) step.alt = value.alt;
  if (isText(value.save)) step.save = value.save;
  if (isText(value.note)) step.note = value.note;
  if (value.optional === true) step.optional = true;
  if (value.alternative === true) step.alternative = true;
  if (Array.isArray(value.effects)) {
    const effects = value.effects.filter(isText);
    if (effects.length) step.effects = effects;
  }
  return step;
}

function parseRoute(value: unknown): IVnGuideSeedRecord['routes'][number] | null {
  if (!isObject(value) || !isText(value.id) || !isText(value.name)) return null;
  if (!Array.isArray(value.steps)) return null;
  const steps = value.steps.map(parseStep);
  if (steps.some((step) => step === null)) return null;
  return {
    id: value.id,
    order: count(value.order),
    name: value.name,
    characterId: textOrNull(value.characterId),
    startFrom: textOrNull(value.startFrom),
    endings: Array.isArray(value.endings) ? value.endings.filter(isText) : [],
    steps: steps as IVnGuideStep[],
  };
}

export function parseVnGuideSeedRecord(value: unknown): IVnGuideSeedRecord | null {
  if (!isObject(value) || !isText(value.guideId) || !isText(value.title)) return null;
  if (!isText(value.mediaId) || !/^v\d+$/.test(value.mediaId)) return null;
  if (!VN_GUIDE_QUALITIES.includes(value.quality as VnGuideQuality)) return null;
  const { source, summary, routes } = value;
  // The page must always show and link the source, so a guide without it is not valid.
  if (!isObject(source) || !isText(source.key) || !isText(source.siteName)) return null;
  if (!isWebUrl(source.url) || !isWebUrl(source.homepage)) return null;
  if (!Array.isArray(routes)) return null;
  const parsedRoutes = routes.map(parseRoute);
  if (!parsedRoutes.length || parsedRoutes.some((route) => route === null)) return null;
  const counts = isObject(summary) ? summary : {};
  return {
    guideId: value.guideId,
    mediaId: value.mediaId,
    title: value.title,
    source: {
      key: source.key,
      siteName: source.siteName,
      homepage: source.homepage,
      url: source.url,
      platform: textOrNull(source.platform) ?? 'pc',
    },
    quality: value.quality as VnGuideQuality,
    summary: {
      routes: count(counts.routes),
      choices: count(counts.choices),
      endings: count(counts.endings),
      saves: count(counts.saves),
      scenes: count(counts.scenes),
    },
    routes: parsedRoutes as IVnGuideSeedRecord['routes'],
  };
}

/** Decide which guides of one batch to create or update. */
export function planVnGuideSeed(input: IVnGuideSeedPlanInput): IVnGuideSeedPlan {
  const plan: IVnGuideSeedPlan = {
    create: [],
    update: [],
    linkedRoutes: 0,
    skipped: { source: 0, quality: 0, vnNotFound: 0, duplicate: 0, invalid: 0 },
  };
  const seen = new Set<string>();
  for (const record of input.records) {
    if (!record) {
      plan.skipped.invalid += 1;
    } else if (!input.sources.includes(record.source.key)) {
      plan.skipped.source += 1;
    } else if (input.quality === 'good' && record.quality !== 'good') {
      plan.skipped.quality += 1;
    } else if (!input.existingVnIds.has(record.mediaId)) {
      plan.skipped.vnNotFound += 1;
    } else if (seen.has(record.guideId)) {
      plan.skipped.duplicate += 1;
    } else {
      seen.add(record.guideId);
      const content: IVnGuideSeedContent = {
        ...record,
        source: { kind: 'imported', ...record.source },
        routes: record.routes.map((route) => ({
          ...route,
          vnRoute: route.characterId
            ? (input.routes.get(vnGuideRouteKey(record.mediaId, route.characterId)) ??
              null)
            : null,
        })),
      };
      plan.linkedRoutes += content.routes.filter((route) => route.vnRoute).length;
      if (input.existingGuideIds.has(record.guideId)) plan.update.push(content);
      else plan.create.push(content);
    }
  }
  return plan;
}

/** Upsert that replaces the content of a guide and keeps `hidden`. */
export function vnGuideSeedOperation(content: IVnGuideSeedContent) {
  const { guideId, ...fields } = content;
  return {
    updateOne: {
      filter: { guideId },
      update: { $set: fields, $setOnInsert: { hidden: false, author: null } },
      upsert: true,
    },
  };
}
