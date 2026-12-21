import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Flag, FolderOpen } from 'lucide-react';
import Button from '../ui/Button';
import VnGuideStep from './VnGuideStep';
import { checkableSteps } from '../../utils/vnGuideProgress';
import type { VnRouteActions } from '../../hooks/useVnRoutes';
import type { IVnGuideRoute, IVnRoute } from '../../types';

/** A save ID, like "01" or "A02". Other values are free text of the guide. */
const SAVE_ID = /^[0-9A-Za-z]{1,4}$/;

interface VnGuideRouteProps {
  route: IVnGuideRoute;
  number: number;
  checked: ReadonlySet<string>;
  /** The site route of the character, when the guide route has one */
  vnRoute: IVnRoute | undefined;
  showSpoilers: boolean;
  loggedIn: boolean;
  actions: VnRouteActions;
  onToggle: (stepId: string, checked: boolean) => void;
}

/** One route of a guide. The steps render only while the route is open. */
export default function VnGuideRoute({
  route,
  number,
  checked,
  vnRoute,
  showSpoilers,
  loggedIn,
  actions,
  onToggle,
}: VnGuideRouteProps) {
  const { t } = useTranslation('media');
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const steps = useMemo(() => checkableSteps(route.steps), [route.steps]);
  const done = steps.filter((step) => checked.has(step.id)).length;
  const complete = steps.length > 0 && done === steps.length;
  const hidden = !showSpoilers && (vnRoute?.spoiler ?? 0) > 0;

  return (
    <li className="surface overflow-hidden">
      <button
        type="button"
        className="flex w-full items-center gap-3 p-4 text-left hover:bg-base-200"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="flex flex-wrap items-center gap-2">
            <span lang={hidden ? undefined : 'ja'} className="font-semibold wrap-anywhere">
              {hidden ? t('guide.hiddenRoute', { number }) : route.name}
            </span>
            {vnRoute?.completedByMe && (
              <span className="badge badge-success badge-sm">
                <Check className="w-3 h-3" aria-hidden="true" />
                {t('routes.finished')}
              </span>
            )}
          </span>
          {(route.startFrom || (!hidden && route.endings.length > 0)) && (
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-base-content/70">
              {route.startFrom && (
                <span className="inline-flex items-center gap-1.5">
                  <FolderOpen className="w-3 h-3 shrink-0" aria-hidden="true" />
                  {SAVE_ID.test(route.startFrom) ? (
                    t('guide.startFrom', { save: `セーブ${route.startFrom}` })
                  ) : (
                    <span lang="ja">{route.startFrom}</span>
                  )}
                </span>
              )}
              {!hidden && route.endings.length > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <Flag className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span lang="ja">{route.endings.join('、')}</span>
                </span>
              )}
            </span>
          )}
          {loggedIn && steps.length > 0 && (
            <span className="flex items-center gap-3">
              <progress
                className={`progress flex-1 ${complete ? 'progress-success' : 'progress-primary'}`}
                value={done}
                max={steps.length}
                aria-label={t('guide.progress')}
              />
              <span className="text-xs tabular-nums text-base-content/70">
                {done}/{steps.length}
              </span>
            </span>
          )}
        </span>
        <ChevronDown
          className={`w-5 h-5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {complete && vnRoute && !vnRoute.completedByMe && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 px-4 py-3">
          <p className="text-sm">{t('guide.routeDone')}</p>
          <Button
            size="sm"
            variant="primary"
            loading={actions.toggleCompletion.isPending}
            onClick={() => actions.toggleCompletion.mutate(vnRoute)}
          >
            {t('routes.markDone')}
          </Button>
        </div>
      )}

      {open && (
        <div id={panelId} className="flex flex-col border-t border-base-300 px-2 py-3 sm:px-4">
          {route.steps.map((step) => (
            <VnGuideStep
              key={step.id}
              step={step}
              checked={checked.has(step.id)}
              onToggle={onToggle}
            />
          ))}
        </div>
      )}
    </li>
  );
}
