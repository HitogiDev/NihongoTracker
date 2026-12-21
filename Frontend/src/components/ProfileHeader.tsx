import ProfileNavbar from './ProfileNavbar';
import { displayNameOf, hasDisplayName } from '../utils/displayName';
import { useTranslation } from 'react-i18next';
import {
  getApiErrorMessage,
  isPrivateProfileError,
} from '../utils/apiError';
import ShareStatsModal from './ShareStatsModal';
import { useEffect, useLayoutEffect, useState } from 'react';
import { Link, Outlet, useNavigate, useParams } from 'react-router-dom';
import {
  Flag,
  Handshake,
  Heart,
  Inbox,
  Lock,
  Share2,
  Swords,
  UserRoundCheck,
  UserRoundPlus,
} from 'lucide-react';
import { getDuelHeadToHeadFn } from '../api/duelsApi';
import CreateDuelModal from './duels/CreateDuelModal';
import ReportUserModal from './reports/ReportUserModal';
import {
  followUserFn,
  getUserFn,
  unfollowUserFn,
} from '../api/trackerApi';
import { AxiosError } from 'axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { OutletProfileContextType } from '../types';
import { getPatreonBadgeProps } from '../utils/patreonBadge';
import { usePatreonBadgeText } from '../hooks/usePatreonBadgeText';
import {
  getNameEffectRender,
  getProfileAccentStyle,
  getSignatureStatValue,
} from '../utils/customization';
import { getAchievementName } from '../utils/achievementText';
import BannerEffectOverlay from './BannerEffectOverlay';
import UserAvatar from './UserAvatar';
import ImmersionPresence from './ImmersionPresence';
import { useOfflineImage } from '../hooks/useOfflineImage';
import { useUserDataStore } from '../store/userData';
import Spinner from './ui/Spinner';
import {
  applyAppTheme,
  canManageCustomThemes,
  getSelectedCustomTheme,
} from '../utils/appTheme';

