import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import Field from '../ui/Field';
import DropdownSelect from '../ui/DropdownSelect';
import VnRoutePicker from './VnRoutePicker';
import { getVnEndingsFn, getVnRoutesFn } from '../../api/vnRoutesApi';
import type { IVnEnding, IVnRoute } from '../../types';
import type { VnRouteChoice } from '../../utils/vnRoutes';

type EndingOption = IVnEnding & { characterId: string | null };

/**
 * Endings that fit the chosen route. An ending without a route fits the route of its character.
 * Without a route, every ending fits, and the backend gives the log the route of the ending.
 */
function fitsRoute(ending: EndingOption, choice: VnRouteChoice, routes: IVnRoute[]): boolean {
  switch (choice.kind) {
    case 'route': {
      if (ending.route) return ending.route === choice.routeId;
      const characterId = routes.find((route) => route._id === choice.routeId)?.characterId;
      return Boolean(characterId) && ending.characterId === characterId;
    }
    case 'character':
      return !ending.route && ending.characterId === choice.characterId;
    case 'common':
    case 'other':
      return !ending.route && ending.characterId === null;
    default:
      return true;
  }
}

/** Route and ending fields of the bulk log editor, for logs of one VN. */
export default function BulkVnRouteFields({
  mediaId,
  route,
  onRouteChange,
  endingId,
  onEndingChange,
}: {
  mediaId: string;
  route: VnRouteChoice;
  onRouteChange: (choice: VnRouteChoice) => void;
  endingId: string;
  onEndingChange: (endingId: string) => void;
}) {
  const { t } = useTranslation('media');
  const routesQuery = useQuery({
    queryKey: ['vnRoutes', mediaId],
    queryFn: () => getVnRoutesFn(mediaId),
    staleTime: 60_000,
  });
  const endingsQuery = useQuery({
    queryKey: ['vnEndings', mediaId],
    queryFn: () => getVnEndingsFn(mediaId),
    staleTime: 5 * 60_000,
  });
  const routes = routesQuery.data?.routes ?? [];
  const characterNames = new Map(
    (routesQuery.data?.characters ?? []).map((character) => [character.characterId, character.name])
  );
  const allEndings: EndingOption[] = (endingsQuery.data?.groups ?? []).flatMap((group) =>
    group.endings.map((ending) => ({ ...ending, characterId: group.characterId }))
  );
  const endings = allEndings.filter((ending) => fitsRoute(ending, route, routes));

  const changeRoute = (choice: VnRouteChoice) => {
    onRouteChange(choice);
    const ending = allEndings.find((entry) => entry._id === endingId);
    if (ending && !fitsRoute(ending, choice, routes)) onEndingChange('');
  };

  const changeEnding = (id: string) => {
    onEndingChange(id);
    const ending = allEndings.find((entry) => entry._id === id);
    if (ending?.route && route.kind === 'none') {
      onRouteChange({ kind: 'route', routeId: ending.route });
    }
  };

  const endingLabel = (ending: EndingOption) => {
    const label = `${ending.name} (${t(`endings.kinds.${ending.kind}`)})`;
    const character = ending.characterId ? characterNames.get(ending.characterId) : null;
    return route.kind === 'none' && character ? `${character}: ${label}` : label;
  };

  return (
    <div className="flex flex-col gap-3">
      <VnRoutePicker
        mediaId={mediaId}
        value={route}
        onChange={changeRoute}
        preselectLast={false}
      />
      {allEndings.length > 0 && (
        <Field label={t('routes.picker.ending')}>
          <DropdownSelect
            className="select w-full"
            value={endingId}
            onChange={(event) => changeEnding(event.target.value)}
          >
            <option value="">{t('routes.picker.noEnding')}</option>
            {endings.map((ending) => (
              <option key={ending._id} value={ending._id}>
                {endingLabel(ending)}
              </option>
            ))}
          </DropdownSelect>
        </Field>
      )}
    </div>
  );
}
