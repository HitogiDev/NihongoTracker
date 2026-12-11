import { useMemo, useState, type FormEvent } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, Eye, EyeOff, Plus } from 'lucide-react';
import { useUserDataStore } from '../store/userData';
import {
  useVnEndings,
  useVnRoutes,
  VN_ROUTE_BADGE,
  VN_ROUTE_TYPES,
  VN_SPOILER_LEVELS,
} from '../hooks/useVnRoutes';
import VnCharacterModal from '../components/vn/VnCharacterModal';
import {
  VnEndingBadges,
  VnEndingFormModal,
  VnEndingProposals,
  VnEndingsSection,
} from '../components/vn/VnEndings';
import { confirmDialog } from '../utils/confirmDialog';
import VnRouteControls from '../components/vn/VnRouteControls';
import { vnRouteLabel } from '../utils/vnRoutes';
import Button from '../components/ui/Button';
import Field from '../components/ui/Field';
import Modal from '../components/ui/Modal';
import { PageLoader } from '../components/ui/Spinner';
import QueryError from '../components/ui/QueryError';
import DropdownSelect from '../components/ui/DropdownSelect';
import type {
  IVnCharacter,
  IVnEnding,
  IVnEndingGroup,
  IVnRoute,
  OutletMediaContextType,
  VnCharacterRole,
  VnRouteType,
} from '../types';

const ROLE_ORDER: VnCharacterRole[] = ['main', 'primary', 'side', 'appears'];

/** The route that best represents a character: the highest score. */
function bestRoute(routes: IVnRoute[]): IVnRoute | undefined {
  return routes.reduce<IVnRoute | undefined>(
    (best, route) => (!best || route.score > best.score ? route : best),
    undefined
  );
}

