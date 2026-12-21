import axios from 'axios';
import { toast } from 'react-toastify';
import queryClient from '../queryClient';
import { resetVnGuideProgressFn, saveVnGuideProgressFn } from '../api/vnGuidesApi';
import { useUserDataStore } from '../store/userData';
import { getApiErrorMessage } from './apiError';
import type { IVnGuide, IVnGuideListResponse, IVnGuideStep } from '../types';

const SAVE_DELAY_MS = 800;
/** The server accepts at most 1000 step IDs in one request. */
const MAX_STEPS_PER_SAVE = 1000;

/**
 * Changes of one guide that the server does not have yet.
 * They live outside the components, so they survive when the user leaves the tab.
 */
interface GuideChanges {
  userId: string;
  /** New state of each step since the last save */
  pending: Map<string, boolean>;
  sending: Map<string, boolean>;
  timer?: ReturnType<typeof setTimeout>;
  /** Saves and resets of one guide run in order. */
  queue: Promise<void>;
}

const changesByGuide = new Map<string, GuideChanges>();

export const vnGuideQueryKey = (guideId: string | undefined) => ['vnGuide', guideId];
export const vnGuidesQueryKey = (mediaId: string | undefined) => ['vnGuides', mediaId];

export function checkableSteps(steps: readonly IVnGuideStep[]): IVnGuideStep[] {
  return steps.filter((step) => step.checkable);
}

export function applyStepChanges(
  checked: readonly string[],
  changes: Iterable<[string, boolean]>
): string[] {
  const result = new Set(checked);
  for (const [id, value] of changes) {
    if (value) result.add(id);
    else result.delete(id);
  }
  return [...result];
}

function getChanges(guideId: string): GuideChanges | null {
  const userId = useUserDataStore.getState().user?._id;
  if (!userId) return null;
  const current = changesByGuide.get(guideId);
  if (current?.userId === userId) return current;
  clearTimeout(current?.timer);
  const changes: GuideChanges = {
    userId,
    pending: new Map(),
    sending: new Map(),
    queue: Promise.resolve(),
  };
  changesByGuide.set(guideId, changes);
  return changes;
}

const isCurrent = (guideId: string, changes: GuideChanges) =>
  changesByGuide.get(guideId) === changes &&
  useUserDataStore.getState().user?._id === changes.userId;

/** Add the unsaved changes to a server response, so a refetch does not undo a click. */
export function withUnsavedSteps(guide: IVnGuide): IVnGuide {
  const changes = getChanges(guide.guideId);
  if (!changes || !guide.checked) return guide;
  return {
    ...guide,
    checked: applyStepChanges(guide.checked, [...changes.sending, ...changes.pending]),
  };
}

/** Update the open guide and its percentage in the guide list. */
function setChecked(guideId: string, update: (checked: string[]) => string[]) {
  const guide = queryClient.setQueryData<IVnGuide>(
    vnGuideQueryKey(guideId),
    (current) => current && { ...current, checked: update(current.checked ?? []) }
  );
  if (!guide) return;
  const total = guide.routes.reduce(
    (sum, route) => sum + checkableSteps(route.steps).length,
    0
  );
  const progress = total ? Math.floor(((guide.checked?.length ?? 0) / total) * 100) : 0;
  queryClient.setQueryData<IVnGuideListResponse>(
    vnGuidesQueryKey(guide.mediaId),
    (current) =>
      current && {
        guides: current.guides.map((entry) =>
          entry.guideId === guideId ? { ...entry, progress } : entry
        ),
      }
  );
}

async function save(guideId: string, changes: GuideChanges, pageIsClosing: boolean) {
  while (changes.pending.size > 0 && isCurrent(guideId, changes)) {
    const batch = [...changes.pending].slice(0, MAX_STEPS_PER_SAVE);
    batch.forEach(([id]) => changes.pending.delete(id));
    changes.sending = new Map(batch);
    try {
      const saved = await saveVnGuideProgressFn(
        guideId,
        {
          check: batch.filter(([, value]) => value).map(([id]) => id),
          uncheck: batch.filter(([, value]) => !value).map(([id]) => id),
        },
        pageIsClosing
      );
      changes.sending = new Map();
      if (!isCurrent(guideId, changes)) return;
      // A refetch that started before this save has the old steps.
      await queryClient.cancelQueries({ queryKey: vnGuideQueryKey(guideId) });
      if (saved) setChecked(guideId, () => applyStepChanges(saved, changes.pending));
    } catch (error) {
      changes.sending = new Map();
      if (axios.isCancel(error) || !isCurrent(guideId, changes)) return;
      // Each entry is a real change, so the opposite value restores the saved state.
      const restored = batch
        .filter(([id]) => !changes.pending.has(id))
        .map(([id, value]): [string, boolean] => [id, !value]);
      setChecked(guideId, (checked) => applyStepChanges(checked, restored));
      toast.error(getApiErrorMessage(error));
    }
  }
}

export function flushVnGuideProgress(guideId: string, pageIsClosing = false) {
  const changes = changesByGuide.get(guideId);
  if (!changes || changes.pending.size === 0) return;
  clearTimeout(changes.timer);
  changes.queue = changes.queue.then(() => save(guideId, changes, pageIsClosing));
}

export function toggleVnGuideStep(guideId: string, stepId: string, checked: boolean) {
  const changes = getChanges(guideId);
  if (!changes) return;
  // Two quick clicks on one step cancel each other.
  if (changes.pending.has(stepId)) changes.pending.delete(stepId);
  else changes.pending.set(stepId, checked);

  void queryClient.cancelQueries({ queryKey: vnGuideQueryKey(guideId) });
  setChecked(guideId, (current) => applyStepChanges(current, [[stepId, checked]]));
  clearTimeout(changes.timer);
  changes.timer = setTimeout(() => flushVnGuideProgress(guideId), SAVE_DELAY_MS);
}

export async function resetVnGuideProgress(guideId: string) {
  const changes = getChanges(guideId);
  if (!changes) return;
  clearTimeout(changes.timer);
  changes.pending.clear();
  const reset = changes.queue.then(() => resetVnGuideProgressFn(guideId));
  changes.queue = reset.catch(() => undefined);
  await reset;
  if (!isCurrent(guideId, changes)) return;
  await queryClient.cancelQueries({ queryKey: vnGuideQueryKey(guideId) });
  setChecked(guideId, () => applyStepChanges([], changes.pending));
}
