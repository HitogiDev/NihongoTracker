import { useCallback, useMemo, useState } from 'react';
import { Link, Navigate, useOutletContext } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Eye, EyeOff, RotateCcw } from 'lucide-react';
import { toast } from 'react-toastify';
import Button from '../components/ui/Button';
import DropdownSelect from '../components/ui/DropdownSelect';
import QueryError from '../components/ui/QueryError';
import { PageLoader } from '../components/ui/Spinner';
import VnGuideRoute from '../components/vn/VnGuideRoute';
import { useVnGuide, useVnGuideList } from '../hooks/useVnGuides';
import { useVnRoutes } from '../hooks/useVnRoutes';
import { useUserDataStore } from '../store/userData';
import { confirmDialog } from '../utils/confirmDialog';
import { toggleVnGuideStep } from '../utils/vnGuideProgress';
import type { IVnGuideListItem, OutletMediaContextType } from '../types';

const PLATFORM_NAMES: Record<string, string> = {
  pc: 'PC',
  psp: 'PSP',
  vita: 'PS Vita',
  ps3: 'PS3',
  ps4: 'PS4',
  ps5: 'PS5',
  switch: 'Switch',
  xbox: 'Xbox',
};

/** Name each guide by site and platform. Add the title when two guides share both. */
function guideLabels(guides: readonly IVnGuideListItem[]): Map<string, string> {
  const base = (guide: IVnGuideListItem) =>
    `${guide.source.siteName} · ${PLATFORM_NAMES[guide.source.platform] ?? guide.source.platform}`;
  return new Map(
    guides.map((guide) => {
      const label = base(guide);
      const repeated = guides.filter((other) => base(other) === label).length > 1;
      return [guide.guideId, repeated ? `${label} · ${guide.title}` : label];
    })
  );
}

export default function MediaGuide() {
  const { t } = useTranslation('media');
  const { mediaDocument } = useOutletContext<OutletMediaContextType>();
  const { user } = useUserDataStore();
  const loggedIn = Boolean(user);
  const isVn = mediaDocument?.type === 'vn';
  const mediaId = isVn ? mediaDocument?.contentId : undefined;

  const list = useVnGuideList(mediaId);
  const guides = useMemo(() => list.data?.guides ?? [], [list.data]);
  const labels = useMemo(() => guideLabels(guides), [guides]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showSpoilers, setShowSpoilers] = useState(false);
  const [showAdult, setShowAdult] = useState(false);

  // Open the guide that the user follows.
  const current =
    guides.find((guide) => guide.guideId === selectedId) ??
    guides.reduce<IVnGuideListItem | undefined>(
      (best, guide) => (!best || (guide.progress ?? 0) > (best.progress ?? 0) ? guide : best),
      undefined
    );
  const guideId = current?.guideId;
  const { query, reset } = useVnGuide(guideId);
  const guide = query.data;
  const checked = useMemo(() => new Set(guide?.checked ?? []), [guide?.checked]);

  const routeActions = useVnRoutes(mediaId);
  const vnRoutes = useMemo(
    () => new Map((routeActions.query.data?.routes ?? []).map((route) => [route._id, route])),
    [routeActions.query.data]
  );

  const toggle = useCallback(
    (stepId: string, value: boolean) => {
      if (!guideId) return;
      if (!loggedIn) {
        toast.info(t('guide.signInToTrack'));
        return;
      }
      // Keep this guide open when its progress drops below another guide.
      setSelectedId(guideId);
      toggleVnGuideStep(guideId, stepId, value);
    },
    [guideId, loggedIn, t]
  );

  if (mediaDocument && !isVn) return <Navigate to=".." replace />;
  if (!mediaDocument || list.isLoading) return <PageLoader />;
  if (list.isError) return <QueryError error={list.error} onRetry={() => list.refetch()} />;

  const resetProgress = async () => {
    const confirmed = await confirmDialog(t('guide.resetConfirm'), {
      destructive: true,
      confirmLabel: t('guide.reset'),
    });
    if (confirmed) reset.mutate();
  };

  const blurAdult = user?.settings?.blurAdultContent ?? true;
  const adultGate = Boolean(guide?.isAdult) && blurAdult && !showAdult;
  // Hidden names need the route data. Wait for it, so a name does not show for a moment.
  const routesReady = !routeActions.query.isLoading;

  return (
    <main className="container mx-auto max-w-4xl px-4 py-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t('guide.title')}</h1>
        <Button
          size="sm"
          appearance="ghost"
          aria-pressed={showSpoilers}
          onClick={() => setShowSpoilers((value) => !value)}
        >
          {showSpoilers ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          {showSpoilers ? t('routes.hideSpoilers') : t('routes.showSpoilers')}
        </Button>
      </div>

      {!current && <p className="text-base-content/70">{t('guide.empty')}</p>}

      {current && (
        <div className="flex flex-col gap-4">
          {guides.length > 1 && (
            <DropdownSelect
              className="select w-full"
              aria-label={t('guide.choose')}
              value={current.guideId}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {guides.map((entry) => (
                <option key={entry.guideId} value={entry.guideId}>
                  {labels.get(entry.guideId)}
                  {entry.progress ? ` (${entry.progress}%)` : ''}
                </option>
              ))}
            </DropdownSelect>
          )}

          <div className="surface-muted flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0 text-sm">
              <p>
                {t('guide.source')}{' '}
                <a
                  href={current.source.homepage}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link font-medium"
                  lang="ja"
                >
                  {current.source.siteName}
                </a>
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-base-content/70">
                {t('guide.summary', {
                  routes: current.summary.routes,
                  choices: current.summary.choices,
                  endings: current.summary.endings,
                })}
                {current.quality === 'partial' && (
                  <span className="badge badge-warning badge-soft badge-sm">
                    {t('guide.partial')}
                  </span>
                )}
                {current.hidden && (
                  <span className="badge badge-error badge-soft badge-sm">
                    {t('guide.hiddenGuide')}
                  </span>
                )}
              </div>
            </div>
            <a
              href={current.source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-outline btn-sm"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              {t('guide.original')}
            </a>
          </div>

          {!loggedIn && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <p>{t('guide.signInToTrack')}</p>
              <Link to="/login" className="btn btn-primary btn-sm">
                {t('guide.signIn')}
              </Link>
            </div>
          )}

          {query.isError && !guide && (
            <QueryError error={query.error} onRetry={() => query.refetch()} />
          )}
          {!guide && !query.isError && <PageLoader />}

          {guide && adultGate && (
            <div className="surface flex flex-col items-center gap-3 p-8 text-center">
              <p>{t('guide.adultWarning')}</p>
              <Button size="sm" variant="primary" onClick={() => setShowAdult(true)}>
                {t('guide.showAdult')}
              </Button>
            </div>
          )}

          {guide && !adultGate && routesReady && (
            <>
              <ol className="flex flex-col gap-3">
                {guide.routes.map((route, index) => (
                  <VnGuideRoute
                    key={`${guide.guideId}:${route.id}`}
                    route={route}
                    number={index + 1}
                    checked={checked}
                    vnRoute={route.vnRoute ? vnRoutes.get(route.vnRoute) : undefined}
                    showSpoilers={showSpoilers}
                    loggedIn={loggedIn}
                    actions={routeActions}
                    onToggle={toggle}
                  />
                ))}
              </ol>
              {checked.size > 0 && (
                <Button
                  size="sm"
                  appearance="ghost"
                  className="self-end"
                  loading={reset.isPending}
                  onClick={resetProgress}
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  {t('guide.reset')}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </main>
  );
}