function PrivateProfileNotice({ username }: { username: string }) {
  const { t } = useTranslation('profile');

  return (
    <main className="flex min-h-[calc(100vh-5rem)] items-center justify-center bg-base-200 px-4 pb-16 pt-28">
      <div className="card surface w-full max-w-xl">
        <div className="card-body items-center gap-4 p-8 text-center sm:p-12">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Lock className="h-8 w-8" aria-hidden="true" />
          </div>
          <h1 className="card-title text-2xl">
            {t('privateProfile.title')}
          </h1>
          <p className="max-w-md text-base-content/80">
            {t('privateProfile.description', { username })}
          </p>
          <p className="max-w-md text-sm text-base-content/70">
            {t('privateProfile.hint')}
          </p>
          <Link to="/" className="btn btn-primary mt-2">
            {t('privateProfile.backHome')}
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function ProfileHeader() {
  const { t } = useTranslation('profile');
  const badgeText = usePatreonBadgeText();
  const { username = '' } = useParams<{ username: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currentUser = useUserDataStore((state) => state.user);
  const [shareOpen, setShareOpen] = useState(false);

  const {
    data: user,
    error: userError,
    isLoading: isLoadingUser,
  } = useQuery({
    queryKey: ['user', username],
    queryFn: () => getUserFn(username as string),
    staleTime: Infinity,
  });
  const isPrivateProfile = isPrivateProfileError(userError);
  const banner = useOfflineImage(user?.banner);

  useLayoutEffect(() => {
    const profileTheme = isPrivateProfile ? undefined : user?.profileTheme;
    const profileBaseTheme = isPrivateProfile
      ? undefined
      : user?.profileBaseTheme;
    if (!profileTheme && !profileBaseTheme) return;

    const applyProfileTheme = () =>
      profileTheme
        ? applyAppTheme('custom', profileTheme)
        : applyAppTheme(profileBaseTheme as string);
    applyProfileTheme();
    window.addEventListener('themeChange', applyProfileTheme);

    return () => {
      window.removeEventListener('themeChange', applyProfileTheme);
      const visitor = useUserDataStore.getState().user;
      applyAppTheme(
        localStorage.getItem('theme') || 'system',
        canManageCustomThemes(visitor)
          ? getSelectedCustomTheme(visitor?.settings)
          : undefined,
      );
    };
  }, [isPrivateProfile, user?.profileTheme, user?.profileBaseTheme, currentUser]);

  useEffect(() => {
    if (!userError || isPrivateProfile) return;

    if (userError instanceof AxiosError && userError.response?.status === 404) {
      navigate('/404', { replace: true });
      return;
    }

    toast.error(getApiErrorMessage(userError));
  }, [isPrivateProfile, navigate, userError]);

  const patreonBadge = getPatreonBadgeProps(user?.patreon);
  const customization = user?.customization;
  const nameEffect = getNameEffectRender(customization);
  const equippedTitle = customization?.equippedTitle
    ? getAchievementName({ key: customization.equippedTitle })
    : '';
  const signatureStat = getSignatureStatValue(
    user?.signature?.stat,
    user?.signature?.value
  );
  const isOwnProfile = currentUser?.username === user?.username;
  const [duelOpen, setDuelOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const { t: tReports } = useTranslation('reports');
  const { t: tDuels } = useTranslation('duels');
  const headToHeadQuery = useQuery({
    queryKey: ['duels', 'h2h', user?.username],
    queryFn: () => getDuelHeadToHeadFn(user?.username as string),
    enabled: Boolean(currentUser && user && !isOwnProfile),
    staleTime: 60_000,
    meta: { persist: false },
  });
  const headToHead = headToHeadQuery.data;
  const followMutation = useMutation({
    mutationFn: () =>
      user?.social?.isFollowing
        ? unfollowUserFn(username)
        : followUserFn(username),
    onSuccess: ({ relationship }) => {
      queryClient.setQueryData(['user', username], (previous: typeof user) =>
        previous ? { ...previous, social: relationship } : previous
      );
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  if (isPrivateProfile) {
    return <PrivateProfileNotice username={username} />;
  }

  return (
    // The owner's profile accent stays scoped here when no full profile theme
    // is selected. A full theme is applied to the document for this route.
    <div
      className="flex flex-col justify-center bg-base-200 text-base-content"
      style={user?.profileTheme || user?.profileBaseTheme
        ? undefined
        : getProfileAccentStyle(customization)}
    >
      <div
        className={`native-profile-banner relative h-96 w-full bg-cover bg-center bg-no-repeat ${
          isLoadingUser ? 'skeleton' : ''
        }`}
        style={{
          backgroundImage: `url(${!isLoadingUser ? banner ?? '' : ''})`,
        }}
      >
        {!isLoadingUser && (
          <BannerEffectOverlay
            effect={customization?.bannerEffect}
            seed={user?.username ?? 'banner'}
          />
        )}
        {/* z-[1] ties with the particle overlay, and later siblings win: the
            avatar and name stay above the ambient effect. */}
        <div className="relative z-[1] flex flex-col justify-end size-full bg-linear-to-t from-shadow/[0.6] to-40% bg-cover">
          <div
            className={`native-profile-identity flex flex-col items-center gap-2 sm:flex-row sm:items-center sm:gap-4 min-w-80 px-5 2xl:max-w-(--breakpoint-2xl) 2xl:px-24 mx-auto w-full mb-2 ${
              currentUser && user && !isOwnProfile
                ? 'native-profile-identity-other'
                : ''
            }`}
          >
            <div className="native-profile-avatar">
              {isLoadingUser ? (
                <div className="skeleton h-24 w-24 shrink-0 rounded-full"></div>
              ) : (
                <UserAvatar
                  username={user?.username}
                  avatar={user?.avatar}
                  alt={t('header.avatarAlt', { username: user?.username ?? '' })}
                  frame={customization?.avatarFrame}
                  customization={customization}
                  containerClassName="w-24 h-24 rounded-full"
                  textClassName="text-xl font-semibold"
                />
              )}
            </div>
            <div className="native-profile-info py-2 sm:py-0 px-25px w-full sm:w-auto text-center sm:text-left">
              <div className="native-profile-name-row flex flex-col items-center gap-2 flex-wrap sm:flex-row sm:items-center sm:gap-3">
                {/* The tooltip wraps the heading, because name effects use the heading pseudo-elements. */}
                <span
                  className={
                    hasDisplayName(user)
                      ? 'native-profile-name tooltip tooltip-bottom'
                      : 'native-profile-name inline-block'
                  }
                  data-tip={hasDisplayName(user) ? `@${user?.username}` : undefined}
                >
                  <h1
                    className={`text-xl font-bold inline-block text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.7)] ${nameEffect.className}`}
                    style={nameEffect.style}
                  >
                    {displayNameOf(user)}
                    {hasDisplayName(user) && (
                      <span className="sr-only"> @{user?.username}</span>
                    )}
                  </h1>
                </span>
                {equippedTitle && (
                  <span className="badge badge-outline badge-sm border-white/40 bg-black/30 text-white backdrop-blur-sm">
                    {equippedTitle}
                  </span>
                )}
                {patreonBadge && (
                  <div
                    className={`badge badge-sm gap-1.5 shadow-sm ${patreonBadge.colorClass}`}
                    style={patreonBadge.style}
                  >
                    <Heart className="h-3 w-3 fill-current" />
                    <span className="font-bold">{badgeText(patreonBadge)}</span>
                  </div>
                )}
              </div>
              {signatureStat && (
                <p className="mt-1 text-sm text-white/80 drop-shadow-[0_2px_4px_rgba(0,0,0,0.7)]">
                  {t(signatureStat.labelKey, {
                    value: signatureStat.decimal
                      ? signatureStat.value.toFixed(1)
                      : signatureStat.value.toLocaleString(),
                  })}
                </p>
              )}
              {!isLoadingUser && user?.username && (
                <ImmersionPresence username={user.username} />
              )}
              {!isLoadingUser && user?.social && (
                <div className="mt-2 flex items-center justify-center gap-4 text-sm text-white/90 drop-shadow-[0_2px_4px_rgba(0,0,0,0.7)] sm:justify-start">
                  <Link
                    to={`/user/${encodeURIComponent(user.username)}/followers`}
                    className="link link-hover"
                  >
                    <span className="font-semibold">
                      {user.social.followerCount.toLocaleString()}
                    </span>{' '}
                    {t('social.followers')}
                  </Link>
                  <Link
                    to={`/user/${encodeURIComponent(user.username)}/following`}
                    className="link link-hover"
                  >
                    <span className="font-semibold">
                      {user.social.followingCount.toLocaleString()}
                    </span>{' '}
                    {t('social.following')}
                  </Link>
                </div>
              )}
              {currentUser && !isOwnProfile && user && headToHead && headToHead.total > 0 && (
                <div
                  className="mt-1 flex items-center justify-center gap-1.5 text-sm text-white/90 drop-shadow-[0_2px_4px_rgba(0,0,0,0.7)] sm:justify-start"
                  title={tDuels('h2h.title', { username: user.username })}
                >
                  <Swords className="h-4 w-4" aria-hidden="true" />
                  {tDuels('h2h.chip', {
                    wins: headToHead.wins,
                    losses: headToHead.losses,
                    draws: headToHead.draws,
                  })}
                </div>
              )}
            </div>
            <div className="native-profile-actions flex items-center gap-2 sm:ml-auto">
              {currentUser && isOwnProfile && (
                <Link
                  to="/duels"
                  className="btn btn-sm gap-2 bg-base-100/95 text-base-content shadow-sm backdrop-blur-sm hover:bg-base-100"
                >
                  <Swords className="h-4 w-4" />
                  <span className="native-profile-action-label">{tDuels('page.title')}</span>
                </Link>
              )}
              {currentUser && !isOwnProfile && user && (
                <button
                  type="button"
                  onClick={() => setDuelOpen(true)}
                  className="btn btn-sm gap-2 bg-base-100/95 text-base-content shadow-sm backdrop-blur-sm hover:bg-base-100"
                >
                  <Swords className="h-4 w-4" />
                  <span className="native-profile-action-label">{tDuels('modal.challengeButton')}</span>
                </button>
              )}
              {currentUser && isOwnProfile && (
                <Link
                  to="/recommendations"
                  className="btn btn-sm gap-2 bg-base-100/95 text-base-content shadow-sm backdrop-blur-sm hover:bg-base-100"
                >
                  <Inbox className="h-4 w-4" />
                  <span className="native-profile-action-label">{t('social.recommendations')}</span>
                </Link>
              )}
              {currentUser && !isOwnProfile && user && (
                <button
                  type="button"
                  onClick={() => followMutation.mutate()}
                  className={`btn btn-sm gap-2 shadow-sm backdrop-blur-sm ${
                    user.social?.isFollowing
                      ? 'bg-base-100/95 text-base-content hover:bg-base-100'
                      : 'btn-primary'
                  }`}
                  disabled={followMutation.isPending}
                >
                  {followMutation.isPending ? (
                    <Spinner size="sm" />
                  ) : user.social?.isFollowing ? (
                    user.social.mutualFollow ? (
                      <Handshake className="h-4 w-4" />
                    ) : (
                      <UserRoundCheck className="h-4 w-4" />
                    )
                  ) : (
                    <UserRoundPlus className="h-4 w-4" />
                  )}
                  <span className="native-profile-action-label">
                    {user.social?.isFollowing
                      ? user.social.mutualFollow
                        ? t('social.friends')
                        : t('social.followingLabel')
                      : t('social.follow')}
                  </span>
                </button>
              )}
              {currentUser && !isOwnProfile && user && (
                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  className="native-profile-report btn btn-sm btn-square bg-base-100/95 text-base-content shadow-sm backdrop-blur-sm hover:bg-base-100"
                  aria-label={tReports('user.action')}
                  title={tReports('user.action')}
                >
                  <Flag className="h-4 w-4" />
                </button>
              )}
              {currentUser && isOwnProfile && user?.socialAccess?.statistics !== false && (
                <button
                  type="button"
                  onClick={() => setShareOpen(true)}
                  className="native-profile-share btn btn-sm gap-2 bg-black/30 hover:bg-black/50 border-white/20 text-white backdrop-blur-sm"
                  title={t('header.shareStatsTitle')}
                >
                  <Share2 className="h-4 w-4" />
                  <span className="native-profile-action-label">{t('header.shareStats')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {currentUser && !isOwnProfile && user && (
        <CreateDuelModal
          open={duelOpen}
          onClose={() => setDuelOpen(false)}
          opponent={{ username: user.username, avatar: user.avatar }}
        />
      )}
      {currentUser && !isOwnProfile && user && (
        <ReportUserModal
          key={user.username}
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          username={user.username}
          displayName={displayNameOf(user)}
        />
      )}
      {username && (
        <ShareStatsModal
          username={username}
          open={shareOpen}
          onClose={() => setShareOpen(false)}
        />
      )}
      <ProfileNavbar
        username={user?.username}
        canViewStatistics={user?.socialAccess?.statistics}
        canViewImmersionActivity={user?.socialAccess?.immersionActivity}
      />
      <Outlet context={{ user, username } satisfies OutletProfileContextType} />
    </div>
  );
}
