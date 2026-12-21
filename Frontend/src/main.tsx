import Spinner from './components/ui/Spinner';
import './index.css';
import './native/native.css';
import '@fontsource-variable/inter';
import 'react-image-crop/dist/ReactCrop.css';
import 'react-toastify/dist/ReactToastify.css';
import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import {
  createBrowserRouter,
  createRoutesFromElements,
  Navigate,
  Route,
  RouterProvider,
} from 'react-router-dom';
import RootLayout from './components/RootLayout.tsx';
import QueryProvider from './components/QueryProvider';
import { isNativeApp } from './utils/nativeRuntime';
import { I18nextProvider } from 'react-i18next';
import i18n, { initI18n, resolveInitialLanguage } from './i18n';
import { TimezoneProvider } from './contexts/TimezoneContext.tsx';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';
import { setupChunkLoadRecoveryListeners } from './utils/chunkRecovery';
import { installToastDefaults } from './utils/toastDefaults';
import {
  applyAppTheme,
  canManageCustomThemes,
  getSelectedCustomTheme,
  isCustomTheme,
} from './utils/appTheme';
import type { ICustomTheme } from './types';
import { initializeMobileSession } from './offline/mobileSession';
import { useUserDataStore } from './store/userData';
import { isMobileApp } from './utils/nativeRuntime';

function resolveInitialTheme() {
  if (typeof window === 'undefined') {
    return 'dark';
  }

  const savedTheme = localStorage.getItem('theme') || 'system';

  if (savedTheme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }

  return savedTheme;
}

const initialLanguage = resolveInitialLanguage();

if (typeof document !== 'undefined') {
  if (isMobileApp()) document.documentElement.dataset.nativeApp = 'true';
  let palette: ICustomTheme | undefined;
  if (localStorage.getItem('theme') === 'custom') {
    try {
      const savedUser = JSON.parse(localStorage.getItem('userData') || '{}')
        ?.state?.user;
      if (canManageCustomThemes(savedUser)) {
        palette = getSelectedCustomTheme(savedUser.settings);
      }
    } catch {
      /* Ignore malformed saved state. */
    }
  }
  applyAppTheme(
    localStorage.getItem('theme') === 'custom' && isCustomTheme(palette)
      ? 'custom'
      : resolveInitialTheme(),
    palette,
  );
  document.documentElement.lang = initialLanguage;
}

if (typeof window !== 'undefined') {
  setupChunkLoadRecoveryListeners();
  installToastDefaults();
}

