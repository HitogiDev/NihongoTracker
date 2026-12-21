import Header from './components/Header';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import Footer from './components/Footer';
import NativeShell from './native/NativeShell';
import { isMobileApp } from './utils/nativeRuntime';
import MobileBottomNav from './components/MobileBottomNav';
import { useUserDataStore } from './store/userData';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { ParseKeys } from 'i18next';

const APP_NAME = 'NihongoTracker';

const MEDIA_TYPES = new Set([
  'anime',
  'manga',
  'light-novel',
  'reading',
  'vn',
  'game',
  'video',
  'movie',
  'tv show',
  'audio',
  'book',
]);

type MediaTabSection = 'overview' | 'reviews' | 'social';

interface ParsedMediaTabRoute {
  key: string;
  section: MediaTabSection;
}

function parseMediaTabRoute(pathname: string): ParsedMediaTabRoute | null {
  const segments = pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => decodeURIComponent(segment));

  if (segments.length < 2) {
    return null;
  }

  const mediaType = segments[0];
  const mediaId = segments[1];

  if (!MEDIA_TYPES.has(mediaType) || !mediaId) {
    return null;
  }

  if (segments.length === 2) {
    return {
      key: `${mediaType}/${mediaId}`,
      section: 'overview',
    };
  }

  if (segments.length === 3) {
    if (segments[2] === 'reviews' || segments[2] === 'social') {
      return {
        key: `${mediaType}/${mediaId}`,
        section: segments[2],
      };
    }

    return {
      key: `${mediaType}/${mediaId}/${segments[2]}`,
      section: 'overview',
    };
  }

  if (
    segments.length === 4 &&
    (segments[3] === 'reviews' || segments[3] === 'social')
  ) {
    return {
      key: `${mediaType}/${mediaId}/${segments[2]}`,
      section: segments[3],
    };
  }

  return null;
}

type TitleKey = ParseKeys<['nav', 'common']>;

/**
 * URL segment → translation key. Spelled out as literals rather than built with
 * template strings so every key is type-checked and the i18next extractor can
 * see them.
 */
const MEDIA_TYPE_TITLE_KEYS: Record<string, TitleKey> = {
  anime: 'common:mediaTypes.anime',
  manga: 'common:mediaTypes.manga',
  'light-novel': 'common:mediaTypes.light-novel',
  vn: 'common:mediaTypes.vn',
  game: 'common:mediaTypes.game',
  video: 'common:mediaTypes.video',
  movie: 'common:mediaTypes.movie',
  'tv show': 'common:mediaTypes.tvShow',
  audio: 'common:mediaTypes.audio',
  book: 'common:mediaTypes.book',
};

const CLUB_SECTION_TITLE_KEYS: Record<string, TitleKey> = {
  activity: 'titles.sections.activity',
  reviews: 'titles.sections.reviews',
  rankings: 'titles.sections.rankings',
};

const USER_SECTION_TITLE_KEYS: Record<string, TitleKey> = {
  stats: 'titles.sections.stats',
  wrapped: 'titles.sections.wrapped',
  list: 'titles.sections.immersionList',
  lists: 'titles.sections.lists',
  goals: 'titles.sections.goals',
  moderation: 'titles.sections.moderation',
  followers: 'titles.sections.followers',
  following: 'titles.sections.following',
};

interface TitleDescriptor {
  /** Key inside the `nav:titles` bundle, or null for the bare app name. */
  key: TitleKey | null;
  /**
   * Nested keys are resolved by the caller: i18next only expands `$t()` inside
   * translation values, not inside interpolation parameters.
   */
  sectionKey?: TitleKey;
  typeKey?: TitleKey;
  username?: string;
}

/**
 * Resolves a pathname to a translation key rather than a finished string, so
 * the document title follows the active language.
 */
function getTitleDescriptor(pathname: string): TitleDescriptor {
  const segments = pathname.split('/').filter(Boolean);

  if (segments.length === 0) return { key: 'titles.home' };

  if (segments[0] === 'login') return { key: 'titles.login' };
  if (segments[0] === 'register') return { key: 'titles.register' };
  if (segments[0] === 'forgot-password')
    return { key: 'titles.forgotPassword' };
  if (segments[0] === 'reset-password') return { key: 'titles.resetPassword' };
  if (segments[0] === 'verify-email') return { key: 'titles.verifyEmail' };

  if (segments[0] === 'settings') return { key: 'titles.settings' };
  if (segments[0] === 'media-request') return { key: 'titles.requestMedia' };
  if (segments[0] === 'reports') return { key: 'titles.reports' };
  if (segments[0] === 'notifications') return { key: 'titles.notifications' };
  if (segments[0] === 'recommendations')
    return { key: 'titles.recommendations' };
  if (segments[0] === 'activity') return { key: 'titles.sections.activity' };
  if (segments[0] === 'duels') return { key: 'titles.duels' };
  if (segments[0] === 'browse') return { key: 'titles.browse' };

  if (segments[0] === 'ranking') return { key: 'titles.ranking' };

  if (segments[0] === 'clubs') {
    if (segments[1] === 'create') return { key: 'titles.createClub' };
    if (segments.length === 1) return { key: 'titles.clubs' };
    if (segments[2] === 'media') {
      return {
        key: 'titles.clubSection',
        sectionKey:
          CLUB_SECTION_TITLE_KEYS[segments[4]] ?? 'titles.sections.media',
      };
    }
    return { key: 'titles.club' };
  }

  if (segments[0] === 'lists') {
    return { key: segments.length > 1 ? 'titles.list' : 'titles.lists' };
  }

  if (segments[0] === 'calculator') return { key: 'titles.calculator' };
  if (segments[0] === 'features') return { key: 'titles.features' };
  if (segments[0] === 'desktop') return { key: 'titles.desktop' };
  if (segments[0] === 'extension') return { key: 'titles.extensionConnect' };
  if (segments[0] === 'android') return { key: 'titles.android' };
  if (segments[0] === 'guidelines') return { key: 'titles.guidelines' };
  if (segments[0] === 'about') return { key: 'titles.about' };
  if (segments[0] === 'support') return { key: 'titles.support' };
  if (segments[0] === 'privacy') return { key: 'titles.privacy' };
  if (segments[0] === 'terms') return { key: 'titles.terms' };
  if (segments[0] === 'changelog') return { key: 'titles.changelog' };

  if (segments[0] === 'admin') return { key: 'titles.admin' };

  if (segments[0] === 'shared-log') return { key: 'titles.sharedLog' };

  const typeKey = MEDIA_TYPE_TITLE_KEYS[segments[0]];
  if (typeKey) {
    return { key: 'titles.mediaDetails', typeKey };
  }

  if (segments[0] === 'user') {
    return {
      key: 'titles.userSection',
      username: segments[1] || 'User',
      sectionKey:
        USER_SECTION_TITLE_KEYS[segments[2]] ?? 'titles.sections.profile',
    };
  }
  if (segments[0] === 'goals') return { key: 'titles.goals' };
  if (segments[0] === 'log') return { key: 'titles.createLog' };
  if (segments[0] === 'session') return { key: 'titles.sessionTimer' };
  if (segments[0] === 'records') return { key: 'native.records' };
  if (segments[0] === 'matchmedia') return { key: 'titles.matchMedia' };
  return { key: null };
}

