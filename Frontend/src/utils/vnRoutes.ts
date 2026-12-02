import type { TFunction } from 'i18next';
import { createVnRouteFn } from '../api/vnRoutesApi';
import type { IVnRoute } from '../types';

/** Name that the backend gives the common route when the user gives none. */
export const VN_COMMON_ROUTE_NAME = 'Common route';

export type VnRouteChoice =
  | { kind: 'none' }
  | { kind: 'route'; routeId: string }
  | { kind: 'common' }
  | { kind: 'character'; characterId: string; name: string }
  | { kind: 'other'; name: string };

export const NO_VN_ROUTE: VnRouteChoice = { kind: 'none' };

export function isVndbMediaId(mediaId: string | undefined | null): mediaId is string {
  return Boolean(mediaId && /^v\d+$/.test(mediaId));
}

/** Show the translated label for the default common route, and the stored name for others. */
export function vnRouteLabel(
  route: Pick<IVnRoute, 'name' | 'type'>,
  t: TFunction<'media'>
): string {
  return route.type === 'common' && route.name === VN_COMMON_ROUTE_NAME
    ? t('routes.types.common')
    : route.name;
}

/**
 * Turn the picker choice into a route ID. Create the route when it does not exist yet.
 * `reuseExisting` links a typed name to an existing route with the same name.
 */
export async function resolveVnRouteChoice(
  mediaId: string,
  choice: VnRouteChoice
): Promise<string | null> {
  switch (choice.kind) {
    case 'none':
      return null;
    case 'route':
      return choice.routeId;
    case 'common':
      return (await createVnRouteFn(mediaId, { type: 'common', spoiler: 0, reuseExisting: true }))
        .routeId;
    case 'character':
      return (
        await createVnRouteFn(mediaId, {
          name: choice.name,
          characterId: choice.characterId,
          type: 'main',
          spoiler: 0,
          reuseExisting: true,
        })
      ).routeId;
    case 'other': {
      const name = choice.name.trim();
      if (!name) return null;
      return (
        await createVnRouteFn(mediaId, { name, type: 'other', spoiler: 0, reuseExisting: true })
      ).routeId;
    }
    default:
      return null;
  }
}
