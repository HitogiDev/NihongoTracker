import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import Field from '../ui/Field';
import DropdownSelect from '../ui/DropdownSelect';
import { getVnRoutesFn } from '../../api/vnRoutesApi';
import { VN_ROUTE_TYPES } from '../../hooks/useVnRoutes';
import { NO_VN_ROUTE, vnRouteLabel, type VnRouteChoice } from '../../utils/vnRoutes';

function encode(choice: VnRouteChoice): string {
  switch (choice.kind) {
    case 'route':
      return `route:${choice.routeId}`;
    case 'character':
      return `char:${choice.characterId}`;
    case 'common':
    case 'other':
      return choice.kind;
    default:
      return '';
  }
}

interface VnRoutePickerProps {
  mediaId: string;
  value: VnRouteChoice;
  onChange: (choice: VnRouteChoice) => void;
  /** Preselect the route of the user's last log of this VN. Off when editing a log. */
  preselectLast?: boolean;
}

/** Optional route field for VN logs. */
export default function VnRoutePicker({
  mediaId,
  value,
  onChange,
  preselectLast = true,
}: VnRoutePickerProps) {
  const { t } = useTranslation('media');
  const { data } = useQuery({
    queryKey: ['vnRoutes', mediaId],
    queryFn: () => getVnRoutesFn(mediaId),
    staleTime: 60_000,
  });
  const preselectedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!preselectLast || !data || preselectedFor.current === mediaId) return;
    preselectedFor.current = mediaId;
    if (value.kind === 'none' && data.myLastRouteId) {
      onChange({ kind: 'route', routeId: data.myLastRouteId });
    }
  }, [data, mediaId, onChange, preselectLast, value.kind]);

  const selectedRouteId = value.kind === 'route' ? value.routeId : null;
  // Hide spoiler routes unless the user already read them or selected them.
  const routes = (data?.routes ?? [])
    .filter(
      (route) =>
        route._id === selectedRouteId ||
        (route.score > 0 &&
          (route.spoiler === 0 || route.completedByMe || route._id === data?.myLastRouteId))
    )
    .sort((a, b) => VN_ROUTE_TYPES.indexOf(a.type) - VN_ROUTE_TYPES.indexOf(b.type));
  const hasCommon = routes.some((route) => route.type === 'common');
  const linked = new Set((data?.routes ?? []).map((route) => route.characterId));
  const newCharacters = (data?.characters ?? []).filter(
    (character) =>
      character.role === 'primary' && character.spoiler === 0 && !linked.has(character.characterId)
  );

  const handleChange = (encoded: string) => {
    if (encoded === '') onChange(NO_VN_ROUTE);
    else if (encoded === 'common') onChange({ kind: 'common' });
    else if (encoded === 'other') onChange({ kind: 'other', name: '' });
    else if (encoded.startsWith('route:')) {
      onChange({ kind: 'route', routeId: encoded.slice('route:'.length) });
    } else if (encoded.startsWith('char:')) {
      const characterId = encoded.slice('char:'.length);
      const character = newCharacters.find((entry) => entry.characterId === characterId);
      if (character) onChange({ kind: 'character', characterId, name: character.name });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Field label={t('routes.picker.label')}>
        <DropdownSelect
          className="select w-full"
          value={encode(value)}
          onChange={(event) => handleChange(event.target.value)}
        >
          <option value="">{t('routes.picker.none')}</option>
          {!hasCommon && <option value="common">{t('routes.types.common')}</option>}
          {routes.map((route) => (
            <option key={route._id} value={`route:${route._id}`}>
              {vnRouteLabel(route, t)}
            </option>
          ))}
          {newCharacters.map((character) => (
            <option key={character.characterId} value={`char:${character.characterId}`}>
              {t('routes.picker.characterRoute', { name: character.name })}
            </option>
          ))}
          <option value="other">{t('routes.picker.other')}</option>
        </DropdownSelect>
      </Field>
      {value.kind === 'other' && (
        <Field label={t('routes.name')}>
          {(id) => (
            <input
              id={id}
              className="input w-full focus:input-primary"
              maxLength={80}
              value={value.name}
              onChange={(event) => onChange({ kind: 'other', name: event.target.value })}
            />
          )}
        </Field>
      )}
    </div>
  );
}
