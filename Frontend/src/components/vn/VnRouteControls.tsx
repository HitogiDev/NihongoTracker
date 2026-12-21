import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import Button from '../ui/Button';
import DropdownSelect from '../ui/DropdownSelect';
import { confirmDialog } from '../../utils/confirmDialog';
import { vnRouteLabel } from '../../utils/vnRoutes';
import {
  VN_ROUTE_BADGE,
  VN_ROUTE_TYPES,
  VN_SPOILER_LEVELS,
  type VnRouteActions,
} from '../../hooks/useVnRoutes';
import type { IVnRoute, VnRouteType } from '../../types';

interface VnRouteControlsProps {
  route: IVnRoute;
  actions: VnRouteActions;
  loggedIn: boolean;
}

/** Route status and actions: finished state, existence votes, and the type vote. */
export default function VnRouteControls({
  route,
  actions,
  loggedIn,
}: VnRouteControlsProps) {
  const { t, i18n } = useTranslation('media');
  const [editing, setEditing] = useState(false);
  const [type, setType] = useState<VnRouteType>(route.myVote?.type ?? route.type);
  const [spoiler, setSpoiler] = useState(route.myVote?.spoiler ?? route.spoiler);
  const myVote = route.myVote?.vote ?? 0;
  const busy = actions.vote.isPending || actions.toggleCompletion.isPending;

  const removeRoute = async () => {
    const confirmed = await confirmDialog(t('routes.deleteConfirm', { name: vnRouteLabel(route, t) }), {
      destructive: true,
      confirmLabel: t('routes.delete'),
    });
    if (confirmed) actions.remove.mutate(route);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className={VN_ROUTE_BADGE[route.type]}>{t(`routes.types.${route.type}`)}</span>
        {route.score <= 0 && (
          <span className="badge badge-warning badge-sm">{t('routes.disputed')}</span>
        )}
        <span className="text-xs text-base-content/70">
          {t('routes.completedBy', { count: route.completedCount })}
        </span>
        {route.charStats && (
          <span className="text-xs text-base-content/70">
            {t('routes.charStats', {
              chars: route.charStats.median.toLocaleString(i18n.language),
              count: route.charStats.readers,
            })}
          </span>
        )}
        {route.myChars > 0 && (
          <span className="text-xs text-base-content/70">
            {t('routes.myChars', { chars: route.myChars.toLocaleString(i18n.language) })}
          </span>
        )}
      </div>

      {loggedIn && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={route.completedByMe ? 'success' : undefined}
            appearance={route.completedByMe ? 'solid' : 'outline'}
            aria-pressed={route.completedByMe}
            disabled={busy}
            onClick={() => actions.toggleCompletion.mutate(route)}
          >
            <Check className="w-4 h-4" />
            {route.completedByMe ? t('routes.finished') : t('routes.markDone')}
          </Button>
          <div className="join">
            <button
              type="button"
              className={
                myVote === 1
                  ? 'join-item btn btn-success btn-sm'
                  : 'join-item btn btn-outline btn-sm'
              }
              aria-label={t('routes.voteUp')}
              aria-pressed={myVote === 1}
              disabled={busy}
              onClick={() =>
                actions.vote.mutate({ route, value: myVote === 1 ? null : 1 })
              }
            >
              <ThumbsUp className="w-4 h-4" />
              {route.score}
            </button>
            <button
              type="button"
              className={
                myVote === -1
                  ? 'join-item btn btn-error btn-sm'
                  : 'join-item btn btn-outline btn-sm'
              }
              aria-label={t('routes.voteDown')}
              aria-pressed={myVote === -1}
              disabled={busy}
              onClick={() =>
                actions.vote.mutate({ route, value: myVote === -1 ? null : -1 })
              }
            >
              <ThumbsDown className="w-4 h-4" />
            </button>
          </div>
          <Button size="sm" appearance="ghost" onClick={() => setEditing((value) => !value)}>
            {t('routes.editVote')}
          </Button>
          {route.canDelete && (
            <Button
              size="sm"
              appearance="ghost"
              shape="square"
              className="text-error"
              aria-label={t('routes.delete')}
              disabled={actions.remove.isPending}
              onClick={removeRoute}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          )}
        </div>
      )}

      {loggedIn && editing && (
        <div className="flex flex-wrap items-end gap-2">
          <DropdownSelect
            className="select select-sm w-40"
            aria-label={t('routes.type')}
            value={type}
            onChange={(event) => setType(event.target.value as VnRouteType)}
          >
            {VN_ROUTE_TYPES.map((value) => (
              <option key={value} value={value}>
                {t(`routes.types.${value}`)}
              </option>
            ))}
          </DropdownSelect>
          <DropdownSelect
            className="select select-sm w-40"
            aria-label={t('routes.spoiler')}
            value={spoiler}
            onChange={(event) => setSpoiler(Number(event.target.value))}
          >
            {VN_SPOILER_LEVELS.map((level) => (
              <option key={level} value={level}>
                {t(`routes.spoilerLevels.${level}`)}
              </option>
            ))}
          </DropdownSelect>
          <Button
            size="sm"
            variant="primary"
            loading={actions.vote.isPending}
            onClick={() =>
              actions.vote.mutate(
                { route, value: 1, details: { type, spoiler } },
                { onSuccess: () => setEditing(false) }
              )
            }
          >
            {t('routes.saveVote')}
          </Button>
        </div>
      )}
    </div>
  );
}