export default function MediaCharacters() {
  const { t } = useTranslation('media');
  const { mediaDocument } = useOutletContext<OutletMediaContextType>();
  const { user } = useUserDataStore();
  const loggedIn = Boolean(user);
  const blurAdult = user?.settings?.blurAdultContent ?? true;
  const isVn = mediaDocument?.type === 'vn';
  const actions = useVnRoutes(isVn ? mediaDocument?.contentId : undefined);
  const { data, isLoading, isError, refetch } = actions.query;
  const endingActions = useVnEndings(isVn ? mediaDocument?.contentId : undefined);
  const endingsQuery = endingActions.query;
  const canModerate = endingsQuery.data?.canModerate ?? false;
  const proposals = endingsQuery.data?.pending ?? [];

  const [showSpoilers, setShowSpoilers] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [endingsOpen, setEndingsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  /** The character that a new ending starts with. Undefined while the form is closed. */
  const [endingFormCharacter, setEndingFormCharacter] = useState<string | null | undefined>(
    undefined
  );
  const [draft, setDraft] = useState({ name: '', type: 'true' as VnRouteType, spoiler: 0 });
  const [nameError, setNameError] = useState<string | null>(null);

  const routesByCharacter = useMemo(() => {
    const map = new Map<string, IVnRoute[]>();
    for (const route of data?.routes ?? []) {
      if (!route.characterId) continue;
      map.set(route.characterId, [...(map.get(route.characterId) ?? []), route]);
    }
    return map;
  }, [data]);

  const endingsByCharacter = useMemo(() => {
    const map = new Map<string, IVnEndingGroup>();
    for (const group of endingsQuery.data?.groups ?? []) {
      if (group.characterId) map.set(group.characterId, group);
    }
    return map;
  }, [endingsQuery.data]);
  const vnEndings = endingsQuery.data?.groups.find((group) => group.characterId === null);

  const openEndingForm = (characterId: string | null) => {
    setSelectedId(null);
    setEndingFormCharacter(characterId);
  };

  const deleteEnding = async (ending: IVnEnding) => {
    const confirmed = await confirmDialog(t('endings.deleteConfirm', { name: ending.name }), {
      destructive: true,
      confirmLabel: t('endings.delete'),
    });
    if (confirmed) endingActions.remove.mutate(ending._id);
  };

  const openCharacter = (characterId: string, withEndings: boolean) => {
    setEndingsOpen(withEndings);
    setSelectedId(characterId);
  };

  if (mediaDocument && !isVn) return <Navigate to=".." replace />;
  if (isLoading || !mediaDocument) return <PageLoader />;

  const characters = data?.characters ?? [];
  const visible = characters.filter((entry) => showSpoilers || entry.spoiler === 0);
  const hiddenCount = characters.length - visible.length;
  const otherRoutes = (data?.routes ?? []).filter(
    (route) => !route.characterId && (showSpoilers || route.spoiler === 0)
  );
  const hiddenRoutes =
    (data?.routes ?? []).filter((route) => !route.characterId).length - otherRoutes.length;
  const acceptedRoutes = (data?.routes ?? []).filter((route) => route.score > 0);
  const finished = acceptedRoutes.filter((route) => route.completedByMe).length;
  const selected = characters.find((entry) => entry.characterId === selectedId) ?? null;

  const submitRoute = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.name.trim()) {
      setNameError(t('routes.nameRequired'));
      return;
    }
    setNameError(null);
    actions.create.mutate(
      { name: draft.name.trim(), type: draft.type, spoiler: draft.spoiler },
      {
        onSuccess: () => {
          setAddOpen(false);
          setDraft({ name: '', type: 'true', spoiler: 0 });
        },
      }
    );
  };

  const renderCard = (character: IVnCharacter) => {
    const route = bestRoute(routesByCharacter.get(character.characterId) ?? []);
    const hasRoute = route && route.score > 0 && (showSpoilers || route.spoiler === 0);
    const endings = endingsByCharacter.get(character.characterId);
    return (
      <li key={character.characterId} className="flex flex-col gap-1">
        <button
          type="button"
          className="group flex w-full flex-col gap-2 text-left"
          onClick={() => openCharacter(character.characterId, false)}
        >
          <div className="relative aspect-3/4 w-full overflow-hidden rounded-box bg-base-300">
            {character.image ? (
              <img
                src={character.image}
                alt=""
                loading="lazy"
                className={`size-full object-cover object-top transition-transform group-hover:scale-105 ${
                  blurAdult && character.isAdultImage ? 'blur-md' : ''
                }`}
              />
            ) : (
              <div className="flex size-full items-center justify-center text-3xl text-base-content/70">
                {character.name.slice(0, 1)}
              </div>
            )}
            {hasRoute && (
              <span className={`absolute left-2 top-2 ${VN_ROUTE_BADGE[route.type]}`}>
                {t(`routes.types.${route.type}`)}
              </span>
            )}
            {hasRoute && route.completedByMe && (
              <span
                className="badge badge-success badge-sm absolute right-2 top-2"
                title={t('routes.finished')}
              >
                <Check className="w-3 h-3" />
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{character.name}</p>
            {character.original && (
              <p className="truncate text-xs text-base-content/70">{character.original}</p>
            )}
          </div>
        </button>
        {endings && (
          <button
            type="button"
            className="w-fit text-left"
            aria-label={t('endings.of', { name: character.name })}
            onClick={() => openCharacter(character.characterId, true)}
          >
            <VnEndingBadges counts={endings.counts} />
          </button>
        )}
      </li>
    );
  };

  return (
    <main className="container mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('characters.title')}</h1>
          {loggedIn && acceptedRoutes.length > 0 && (
            <p className="text-sm text-base-content/70">
              {t('routes.finishedSummary', { finished, total: acceptedRoutes.length })}
            </p>
          )}
        </div>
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

      {isError && <QueryError onRetry={() => refetch()} />}

      {data && characters.length === 0 && (
        <p className="text-base-content/70">{t('characters.empty')}</p>
      )}

      <div className="flex flex-col gap-8">
        {ROLE_ORDER.map((role) => {
          const group = visible.filter((entry) => entry.role === role);
          if (group.length === 0) return null;
          return (
            <section key={role}>
              <h2 className="mb-3 text-lg font-semibold">
                {t(`characters.groups.${role}`)}
              </h2>
              <ul className="grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
                {group.map(renderCard)}
              </ul>
            </section>
          );
        })}

        {hiddenCount > 0 && (
          <p className="text-sm text-base-content/70">
            {t('characters.hiddenSpoilers', { count: hiddenCount })}
          </p>
        )}

        {data && (otherRoutes.length > 0 || hiddenRoutes > 0 || loggedIn) && (
          <section>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{t('routes.otherRoutes')}</h2>
              {loggedIn && (
                <Button size="sm" appearance="outline" onClick={() => setAddOpen(true)}>
                  <Plus className="w-4 h-4" />
                  {t('routes.add')}
                </Button>
              )}
            </div>
            {otherRoutes.length === 0 && (
              <p className="text-sm text-base-content/70">{t('routes.otherRoutesEmpty')}</p>
            )}
            <ul className="flex flex-col divide-y divide-base-300">
              {otherRoutes.map((route) => (
                <li key={route._id} className="flex flex-col gap-2 py-3">
                  <p className="font-medium">{vnRouteLabel(route, t)}</p>
                  <VnRouteControls route={route} actions={actions} loggedIn={loggedIn} />
                </li>
              ))}
            </ul>
            {hiddenRoutes > 0 && (
              <p className="mt-2 text-sm text-base-content/70">
                {t('routes.hiddenSpoilers', { count: hiddenRoutes })}
              </p>
            )}
          </section>
        )}

        {endingsQuery.data && (vnEndings || proposals.length > 0 || loggedIn) && (
          <section className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{t('endings.title')}</h2>
              {loggedIn && (
                <Button size="sm" appearance="outline" onClick={() => openEndingForm(null)}>
                  <Plus className="w-4 h-4" />
                  {canModerate ? t('endings.add') : t('endings.propose')}
                </Button>
              )}
            </div>
            {vnEndings && (
              <VnEndingsSection
                group={vnEndings}
                title={t('endings.otherEndings')}
                showSpoilers={showSpoilers}
                onDelete={canModerate ? deleteEnding : undefined}
              />
            )}
            {proposals.length > 0 && (
              <VnEndingProposals
                proposals={proposals}
                characters={characters}
                canModerate={canModerate}
                showSpoilers={showSpoilers}
                actions={endingActions}
              />
            )}
          </section>
        )}

        <p className="text-xs text-base-content/70">{t('characters.source')}</p>
      </div>

      <VnCharacterModal
        key={selected?.characterId}
        character={selected}
        routes={selected ? (routesByCharacter.get(selected.characterId) ?? []) : []}
        endings={selected ? endingsByCharacter.get(selected.characterId) : undefined}
        endingsOpen={endingsOpen}
        onAddEnding={loggedIn ? openEndingForm : undefined}
        addEndingLabel={canModerate ? t('endings.add') : t('endings.propose')}
        onDeleteEnding={canModerate ? deleteEnding : undefined}
        actions={actions}
        loggedIn={loggedIn}
        showSpoilers={showSpoilers}
        blurAdult={blurAdult}
        onClose={() => setSelectedId(null)}
      />

      {endingFormCharacter !== undefined && (
        <VnEndingFormModal
          open
          onClose={() => setEndingFormCharacter(undefined)}
          characters={characters}
          defaultCharacterId={endingFormCharacter}
          canModerate={canModerate}
          actions={endingActions}
        />
      )}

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
              loading={actions.create.isPending}
            >
              {t('routes.add')}
            </Button>
          </>
        }
      >
        <form id="vn-route-form" className="flex flex-col gap-3" onSubmit={submitRoute} noValidate>
          <Field label={t('routes.name')} error={nameError} required>
            {(id) => (
              <input
                id={id}
                className="input w-full focus:input-primary"
                maxLength={80}
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            )}
          </Field>
          <Field label={t('routes.type')}>
            <DropdownSelect
              className="select w-full"
              value={draft.type}
              onChange={(event) =>
                setDraft({ ...draft, type: event.target.value as VnRouteType })
              }
            >
              {VN_ROUTE_TYPES.map((value) => (
                <option key={value} value={value}>
                  {t(`routes.types.${value}`)}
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
              {VN_SPOILER_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {t(`routes.spoilerLevels.${level}`)}
                </option>
              ))}
            </DropdownSelect>
          </Field>
        </form>
      </Modal>
    </main>
  );
}
