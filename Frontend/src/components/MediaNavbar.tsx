import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useVnGuideList } from '../hooks/useVnGuides';
import { IMediaDocument } from '../types';

function MediaNavbar({
  mediaType,
  mediaId,
  username,
}: {
  mediaType: IMediaDocument['type'] | undefined;
  mediaId: string | undefined;
  username: string | undefined;
}) {
  const { t } = useTranslation('media');
  const { data: guideList } = useVnGuideList(mediaType === 'vn' ? mediaId : undefined);
  const hasGuides = Boolean(guideList?.guides.length);
  const searchParams = new URLSearchParams(window.location.search);
  const clubId = searchParams.get('clubId');
  const clubMediaId = searchParams.get('clubMediaId');

  const buildPath = (section?: 'reviews' | 'social' | 'characters' | 'guide') => {
    const pathname = username
      ? `/${mediaType}/${mediaId}/${username}${section ? `/${section}` : ''}`
      : `/${mediaType}/${mediaId}${section ? `/${section}` : ''}`;

    if (clubId && clubMediaId) {
      const search = new URLSearchParams({
        clubId,
        clubMediaId,
      }).toString();

      return { pathname, search: `?${search}` };
    }

    return pathname;
  };

  const activeTabClass = 'active bg-primary text-primary-content';

  return (
    <div className="navbar min-h-12 w-full min-w-0 overflow-x-auto bg-base-100">
      <div className="mx-auto min-w-max md:min-w-0">
        <ul className="menu menu-horizontal flex-nowrap gap-2 px-2 md:gap-5">
          <li>
            <NavLink
              to={buildPath()}
              end
              className={({ isActive }) => (isActive ? activeTabClass : '')}
            >
              {t('navbar.overview')}
            </NavLink>
          </li>
          <li>
            <NavLink
              to={buildPath('reviews')}
              className={({ isActive }) => (isActive ? activeTabClass : '')}
            >
              {t('navbar.reviews')}
            </NavLink>
          </li>
          <li>
            <NavLink
              to={buildPath('social')}
              className={({ isActive }) => (isActive ? activeTabClass : '')}
            >
              {t('navbar.social')}
            </NavLink>
          </li>
          {mediaType === 'vn' && (
            <li>
              <NavLink
                to={buildPath('characters')}
                className={({ isActive }) => (isActive ? activeTabClass : '')}
              >
                {t('navbar.characters')}
              </NavLink>
            </li>
          )}
          {hasGuides && (
            <li>
              <NavLink
                to={buildPath('guide')}
                className={({ isActive }) => (isActive ? activeTabClass : '')}
              >
                {t('navbar.guide')}
              </NavLink>
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}

export default MediaNavbar;
