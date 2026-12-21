export const VN_GUIDE_SOURCE_KINDS = ['imported', 'user'] as const;
export type VnGuideSourceKind = (typeof VN_GUIDE_SOURCE_KINDS)[number];

export const VN_GUIDE_QUALITIES = ['good', 'partial'] as const;
export type VnGuideQuality = (typeof VN_GUIDE_QUALITIES)[number];

export const VN_GUIDE_STEP_TYPES = [
  'choice',
  'scene',
  'map',
  'ending',
  'save',
  'load',
  'chapter',
  'route',
  'note',
] as const;
export type VnGuideStepType = (typeof VN_GUIDE_STEP_TYPES)[number];

/** Limit the step IDs of one progress change. */
export const MAX_VN_GUIDE_PROGRESS_IDS = 1000;

export interface IVnGuideStep {
  id: string;
  type: VnGuideStepType;
  text?: string;
  effects?: string[];
  alt?: string;
  optional?: boolean;
  alternative?: boolean;
  save?: string;
  note?: string;
  checkable: boolean;
}

export interface IVnGuideSummary {
  routes: number;
  choices: number;
  endings: number;
  saves: number;
  scenes: number;
}

export interface IVnGuideProgressChange {
  check: string[];
  uncheck: string[];
}

type StepIds = readonly {
  steps: readonly Pick<IVnGuideStep, 'id' | 'checkable'>[];
}[];

export function checkableStepIds(routes: StepIds): Set<string> {
  const ids = new Set<string>();
  for (const route of routes) {
    for (const step of route.steps) if (step.checkable) ids.add(step.id);
  }
  return ids;
}

/** Keep the saved IDs that the current version of the guide still has. */
export function currentCheckedIds(
  checked: readonly string[],
  checkable: ReadonlySet<string>
): string[] {
  return [...new Set(checked)].filter((id) => checkable.has(id));
}

/**
 * Read the body of a progress change.
 * Return null when a value is not a list of checkable step IDs, or when one ID is in both lists.
 */
export function parseVnGuideProgressChange(
  body: unknown,
  checkable: ReadonlySet<string>
): IVnGuideProgressChange | null {
  if (!body || typeof body !== 'object') return null;
  const { check = [], uncheck = [] } = body as Record<string, unknown>;
  if (!Array.isArray(check) || !Array.isArray(uncheck)) return null;
  if (check.length + uncheck.length > MAX_VN_GUIDE_PROGRESS_IDS) return null;
  const valid = (id: unknown) => typeof id === 'string' && checkable.has(id);
  if (!check.every(valid) || !uncheck.every(valid)) return null;
  const checkSet = new Set<string>(check);
  const uncheckSet = new Set<string>(uncheck);
  if ([...checkSet].some((id) => uncheckSet.has(id))) return null;
  return { check: [...checkSet], uncheck: [...uncheckSet] };
}

/**
 * Update pipeline of a progress change.
 * MongoDB rejects `$addToSet` and `$pull` on the same field in one update.
 * These set operations do the same work in one atomic and idempotent write.
 */
export function vnGuideProgressPipeline(
  mediaId: string,
  change: IVnGuideProgressChange
) {
  return [
    {
      $set: {
        mediaId: { $literal: mediaId },
        checked: {
          $setUnion: [
            {
              $setDifference: [
                { $ifNull: ['$checked', []] },
                { $literal: change.uncheck },
              ],
            },
            { $literal: change.check },
          ],
        },
        updatedAt: '$$NOW',
      },
    },
  ];
}