const App = lazy(() => import('./App.tsx'));
const CalculatorScreen = lazy(() => import('./screens/CalculatorScreen.tsx'));
const FeaturesScreen = lazy(() => import('./screens/FeaturesScreen.tsx'));
const DesktopAppScreen = lazy(() => import('./screens/DesktopAppScreen.tsx'));
const AndroidAppScreen = lazy(() => import('./screens/AndroidAppScreen.tsx'));
const HomeScreen = lazy(() => import('./screens/HomeScreen.tsx'));
const NativeRecordsScreen = lazy(() => import('./native/NativeRecordsScreen'));
const ListScreen = lazy(() => import('./screens/ListScreen.tsx'));
const LoginScreen = lazy(() => import('./screens/LoginScreen.tsx'));
const LogScreen = lazy(() => import('./screens/LogScreen.tsx'));
const SessionTimerScreen = lazy(() => import('./screens/SessionTimerScreen.tsx'));
const MatchMedia = lazy(() => import('./screens/MatchMedia.tsx'));
const MediaDetails = lazy(() => import('./screens/MediaDetails.tsx'));
const MediaHeader = lazy(() => import('./components/MediaHeader.tsx'));
const NotFound = lazy(() => import('./screens/NotFound.tsx'));
const NotificationsScreen = lazy(
  () => import('./screens/NotificationsScreen.tsx'),
);
const ProfileHeader = lazy(() => import('./components/ProfileHeader.tsx'));
const ProfileScreen = lazy(() => import('./screens/ProfileScreen.tsx'));
const ProtectedRoutes = lazy(() => import('./contexts/protectedRoute.tsx'));
const RankingScreen = lazy(() => import('./screens/RankingScreen.tsx'));
const RegisterScreen = lazy(() => import('./screens/RegisterScreen.tsx'));
const SettingsScreen = lazy(() => import('./screens/SettingsScreen.tsx'));
const SharedLogScreen = lazy(() => import('./screens/SharedLogScreen.tsx'));
const StatsScreen = lazy(() => import('./screens/StatsScreen.tsx'));
const WrappedScreen = lazy(() => import('./screens/WrappedScreen.tsx'));
const TextHooker = lazy(() => import('./screens/HookerScreen.tsx'));
const MediaSocial = lazy(() => import('./screens/MediaSocial.tsx'));
const MediaCharacters = lazy(() => import('./screens/MediaCharacters.tsx'));
const MediaGuide = lazy(() => import('./screens/MediaGuide.tsx'));
const MediaReviews = lazy(() => import('./screens/MediaReviews.tsx'));
const MediaWriteReview = lazy(() => import('./screens/MediaWriteReview.tsx'));
const ReviewDetailScreen = lazy(
  () => import('./screens/ReviewDetailScreen.tsx'),
);
const AdminScreen = lazy(() => import('./screens/AdminScreen.tsx'));
const ClubsScreen = lazy(() => import('./screens/ClubsScreen.tsx'));
const CreateClubScreen = lazy(() => import('./screens/CreateClubScreen.tsx'));
const ClubDetailScreen = lazy(() => import('./screens/ClubDetailScreen.tsx'));
const ClubMediaHeader = lazy(
  () => import('./components/club/ClubMediaHeader.tsx'),
);
const ClubMediaInfo = lazy(() => import('./screens/ClubMediaInfo.tsx'));
const ClubMediaActivity = lazy(() => import('./screens/ClubMediaActivity.tsx'));
const ClubMediaRankings = lazy(() => import('./screens/ClubMediaRankings.tsx'));
const GoalsScreen = lazy(() => import('./screens/GoalsScreen.tsx'));
const GuidelinesScreen = lazy(() => import('./screens/GuidelinesScreen.tsx'));
const SupportScreen = lazy(() => import('./screens/SupportScreen.tsx'));
const PrivacyPolicyScreen = lazy(
  () => import('./screens/PrivacyPolicyScreen.tsx'),
);
const TermsOfServiceScreen = lazy(
  () => import('./screens/TermsOfServiceScreen.tsx'),
);
const RefundPolicyScreen = lazy(
  () => import('./screens/RefundPolicyScreen.tsx'),
);
const ChangelogScreen = lazy(() => import('./screens/ChangelogScreen.tsx'));
const ForgotPasswordScreen = lazy(
  () => import('./screens/ForgotPasswordScreen.tsx'),
);
const ResetPasswordScreen = lazy(
  () => import('./screens/ResetPasswordScreen.tsx'),
);
const VerifyEmailScreen = lazy(() => import('./screens/VerifyEmailScreen.tsx'));
const TextHookerDashboard = lazy(
  () => import('./screens/TextHookerDashboard.tsx'),
);
const ProfileModerationScreen = lazy(
  () => import('./screens/ProfileModerationScreen.tsx'),
);
const AchievementsScreen = lazy(
  () => import('./screens/AchievementsScreen.tsx'),
);
const MediaRequestScreen = lazy(
  () => import('./screens/MediaRequestScreen.tsx'),
);
const ReportsScreen = lazy(() => import('./screens/ReportsScreen.tsx'));
const BrowseScreen = lazy(() => import('./screens/BrowseScreen.tsx'));
const ListsDiscoverScreen = lazy(
  () => import('./screens/ListsDiscoverScreen.tsx'),
);
const MediaListDetailScreen = lazy(
  () => import('./screens/MediaListDetailScreen.tsx'),
);
const UserListsScreen = lazy(() => import('./screens/UserListsScreen.tsx'));
const ConnectionsScreen = lazy(() => import('./screens/ConnectionsScreen.tsx'));
const ExtensionConnectScreen = lazy(
  () => import('./screens/ExtensionConnectScreen.tsx'),
);
const ActivityScreen = lazy(() => import('./screens/ActivityScreen.tsx'));
const DuelsScreen = lazy(() => import('./screens/DuelsScreen.tsx'));
const RecommendationsScreen = lazy(
  () => import('./screens/RecommendationsScreen.tsx'),
);

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route
      path="/"
      element={<RootLayout />}
      errorElement={<RouteErrorBoundary />}
    >
      <Route element={<ProtectedRoutes />}>
        <Route path=":mediaType/:mediaId/texthooker" element={<TextHooker />} />
        <Route path="texthooker/:contentId" element={<TextHooker />} />
        <Route path="texthooker/session" element={<TextHooker />} />
      </Route>
      <Route path="/" element={<App />}>
        <Route index={true} path="/" element={<HomeScreen />} />
        <Route path="login" element={<LoginScreen />} />
        <Route path="register" element={<RegisterScreen />} />
        <Route path="forgot-password" element={<ForgotPasswordScreen />} />
        <Route path="reset-password/:token" element={<ResetPasswordScreen />} />
        <Route path="verify-email/:token" element={<VerifyEmailScreen />} />
        <Route path="ranking" element={<RankingScreen />} />
        <Route path="clubs" element={<ClubsScreen />} />
        <Route path="clubs/create" element={<CreateClubScreen />} />
        <Route path="clubs/:clubId" element={<ClubDetailScreen />} />
        <Route
          path="clubs/:clubId/media/:mediaId"
          element={<ClubMediaHeader />}
        >
          <Route index element={<ClubMediaInfo />} />
          <Route path="activity" element={<ClubMediaActivity />} />
          <Route path="rankings" element={<ClubMediaRankings />} />
        </Route>
        <Route path="browse" element={<BrowseScreen />} />
        <Route path="lists" element={<ListsDiscoverScreen />} />
        <Route path="lists/:listId" element={<MediaListDetailScreen />} />
        <Route path="calculator" element={<CalculatorScreen />} />
        <Route path="features" element={<FeaturesScreen />} />
        <Route path="desktop" element={<DesktopAppScreen />} />
        <Route path="android" element={<AndroidAppScreen />} />
        <Route path="extension/connect" element={<ExtensionConnectScreen />} />
        <Route path="guidelines" element={<GuidelinesScreen />} />
        <Route path="support" element={<SupportScreen />} />
        <Route path="privacy" element={<PrivacyPolicyScreen />} />
        <Route path="terms" element={<TermsOfServiceScreen />} />
        <Route path="refund-policy" element={<RefundPolicyScreen />} />
        <Route path="changelog" element={<ChangelogScreen />} />
        <Route path="texthooker" element={<TextHookerDashboard />} />
        <Route path="admin" element={<AdminScreen />} />
        <Route path="/shared-log/:logId" element={<SharedLogScreen />} />
        <Route path="user/:username" element={<ProfileHeader />}>
          <Route index element={<ProfileScreen />} />
          {/* The Overview shows all activity. Keep old links working. */}
          <Route path="activity" element={<Navigate to=".." replace />} />
          <Route path="stats" element={<StatsScreen />} />
          <Route path="wrapped" element={<WrappedScreen />} />
          <Route path="list" element={<ListScreen />} />
          <Route path="lists" element={<UserListsScreen />} />
          <Route path="goals" element={<GoalsScreen />} />
          <Route path="moderation" element={<ProfileModerationScreen />} />
          <Route path="achievements" element={<AchievementsScreen />} />
          <Route
            path="followers"
            element={<ConnectionsScreen direction="followers" />}
          />
          <Route
            path="following"
            element={<ConnectionsScreen direction="following" />}
          />
        </Route>
        <Route path="review/:reviewId" element={<ReviewDetailScreen />} />
        <Route element={<ProtectedRoutes />}>
          {isMobileApp() && <Route path="records" element={<NativeRecordsScreen />} />}
          {isMobileApp() && <Route path="session" element={<SessionTimerScreen />} />}
          <Route index path="log" element={<LogScreen />} />
          <Route path="matchmedia" element={<MatchMedia />} />
          <Route path="notifications" element={<NotificationsScreen />} />
          <Route path="recommendations" element={<RecommendationsScreen />} />
          <Route path="activity/:activityId" element={<ActivityScreen />} />
          <Route path="duels" element={<DuelsScreen />} />
          <Route path="settings" element={<SettingsScreen />} />
          <Route path="media-request" element={<MediaRequestScreen />} />
          <Route path="reports" element={<ReportsScreen />} />
          <Route path="achievements" element={<AchievementsScreen />} />
          <Route
            path=":mediaType/:mediaId/texthooker"
            element={<TextHooker />}
          />
          <Route path="texthooker/session" element={<TextHooker />} />
        </Route>
        <Route path=":mediaType/:mediaId/:username?" element={<MediaHeader />}>
          <Route index element={<MediaDetails />} />
          <Route path="reviews" element={<MediaReviews />} />
          <Route path="reviews/write" element={<MediaWriteReview />} />
          <Route path="social" element={<MediaSocial />} />
          <Route path="characters" element={<MediaCharacters />} />
          <Route path="guide" element={<MediaGuide />} />
        </Route>
        <Route path="404" element={<NotFound />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Route>,
  ),
);

// Global click handler for Discord-style spoilers (click to reveal/hide)
document.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest('.spoiler');
  if (target) {
    target.classList.toggle('revealed');
  }
});

// Translations are awaited before the first render so there is never a flash of
// English and no component has to suspend on a missing namespace.
async function bootstrap() {
  // Google image hosts answer 429 to the Referer of the app WebView (https://localhost).
  if (isNativeApp()) {
    const referrer = document.createElement('meta');
    referrer.name = 'referrer';
    referrer.content = 'no-referrer';
    document.head.appendChild(referrer);
  }
  await initI18n(initialLanguage);
  if (!(await initializeMobileSession())) {
    useUserDataStore.getState().logout();
  }

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <I18nextProvider i18n={i18n}>
        <QueryProvider>
          <TimezoneProvider>
            <Suspense
              fallback={
                <div className="min-h-screen bg-base-200 flex items-center justify-center">
                  <Spinner size="lg" className="text-primary" />
                </div>
              }
            >
              <RouterProvider router={router} />
            </Suspense>
          </TimezoneProvider>
        </QueryProvider>
      </I18nextProvider>
    </React.StrictMode>,
  );
}

void bootstrap();
