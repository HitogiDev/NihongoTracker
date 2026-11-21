import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import {
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  GitBranch,
  Pencil,
  Plus,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import {
  createVnRouteFn,
  deleteVnRouteFn,
  getVnRoutesFn,
  removeVnRouteVoteFn,
  setVnRouteCompletionFn,
  voteVnRouteFn,
} from '../api/vnRoutesApi';
import { useUserDataStore } from '../store/userData';
import { getApiErrorMessage } from '../utils/apiError';
import { confirmDialog } from '../utils/confirmDialog';
import type { IVnCharacter, IVnRoute, VnRouteType } from '../types';
import Modal from './ui/Modal';
import Button from './ui/Button';
import Field from './ui/Field';
import Spinner from './ui/Spinner';
import QueryError from './ui/QueryError';
import DropdownSelect from './ui/DropdownSelect';

const ROUTE_TYPES: VnRouteType[] = ['main', 'true', 'side', 'bonus', 'other'];
const SPOILER_LEVELS = [0, 1, 2] as const;

const TYPE_BADGE: Record<VnRouteType, string> = {
  main: 'badge badge-primary badge-sm',
  true: 'badge badge-secondary badge-sm',
  side: 'badge badge-accent badge-sm',
  bonus: 'badge badge-info badge-sm',
  other: 'badge badge-ghost badge-sm',
};

interface VnRoutesCardProps {
  mediaId: string;
  blurAdult: boolean;
}

interface RouteDraft {
  name: string;
  characterId: string | null;
  type: VnRouteType;
  spoiler: number;
}

const EMPTY_DRAFT: RouteDraft = {
  name: '',
  characterId: null,
  type: 'main',
  spoiler: 0,
};

function CharacterAvatar({
  character,
  name,
  blur,
}: {
  character: IVnCharacter | null;
  name: string;
  blur: boolean;
}) {
  if (character?.image) {
    return (
      <div className="avatar">
        <div className="w-9 rounded-full bg-base-300">
          <img
            src={character.image}
            alt=""
            loading="lazy"
            className={`object-cover object-top ${blur ? 'blur-sm' : ''}`}
          />
        </div>
      </div>
    );
  }
  return (
    <div className="avatar avatar-placeholder">
      <div className="w-9 rounded-full bg-base-300 text-base-content">
        <span className="text-sm">{name.slice(0, 1).toUpperCase()}</span>
      </div>
    </div>
  );
}

/**
 * Show the routes of a VN. Users add routes, vote on whether each exists and on
 * its type and spoiler level, like VNDB tags, and mark the routes they finished.
 */
export default function VnRoutesCard({ mediaId, blurAdult }: VnRoutesCardProps) {
  const { t } = useTranslation('media');
  const { user } = useUserDataStore();
  const queryClient = useQueryClient();
  const queryKey = ['vnRoutes', mediaId];

  const [showSpoilers, setShowSpoilers] = useState(false);
  const [showDisputed, setShowDisputed] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<RouteDraft>(EMPTY_DRAFT);
  const [nameError, setNameError] = useState<string | null>(null);
  const [votingRoute, setVotingRoute] = useState<IVnRoute | null>(null);
  const [voteDraft, setVoteDraft] = useState({ type: 'main' as VnRouteType, spoiler: 0 });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey,
    queryFn: () => getVnRoutesFn(mediaId),
    staleTime: 60_000,
  });

  const onError = (error: unknown) => toast.error(getApiErrorMessage(error));
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const createMutation = useMutation({
    mutationFn: () =>
      createVnRouteFn(mediaId, {
        name: draft.name.trim(),
        characterId: draft.characterId,
        type: draft.type,
        spoiler: draft.spoiler,
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKey, result);
      setAddOpen(false);
      setDraft(EMPTY_DRAFT);
      toast.success(t('routes.added'));
    },
    onError,
  });

  const voteMutation = useMutation({
    mutationFn: ({
      route,
      vote,
      details,
    }: {
      route: IVnRoute;
      vote: 1 | -1 | null;
      details?: { type: VnRouteType; spoiler: number };
    }) =>
      vote === null
        ? removeVnRouteVoteFn(route._id)
        : voteVnRouteFn(route._id, vote, details),
    onSuccess: () => {
      setVotingRoute(null);
      return refresh();
    },
    onError,
  });

  const completionMutation = useMutation({
    mutationFn: (route: IVnRoute) =>
      setVnRouteCompletionFn(route._id, !route.completedByMe),
    onSuccess: refresh,
    onError,
  });

  const deleteMutation = useMutation({
    mutationFn: (route: IVnRoute) => deleteVnRouteFn(route._id),
    onSuccess: refresh,
    onError,
  });

  const routes = data?.routes ?? [];
  const accepted = routes.filter((route) => route.score > 0);
  const disputed = routes.filter((route) => route.score <= 0);
  const suggestions = (data?.suggestions ?? []).filter(
    (character) => showSpoilers || character.spoiler === 0
  );
  const completedCount = accepted.filter((route) => route.completedByMe).length;
  const busy = voteMutation.isPending || completionMutation.isPending;

  const openAdd = (character?: IVnCharacter) => {
    setDraft({
      ...EMPTY_DRAFT,
      name: character?.name ?? '',
      characterId: character?.id ?? null,
    });
    setNameError(null);
    setAddOpen(true);
  };

  const submitAdd = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim()) {
      setNameError(t('routes.nameRequired'));
      return;
    }
    setNameError(null);
    createMutation.mutate();
  };

  const openVote = (route: IVnRoute) => {
    setVoteDraft({
      type: route.myVote?.type ?? route.type,
      spoiler: route.myVote?.spoiler ?? route.spoiler,
    });
    setVotingRoute(route);
  };

  const removeRoute = async (route: IVnRoute) => {
    const confirmed = await confirmDialog(t('routes.deleteConfirm', { name: route.name }), {
      destructive: true,
      confirmLabel: t('routes.delete'),
    });
    if (confirmed) deleteMutation.mutate(route);
  };

  const renderRoute = (route: IVnRoute) => {
    const hidden = route.spoiler > 0 && !showSpoilers;
    const myVote = route.myVote?.vote ?? 0;
    return (
      <li key={route._id} className="flex items-center gap-3 py-2">
        {user && (
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-circle"
            aria-label={
              route.completedByMe ? t('routes.markNotDone') : t('routes.markDone')
            }
            aria-pressed={route.completedByMe}
            disabled={busy}
            onClick={() => completionMutation.mutate(route)}
          >
            {route.completedByMe ? (
              <CheckCircle2 className="w-5 h-5 text-success" />
            ) : (
              <Circle className="w-5 h-5 text-base-content/70" />
            )}
          </button>
        )}
        <CharacterAvatar
          character={hidden ? null : route.character}
          name={hidden ? '?' : route.name}
          blur={blurAdult && Boolean(route.character?.isAdultImage)}
        />
        <div className="min-w-0 flex-1">
          {hidden ? (
            <button
              type="button"
              className="text-sm text-base-content/70 underline decoration-dotted"
              onClick={() => setShowSpoilers(true)}
            >
              {t('routes.spoilerHidden')}
            </button>
          ) : (
            <p className="font-medium truncate">{route.name}</p>
          )}
          <p className="text-xs text-base-content/70">
            {t('routes.completedBy', { count: route.completedCount })}
          </p>
        </div>
        <div className="flex items-center">
          {user && (
            <button
              type="button"
              className={`btn btn-ghost btn-xs btn-square ${myVote === 1 ? 'text-success' : ''}`}
              aria-label={t('routes.voteUp')}
              aria-pressed={myVote === 1}
              disabled={busy}
              onClick={() =>
                voteMutation.mutate({ route, vote: myVote === 1 ? null : 1 })
              }
            >
              <ThumbsUp className="w-4 h-4" />
            </button>
          )}
          <span className="text-sm w-6 text-center tabular-nums" title={t('routes.score')}>
            {route.score}
          </span>
          {user && (
            <button
              type="button"
              className={`btn btn-ghost btn-xs btn-square ${myVote === -1 ? 'text-error' : ''}`}
              aria-label={t('routes.voteDown')}
              aria-pressed={myVote === -1}
              disabled={busy}
              onClick={() =>
                voteMutation.mutate({ route, vote: myVote === -1 ? null : -1 })
              }
            >
              <ThumbsDown className="w-4 h-4" />
            </button>
          )}
          {user && (
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-square"
              aria-label={t('routes.editVote')}
              onClick={() => openVote(route)}
            >
              <Pencil className="w-4 h-4" />
            </button>
          )}
          {route.canDelete && (
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-square text-error"
              aria-label={t('routes.delete')}
              disabled={deleteMutation.isPending}
              onClick={() => removeRoute(route)}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </li>
    );
  };

  const renderGroups = (list: IVnRoute[]) =>
    ROUTE_TYPES.map((type) => {
      const group = list.filter((route) => route.type === type);
      if (group.length === 0) return null;
      return (
        <div key={type}>
          <span className={TYPE_BADGE[type]}>{t(`routes.types.${type}`)}</span>
          <ul className="divide-y divide-base-300">{group.map(renderRoute)}</ul>
        </div>
      );
    });

  return (
    <div className="card surface">
      <div className="card-body">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 className="card-title text-xl flex items-center gap-2 mb-0">
            <GitBranch className="w-5 h-5" />
            {t('routes.title')}
          </h2>
          <div className="flex items-center gap-1">
            <Button
              appearance="ghost"
              size="sm"
              shape="square"
              aria-label={showSpoilers ? t('routes.hideSpoilers') : t('routes.showSpoilers')}
              aria-pressed={showSpoilers}
              title={showSpoilers ? t('routes.hideSpoilers') : t('routes.showSpoilers')}
              onClick={() => setShowSpoilers((value) => !value)}
            >
              {showSpoilers ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </Button>
            {user && (
              <Button size="sm" onClick={() => openAdd()}>
                <Plus className="w-4 h-4" />
                {t('routes.add')}
              </Button>
            )}
          </div>
        </div>

        {user && accepted.length > 0 && (
          <div className="mb-2">
            <div className="flex justify-between text-xs text-base-content/70 mb-1">
              <span>{t('routes.progress')}</span>
              <span>
                {completedCount}/{accepted.length}
              </span>
            </div>
            <progress
              className="progress progress-success w-full"
              value={completedCount}
              max={accepted.length}
            />
          </div>
        )}

        {isLoading && (
          <div className="flex justify-center py-4">
            <Spinner />
          </div>
        )}
        {isError && <QueryError onRetry={() => refetch()} />}

        {data && (
          <div className="flex flex-col gap-3">
            {accepted.length === 0 && (
              <p className="text-sm text-base-content/70">{t('routes.empty')}</p>
            )}
            {renderGroups(accepted)}

            {disputed.length > 0 && (
              <div>
                <button
                  type="button"
                  className="text-xs text-base-content/70 underline"
                  aria-expanded={showDisputed}
                  onClick={() => setShowDisputed((value) => !value)}
                >
                  {showDisputed
                    ? t('routes.hideDisputed')
                    : t('routes.showDisputed', { count: disputed.length })}
                </button>
                {showDisputed && <div className="mt-2 opacity-80">{renderGroups(disputed)}</div>}
              </div>
            )}

            {user && suggestions.length > 0 && (
              <div>
                <p className="text-xs text-base-content/70 mb-2">
                  {t('routes.suggestions')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {suggestions.slice(0, 12).map((character) => (
                    <button
                      key={character.id}
                      type="button"
                      className="btn btn-outline btn-xs gap-1"
                      onClick={() => openAdd(character)}
                    >
                      <Plus className="w-3 h-3" />
                      {character.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t('routes.addTitle')}
        actions={
          <>
            <Button appearance="ghost" onClick={() => setAddOpen(false)}>
              {t('routes.cancel')}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="vn-route-form"
              loading={createMutation.isPending}
            >
              {t('routes.add')}
            </Button>
          </>
        }
      >
        <form id="vn-route-form" className="flex flex-col gap-3" onSubmit={submitAdd} noValidate>
          <Field label={t('routes.name')} error={nameError} required>
            {(id) => (
              <input
                id={id}
                className="input w-full focus:input-primary"
                maxLength={80}
                value={draft.name}
                onChange={(event) =>
                  setDraft({ ...draft, name: event.target.value, characterId: null })
                }
              />
            )}
          </Field>
          {(data?.suggestions.length ?? 0) > 0 && (
            <Field label={t('routes.character')}>
              <div className="flex flex-wrap gap-2">
                {(data?.suggestions ?? [])
                  .filter((character) => showSpoilers || character.spoiler === 0)
                  .map((character) => (
                    <button
                      key={character.id}
                      type="button"
                      className={
                        draft.characterId === character.id
                          ? 'btn btn-primary btn-xs'
                          : 'btn btn-outline btn-xs'
                      }
                      aria-pressed={draft.characterId === character.id}
                      onClick={() =>
                        setDraft({ ...draft, name: character.name, characterId: character.id })
                      }
                    >
                      {character.name}
                    </button>
                  ))}
              </div>
            </Field>
          )}
          <Field label={t('routes.type')}>
            <DropdownSelect
              className="select w-full"
              value={draft.type}
              onChange={(event) =>
                setDraft({ ...draft, type: event.target.value as VnRouteType })
              }
            >
              {ROUTE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`routes.types.${type}`)}
                </option>
              ))}
            </DropdownSelect>
          </Field>
          <Field label={t('routes.spoiler')}>
            <DropdownSelect
              className="select w-full"
              value={draft.spoiler}
              onChange={(event) => setDraft({ ...draft, spoiler: Number(event.target.value) })}
            >
              {SPOILER_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {t(`routes.spoilerLevels.${level}`)}
                </option>
              ))}
            </DropdownSelect>
          </Field>
        </form>
      </Modal>

      <Modal
        open={votingRoute !== null}
        onClose={() => setVotingRoute(null)}
        title={votingRoute ? t('routes.voteTitle', { name: votingRoute.name }) : undefined}
        actions={
          <>
            <Button appearance="ghost" onClick={() => setVotingRoute(null)}>
              {t('routes.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={voteMutation.isPending}
              onClick={() =>
                votingRoute &&
                voteMutation.mutate({ route: votingRoute, vote: 1, details: voteDraft })
              }
            >
              {t('routes.saveVote')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label={t('routes.type')}>
            <DropdownSelect
              className="select w-full"
              value={voteDraft.type}
              onChange={(event) =>
                setVoteDraft({ ...voteDraft, type: event.target.value as VnRouteType })
              }
            >
              {ROUTE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`routes.types.${type}`)}
                </option>
              ))}
            </DropdownSelect>
          </Field>
          <Field label={t('routes.spoiler')}>
            <DropdownSelect
              className="select w-full"
              value={voteDraft.spoiler}
              onChange={(event) =>
                setVoteDraft({ ...voteDraft, spoiler: Number(event.target.value) })
              }
            >
              {SPOILER_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {t(`routes.spoilerLevels.${level}`)}
                </option>
              ))}
            </DropdownSelect>
          </Field>
        </div>
      </Modal>
    </div>
  );
}