function TitleManager() {
  const { pathname } = useLocation();
  const { t, i18n } = useTranslation(['nav', 'common']);

  useEffect(() => {
    const { key, sectionKey, typeKey, username } = getTitleDescriptor(pathname);

    if (!key) {
      document.title = APP_NAME;
      return;
    }

    const params: Record<string, string> = {};
    if (sectionKey) params.section = t(sectionKey);
    if (typeKey) params.type = t(typeKey);
    if (username) params.username = username;

    // The keys are already checked as ParseKeys above. Widening here only
    // relaxes the per-key interpolation signature, which cannot be expressed
    // over a union of keys.
    const translate = t as (
      key: TitleKey,
      params?: Record<string, string>,
    ) => string;

    document.title = `${translate(key, params)} • ${APP_NAME}`;
    // i18n.language is a dependency so the title is recomputed on switch
  }, [pathname, t, i18n.language]);

  return null;
}

/** Scroll positions by history entry, so Back and Forward return to the same place. */
const scrollPositions = new Map<string, number>();
const RESTORE_SCROLL_TIMEOUT_MS = 3000;

function ScrollToTop() {
  const { pathname, search, hash, key } = useLocation();
  const navigationType = useNavigationType();
  const previousPathnameRef = useRef(pathname);

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }

    return () => {
      if ('scrollRestoration' in window.history) {
        window.history.scrollRestoration = 'auto';
      }
    };
  }, []);

  useLayoutEffect(() => {
    const previousPathname = previousPathnameRef.current;
    const previousMediaTab = parseMediaTabRoute(previousPathname);
    const currentMediaTab = parseMediaTabRoute(pathname);

    const isSwitchingBetweenMediaTabs =
      previousMediaTab &&
      currentMediaTab &&
      previousMediaTab.key === currentMediaTab.key &&
      previousMediaTab.section !== currentMediaTab.section;

    previousPathnameRef.current = pathname;

    if (isSwitchingBetweenMediaTabs) return;

    const save = () => scrollPositions.set(key, window.scrollY);
    const target =
      navigationType === 'POP' ? (scrollPositions.get(key) ?? 0) : 0;

    if (target === 0) {
      // Reset both window/document scroll and any app-level scroll container.
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      const main = document.querySelector('main');
      if (main) main.scrollTop = 0;
      window.addEventListener('scroll', save, { passive: true });
      return () => window.removeEventListener('scroll', save);
    }

    // The page can be shorter than the saved position until its data loads.
    // Try again when the content grows. Stop when the user takes control.
    let restoring = true;
    const restore = () => {
      window.scrollTo({ top: target, left: 0, behavior: 'auto' });
      if (Math.abs(window.scrollY - target) < 2) restoring = false;
    };
    const stop = () => {
      restoring = false;
    };
    const onScroll = () => {
      if (!restoring) save();
    };
    const observer = new ResizeObserver(() => {
      if (restoring) restore();
    });
    const main = document.querySelector('main');
    if (main) observer.observe(main);
    // A cached page already has its full height, so restore before the first paint.
    restore();
    const frame = requestAnimationFrame(restore);
    const timeout = window.setTimeout(stop, RESTORE_SCROLL_TIMEOUT_MS);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('keydown', stop);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [pathname, search, hash, key, navigationType]);

  return null;
}

function App() {
  const user = useUserDataStore((state) => state.user);

  if (isMobileApp()) return <><TitleManager /><NativeShell /></>;

  return (
    <div className={user ? 'app-shell mobile-nav-shell' : 'app-shell'}>
      <TitleManager />
      <ScrollToTop />
      <Header />
      <ToastContainer autoClose={2000} position="bottom-right" />
      <main className="min-w-0 flex-1 bg-base-200">
        <Outlet />
      </main>
      <Footer />
      <MobileBottomNav />
    </div>
  );
}

export default App;
