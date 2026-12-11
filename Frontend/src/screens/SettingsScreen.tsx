import Spinner from '../components/ui/Spinner';
import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
  useMemo,
} from 'react';
import Field from '../components/ui/Field';
import Button from '../components/ui/Button';
import DropdownSelect from '../components/ui/DropdownSelect';
import NativeSettingsIndex from '../native/NativeSettingsIndex';
import { isMobileApp } from '../utils/nativeRuntime';
import { useNativeUnsavedChanges } from '../native/NativeDirtyContext';
import UnsavedChangesGuard from '../components/UnsavedChangesGuard';
import { buttonClass } from '../components/ui/buttons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  clearUserDataFn,
  importLogFileFn,
  importLogsFn,
  exportLogsCSVFn,
  updateUserFn,
  getPatreonStatusFn,
  recheckPatreonMembershipFn,
  unlinkPatreonAccountFn,
  updateCustomBadgeTextFn,
  updateBadgeColorsFn,
  updateBadgeVisibilityFn,
  initiatePatreonOAuthFn,
  resendVerificationEmailFn,
  listApiKeysFn,
  generateApiKeyFn,
  deleteApiKeyFn,
  updateProfileLayoutFn,
  getAnilistStatusFn,
  initiateAnilistOAuthFn,
  unlinkAnilistAccountFn,
  updateAnilistSettingsFn,
  syncAnilistNowFn,
  backfillAnilistFn,
  type IUpdateAnilistSettings,
  type IApiKey,
  type ICreatedApiKey,
} from '../api/trackerApi';
import { searchAnilist } from '../api/anilistApi';
import { useDebounce } from '../hooks/useDebounce';
import { toast } from 'react-toastify';
import { AxiosError } from 'axios';
import {
  ILoginResponse,
  ProfileWidgetLayout,
  type IAnilistMediaExclusion,
  type IAnilistStatus,
  type IMediaDocument,
} from '../types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUserDataStore } from '../store/userData';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  PROFILE_WIDGETS,
  PROFILE_WIDGET_META,
  resolveProfileLayout,
} from '../utils/profileWidgets';
import { Trans, useTranslation } from 'react-i18next';
import LanguagePicker from '../components/LanguagePicker';
import ThemeSwitcher from '../components/ThemeSwitcher';
import TimezonePicker from '../components/TimezonePicker';
import TagManager from '../components/TagManager';
import CustomizationSettings from '../components/settings/CustomizationSettings';
import ManualImmersionSettings from '../components/settings/ManualImmersionSettings';
import VndbImportModal from '../components/VndbImportModal';
import SocialPrivacySettings from '../components/settings/SocialPrivacySettings';
import { PercentCrop } from 'react-image-crop';
import { canvasPreview } from '../utils/canvasPreview';
import ImageCropDialog, {
  ImageCropResult,
} from '../components/ImageCropDialog';
import Wheel from '@uiw/react-color-wheel';
import { getUserTimezone } from '../utils/timezone';
import { getApiErrorMessage } from '../utils/apiError';
import { confirmDialog } from '../utils/confirmDialog';
import type { ParseKeys } from 'i18next';
import { renderMarkdownWithSpoilers } from '../utils/markdown';
import MarkdownContent from '../components/ui/MarkdownContent';
import { MentionButton } from '../components/mentions/MentionPicker';
import MentionAutocomplete from '../components/mentions/MentionAutocomplete';
import {
  Bold,
  CloudDownload,
  CloudUpload,
  Clock3,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Heart,
  HeartHandshake,
  Info,
  Image as ImageIcon,
  Italic,
  KeyRound,
  Link as LinkIcon,
  Link2,
  Lock,
  List,
  ListOrdered,
  Mail,
  MonitorPlay,
  Palette,
  Quote,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Tag,
  TriangleAlert,
  Type,
  Unlink2,
  UserRound,
  XCircle,
  EyeOff,
  HelpCircle,
  Download,
  Key,
  Copy,
  Check,
  Trash2,
  Plus,
  Eye,
  SplitSquareHorizontal,
  GripVertical,
  LayoutList,
  RotateCcw,
  Search,
  Film,
  X,
  ListPlus,
} from 'lucide-react';
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength } from '../utils/displayName';

const ABOUT_MAX_LENGTH = 2000;
const DAY_START_HOURS = Array.from({ length: 13 }, (_, hour) => hour);
const DEFAULT_BADGE_COLOR = '#ff69b4';
const DEFAULT_BADGE_TEXT_COLOR = '#ffffff';
const PRESET_BADGE_BACKGROUNDS = ['primary', 'secondary', 'rainbow'] as const;
const PRESET_BADGE_TEXT_COLORS = [
  'primary-content',
  'secondary-content',
] as const;
const IMPORT_TYPE_LABELS: Record<
  'tmw' | 'manabe' | 'vncr' | 'kechimochi' | 'other',
  string
> = {
  tmw: 'TheMoeWay (.csv)',
  manabe: 'Manabe (.tsv)',
  vncr: 'VN-CSV (.csv)',
  kechimochi: 'Kechimochi (.csv)',
  other: 'NihongoTracker | Other (.csv)',
};

type PatreonStatus = {
  patreonEmail?: string;
  patreonId?: string;
  tier?: 'donator' | 'enthusiast' | 'consumer' | null;
  customBadgeText?: string;
  badgeColor?: string;
  badgeTextColor?: string;
  hideBadge?: boolean;
  isActive: boolean;
};

type GifCropMetadata = {
  x: number;
  y: number;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
};

const MAX_AVATAR_SIZE_MB_DEFAULT = 3;
const MAX_BANNER_SIZE_MB_DEFAULT = 6;
const MAX_MEDIA_SIZE_MB_PATREON = 8;

// Kept out of the t() call: inline string options confuse the i18next
// extractor, which reads them as namespace names.
const AVATAR_DIMENSIONS = '230x230';
const BANNER_DIMENSIONS = '1700x330';

// The profile header paints the banner with `bg-cover` at a fixed height, so a
// crop that is taller than the header gets cut again on display. Crop at the
// header's own ratio instead: only the sides are trimmed on narrow screens.
const BANNER_ASPECT_RATIO = 1700 / 330;
const BANNER_ASPECT_CSS = '1700 / 330';

const toBytesFromMb = (mb: number): number => mb * 1024 * 1024;

const isGifMimeType = (mimeType?: string | null): boolean =>
  (mimeType ?? '').toLowerCase() === 'image/gif';

const isGifUploadFile = (file: File): boolean =>
  isGifMimeType(file.type) || file.name.toLowerCase().endsWith('.gif');

const sanitizeHex = (value: string): string | null => {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  const normalized = trimmed.startsWith('#')
    ? trimmed.toLowerCase()
    : `#${trimmed.toLowerCase()}`;
  const hexRegex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/;
  return hexRegex.test(normalized) ? normalized : null;
};

const expandHex = (hex: string): string => {
  if (hex.length === 4) {
    const [, r, g, b] = hex;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return hex;
};

const getContrastColor = (value: string | null): string => {
  if (!value) {
    return '#1f2937';
  }
  const sanitized = sanitizeHex(value);
  if (!sanitized) {
    return '#1f2937';
  }
  const hex = expandHex(sanitized);
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#1f2937' : '#ffffff';
};

const isPresetBackground = (value: string | null | undefined): boolean => {
  return value
    ? PRESET_BADGE_BACKGROUNDS.includes(
        value as (typeof PRESET_BADGE_BACKGROUNDS)[number],
      )
    : false;
};

const isPresetTextColor = (value: string | null | undefined): boolean => {
  return value
    ? PRESET_BADGE_TEXT_COLORS.includes(
        value as (typeof PRESET_BADGE_TEXT_COLORS)[number],
      )
    : false;
};

type AboutEditorProps = {
  aboutRef: React.MutableRefObject<string>;
  maxLength: number;
  onSelectionChange?: (
    selection: { start: number; end: number } | null,
  ) => void;
  initialValue?: string; // Used to trigger re-sync when user data changes
  onSave?: () => void;
  isSaving?: boolean;
  onPreviewChange?: (text: string) => void;
};

export type AboutEditorHandle = {
  insertSnippet: (prefix: string, suffix: string, placeholder: string) => void;
  getTextarea: () => HTMLTextAreaElement | null;
  needsLineBreak: () => boolean;
};

const AboutEditor = forwardRef<AboutEditorHandle, AboutEditorProps>(
  function AboutEditor(
    {
      aboutRef,
      maxLength,
      onSelectionChange,
      initialValue,
      onSave,
      isSaving,
      onPreviewChange,
    },
    ref,
  ) {
    const { t } = useTranslation('settings');
    const [length, setLength] = useState(aboutRef.current.length);
    const [value, setValue] = useState(aboutRef.current);
    const [isDirty, setIsDirty] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const lengthTimeoutRef = useRef<number | null>(null);

    // Sync when initialValue changes (e.g., on user data load)
    useEffect(() => {
      if (initialValue !== undefined && initialValue !== value) {
        setValue(initialValue);
        setLength(initialValue.length);
        aboutRef.current = initialValue;
        setIsDirty(false);
        onPreviewChange?.(initialValue);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialValue, aboutRef]);

    // Reset dirty state after save completes
    useEffect(() => {
      if (!isSaving && isDirty && initialValue === value) {
        setIsDirty(false);
      }
    }, [isSaving, isDirty, initialValue, value]);

    const needsLineBreak = useCallback(() => {
      const textarea = textareaRef.current;
      if (!textarea) return false;
      const selectionStart = textarea.selectionStart ?? value.length;
      if (selectionStart === 0) return false;
      return value[selectionStart - 1] !== '\n';
    }, [value]);

    const insertSnippet = useCallback(
      (prefix: string, suffix: string, placeholder: string) => {
        const textarea = textareaRef.current;
        if (!textarea) return;

        const selectionStart = textarea.selectionStart ?? value.length;
        const selectionEnd = textarea.selectionEnd ?? value.length;
        const selectedText =
          selectionStart !== selectionEnd
            ? value.slice(selectionStart, selectionEnd)
            : placeholder;

        const newValue =
          value.slice(0, selectionStart) +
          prefix +
          selectedText +
          suffix +
          value.slice(selectionEnd);

        if (newValue.length > maxLength) {
          toast.error(t('toast.aboutMaxLength'));
          return;
        }

        setValue(newValue);
        aboutRef.current = newValue;
        setLength(newValue.length);
        onPreviewChange?.(newValue);

        // Set cursor position after React re-renders
        requestAnimationFrame(() => {
          textarea.focus();
          const startPos = selectionStart + prefix.length;
          const endPos = startPos + selectedText.length;
          textarea.setSelectionRange(startPos, endPos);
        });
      },
      [value, maxLength, aboutRef, onPreviewChange, t],
    );

    useImperativeHandle(
      ref,
      () => ({
        insertSnippet,
        getTextarea: () => textareaRef.current,
        needsLineBreak,
      }),
      [insertSnippet, needsLineBreak],
    );

    return (
      <>
        <textarea
          className="textarea focus:textarea-primary transition-colors w-full min-h-48 font-mono text-sm"
          placeholder={t('profile.aboutPlaceholder')}
          value={value}
          maxLength={maxLength}
          ref={textareaRef}
          onChange={(e) => {
            const newValue = e.target.value;
            setValue(newValue);
            aboutRef.current = newValue;
            setIsDirty(newValue !== (initialValue || ''));
            onPreviewChange?.(newValue);
            if (lengthTimeoutRef.current === null) {
              lengthTimeoutRef.current = window.setTimeout(() => {
                setLength(newValue.length);
                lengthTimeoutRef.current = null;
              }, 120);
            }
          }}
          onFocus={(e) => {
            const selection = {
              start: e.currentTarget.selectionStart,
              end: e.currentTarget.selectionEnd,
            };
            onSelectionChange?.(selection);
          }}
          onSelect={(e) => {
            const target = e.target as HTMLTextAreaElement;
            const selection = {
              start: target.selectionStart,
              end: target.selectionEnd,
            };
            onSelectionChange?.(selection);
          }}
        ></textarea>
        <MentionAutocomplete
          textareaRef={textareaRef}
          maxLength={maxLength}
          onChange={(newValue) => {
            setValue(newValue);
            aboutRef.current = newValue;
            setLength(newValue.length);
            setIsDirty(newValue !== (initialValue || ''));
            onPreviewChange?.(newValue);
          }}
        />
        <div className="flex justify-between items-center">
          <label className="label py-1"></label>
          <span className="text-base-content/70">
            {length}/{maxLength}
          </span>
        </div>
        {onSave && isDirty && (
          <div className="flex justify-end mt-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onSave}
              disabled={isSaving}
            >
              {isSaving ? (
                <Spinner size="sm" />
              ) : (
                t('profile.saveAbout')
              )}
            </button>
          </div>
        )}
      </>
    );
  },
);

type SettingsTab =
  | 'profile'
  | 'customization'
  | 'account'
  | 'preferences'
  | 'privacy'
  | 'patreon'
  | 'advanced';

const TAB_CONFIG = [
  { id: 'profile', labelKey: 'tabs.profile', icon: UserRound },
  { id: 'customization', labelKey: 'tabs.customization', icon: Palette },
  { id: 'account', labelKey: 'tabs.account', icon: ShieldCheck },
  { id: 'preferences', labelKey: 'tabs.preferences', icon: Settings2 },
  { id: 'privacy', labelKey: 'tabs.privacy', icon: Lock },
  { id: 'patreon', labelKey: 'tabs.patreon', icon: Heart },
  { id: 'advanced', labelKey: 'tabs.advanced', icon: CloudDownload },
] as const satisfies readonly {
  id: SettingsTab;
  labelKey: string;
  icon: React.ElementType;
}[];

function SettingsScreen() {
  const { t } = useTranslation('settings');
  const { t: tCommon } = useTranslation('common');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user, setUser } = useUserDataStore();
  const detectedTimezone = getUserTimezone();
  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    TAB_CONFIG.some(({ id }) => id === searchParams.get('tab'))
      ? searchParams.get('tab') as SettingsTab
      : 'profile',
  );
  const [nativeDirty, setNativeDirty] = useState(false);
  const [patreonStatus, setPatreonStatus] = useState<PatreonStatus>({
    isActive: false,
  });
  const [apiKeys, setApiKeys] = useState<IApiKey[]>([]);
  const [apiKeyName, setApiKeyName] = useState('');
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<ICreatedApiKey | null>(
    null,
  );
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [username, setUsername] = useState(user?.username || '');
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [discordId, setDiscordId] = useState(user?.discordId || '');
  const aboutRef = useRef(user?.about || '');
  const [aboutPreviewText, setAboutPreviewText] = useState(user?.about || '');
  const [aboutViewMode, setAboutViewMode] = useState<
    'edit' | 'preview' | 'split'
  >(isMobileApp() ? 'edit' : 'split');
  const [customBadgeText, setCustomBadgeText] = useState(
    user?.patreon?.customBadgeText || '',
  );
  const [hideBadge, setHideBadge] = useState(user?.patreon?.hideBadge ?? false);
  const [badgeColor, setBadgeColor] = useState<string>(
    user?.patreon?.badgeColor || DEFAULT_BADGE_COLOR,
  );
  const [badgeTextColor, setBadgeTextColor] = useState<string>(
    user?.patreon?.badgeTextColor || DEFAULT_BADGE_TEXT_COLOR,
  );
  const [pendingBadgeColor, setPendingBadgeColor] = useState<string | null>(
    null,
  );
  const [pendingBadgeTextColor, setPendingBadgeTextColor] = useState<
    string | null
  >(null);
  const [isInitiatingOAuth, setIsInitiatingOAuth] = useState(false);
  const [vndbImportOpen, setVndbImportOpen] = useState(false);
  const [blurAdult, setBlurAdult] = useState(
    user?.settings?.blurAdultContent || false,
  );
  const [hideAdultFromSearch, setHideAdultFromSearch] = useState(
    user?.settings?.hideAdultFromSearch ?? false,
  );
  const [hideUnmatchedAlert, setHideUnmatchedAlert] = useState(
    user?.settings?.hideUnmatchedLogsAlert || false,
  );
  const [hideRankingFeatures, setHideRankingFeatures] = useState(
    user?.settings?.hideRankingFeatures || false,
  );
  const [timezone, setTimezone] = useState(
    user?.settings?.timezone || detectedTimezone,
  );
  const [weekStartsOn, setWeekStartsOn] = useState<0 | 1>(
    user?.settings?.weekStartsOn ?? 1,
  );
  const [dayStartHour, setDayStartHour] = useState(
    user?.settings?.dayStartHour ?? 0,
  );
  const [isInitialized, setIsInitialized] = useState(false);
  const [avatarSrc, setAvatarSrc] = useState<string>('');
  const [bannerSrc, setBannerSrc] = useState<string>('');
  const [showAvatarCrop, setShowAvatarCrop] = useState(false);
  const [showBannerCrop, setShowBannerCrop] = useState(false);
  const [croppedAvatarFile, setCroppedAvatarFile] = useState<File | null>(null);
  const [croppedBannerFile, setCroppedBannerFile] = useState<File | null>(null);
  const [avatarCropMetadata, setAvatarCropMetadata] =
    useState<GifCropMetadata | null>(null);
  const [bannerCropMetadata, setBannerCropMetadata] =
    useState<GifCropMetadata | null>(null);
  const [avatarFileName, setAvatarFileName] = useState<string | null>(null);
  const [bannerFileName, setBannerFileName] = useState<string | null>(null);
  const [avatarMimeType, setAvatarMimeType] = useState<string | null>(null);
  const [bannerMimeType, setBannerMimeType] = useState<string | null>(null);
  const [avatarOriginalFileName, setAvatarOriginalFileName] = useState<
    string | null
  >(null);
  const [bannerOriginalFileName, setBannerOriginalFileName] = useState<
    string | null
  >(null);
  const [avatarMarkedForRemoval, setAvatarMarkedForRemoval] = useState(false);
  const [bannerMarkedForRemoval, setBannerMarkedForRemoval] = useState(false);
  const [importType, setImportType] = useState<
    'tmw' | 'manabe' | 'vncr' | 'kechimochi' | 'other' | null
  >(null);
  const confirmUsernameRef = useRef<HTMLInputElement>(null);
  const [isUsernameMatch, setIsUsernameMatch] = useState(false);
  const [isEmailChanged, setIsEmailChanged] = useState(false);
  const [hasPassword, setHasPassword] = useState(false);
  const [hasNewPassword, setHasNewPassword] = useState(false);
  const [passwordsMatch, setPasswordsMatch] = useState(true);
  const [showEmailSentModal, setShowEmailSentModal] = useState(false);
  const [emailSentTo, setEmailSentTo] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const avatarPreviewCanvasRef = useRef<HTMLCanvasElement>(null);
  const bannerPreviewCanvasRef = useRef<HTMLCanvasElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const advancedOptionsRef = useRef<HTMLDetailsElement>(null);
  const aboutEditorRef = useRef<AboutEditorHandle>(null);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const imageUrlInputRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const newPasswordRef = useRef<HTMLInputElement>(null);
  const newPasswordConfirmRef = useRef<HTMLInputElement>(null);
  const discordPasswordRef = useRef<HTMLInputElement>(null);

  const hasPatreonMediaAccess =
    user?.patreon?.isActive &&
    (user?.patreon?.tier === 'enthusiast' ||
      user?.patreon?.tier === 'consumer');
  const avatarMaxSizeMb = hasPatreonMediaAccess
    ? MAX_MEDIA_SIZE_MB_PATREON
    : MAX_AVATAR_SIZE_MB_DEFAULT;
  const bannerMaxSizeMb = hasPatreonMediaAccess
    ? MAX_MEDIA_SIZE_MB_PATREON
    : MAX_BANNER_SIZE_MB_DEFAULT;
  const avatarMaxSizeBytes = toBytesFromMb(avatarMaxSizeMb);
  const bannerMaxSizeBytes = toBytesFromMb(bannerMaxSizeMb);

  useEffect(() => {
    if (isImageModalOpen) {
      requestAnimationFrame(() => {
        imageUrlInputRef.current?.focus();
      });
    }
  }, [isImageModalOpen]);

  const { mutate: updateUser, isPending } = useMutation({
    mutationFn: updateUserFn,
    onSuccess: (data: ILoginResponse, variables: FormData) => {
      clearNativeDirty();
      setNativeDirty(false);
      const submittedEmail = variables.get('email');
      const normalizedSubmittedEmail =
        typeof submittedEmail === 'string' ? submittedEmail.trim() : null;
      const normalizedCurrentEmail = user?.email?.trim() || '';
      const emailWasChanged =
        normalizedSubmittedEmail !== null &&
        normalizedSubmittedEmail !== normalizedCurrentEmail;

      if (emailWasChanged) {
        setEmailSentTo(normalizedSubmittedEmail);
        setShowEmailSentModal(true);
        setResendCooldown(60); // Start cooldown immediately after sending verification email
      } else {
        // Only show toast if email was not changed (no modal will be shown)
        toast.success(t('toast.userUpdated'));
      }

      setUser(data);
      aboutRef.current = data.about || '';
      // AboutEditor will sync automatically via useEffect
      if (avatarInputRef.current) {
        avatarInputRef.current.value = '';
      }
      setCroppedAvatarFile(null);
      setAvatarCropMetadata(null);
      setAvatarFileName(null);
      setAvatarOriginalFileName(null);
      setAvatarMimeType(null);
      setAvatarMarkedForRemoval(false);
      if (avatarPreviewCanvasRef.current) {
        const canvas = avatarPreviewCanvasRef.current;
        const context = canvas.getContext('2d');
        if (context) {
          context.clearRect(0, 0, canvas.width, canvas.height);
        }
        canvas.classList.add('hidden');
      }
      if (bannerInputRef.current) {
        bannerInputRef.current.value = '';
      }
      setCroppedBannerFile(null);
      setBannerCropMetadata(null);
      setBannerFileName(null);
      setBannerOriginalFileName(null);
      setBannerMimeType(null);
      setBannerMarkedForRemoval(false);
      if (bannerPreviewCanvasRef.current) {
        const canvas = bannerPreviewCanvasRef.current;
        const context = canvas.getContext('2d');
        if (context) {
          context.clearRect(0, 0, canvas.width, canvas.height);
        }
        canvas.classList.add('hidden');
      }
      void queryClient.invalidateQueries({
        predicate: (query) => {
          return [
            'user',
            'ranking',
            'ranking-medium',
            'rankingSummary',
            'rankingHistory',
            'clubMemberRankings',
            'clubMediaRankings',
            'notifications',
          ].includes(query.queryKey[0] as string);
        },
      });
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(getApiErrorMessage(error));
      } else {
        toast.error(error.message ? error.message : tCommon('errors.generic'));
      }
    },
  });

  // Mutation for saving just the about section
  const { mutate: saveAbout, isPending: isSavingAbout } = useMutation({
    mutationFn: updateUserFn,
    onSuccess: (data: ILoginResponse) => {
      toast.success(t('toast.aboutUpdated'));
      setUser(data);
      aboutRef.current = data.about || '';
      void queryClient.invalidateQueries({
        predicate: (query) => {
          return [
            'user',
            'ranking',
            'ranking-medium',
            'rankingSummary',
            'rankingHistory',
            'clubMemberRankings',
            'clubMediaRankings',
            'notifications',
          ].includes(query.queryKey[0] as string);
        },
      });
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(getApiErrorMessage(error));
      } else {
        toast.error(error.message ? error.message : tCommon('errors.generic'));
      }
    },
  });

  const handleSaveAbout = useCallback(() => {
    const formData = new FormData();
    formData.append('about', aboutRef.current);
    saveAbout(formData);
  }, [saveAbout]);

  // Separate mutation for auto-saving preferences
  const { mutate: updatePreferences, isPending: isPreferencesPending } =
    useMutation({
      mutationFn: updateUserFn,
      onSuccess: (data: ILoginResponse) => {
        setUser(data);
        void queryClient.invalidateQueries({
          predicate: (query) => {
            return [
              'user',
              'ranking',
              'ranking-medium',
              'rankingSummary',
              'rankingHistory',
              'clubMemberRankings',
              'clubMediaRankings',
              'notifications',
            ].includes(query.queryKey[0] as string);
          },
        });
      },
      onError: (error) => {
        toast.error(
          `${t('toast.preferenceSaveFailed')}: ${getApiErrorMessage(error)}`,
        );
      },
    });

  // Mutation for resending verification email
  const { mutate: resendVerificationEmail, isPending: isResendingEmail } =
    useMutation({
      mutationFn: resendVerificationEmailFn,
      onSuccess: () => {
        toast.success(t('toast.verificationSent'));
        setResendCooldown(60); // Start 60-second cooldown
      },
      onError: (error) => {
        if (error instanceof AxiosError) {
          const errorMessage =
            error.response?.data.message || tCommon('errors.generic');
          toast.error(errorMessage);
          // If error mentions remaining time, extract it and set cooldown
          const match = errorMessage.match(/wait (\d+) seconds/);
          if (match && match[1]) {
            setResendCooldown(parseInt(match[1], 10));
          }
        } else {
          toast.error(t('toast.verificationFailed'));
        }
      },
    });

  // Cooldown timer for resend verification email
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => {
        setResendCooldown(resendCooldown - 1);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [resendCooldown]);

  // Debounced function to update preferences automatically
  const debouncedUpdatePreferences = useCallback(
    (prefType: string, value: string | boolean | number) => {
      const formData = new FormData();

      if (prefType === 'timezone') {
        formData.append('timezone', value as string);
      } else if (prefType === 'weekStartsOn') {
        formData.append('weekStartsOn', value.toString());
      } else if (prefType === 'dayStartHour') {
        formData.append('dayStartHour', value.toString());
      } else if (prefType === 'blurAdultContent') {
        formData.append('blurAdultContent', value.toString());
      } else if (prefType === 'hideAdultFromSearch') {
        formData.append('hideAdultFromSearch', value.toString());
      } else if (prefType === 'hideUnmatchedLogsAlert') {
        formData.append('hideUnmatchedLogsAlert', value.toString());
      } else if (prefType === 'hideRankingFeatures') {
        formData.append('hideRankingFeatures', value.toString());
      }

      updatePreferences(formData);
    },
    [updatePreferences],
  );

  // Use refs to track timeouts for debouncing
  const timezoneTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const weekStartsOnTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dayStartHourTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blurAdultTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const hideAdultFromSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const hideUnmatchedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const hideRankingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // Initialize state from user data once
  useEffect(() => {
    if (user && !isInitialized) {
      setDiscordId(user.discordId || '');
      setUsername(user.username || '');
      setDisplayName(user.displayName || '');
      setBlurAdult(user.settings?.blurAdultContent || false);
      setHideAdultFromSearch(user.settings?.hideAdultFromSearch ?? false);
      setHideUnmatchedAlert(user.settings?.hideUnmatchedLogsAlert || false);
      setHideRankingFeatures(user.settings?.hideRankingFeatures || false);
      setTimezone(user.settings?.timezone || detectedTimezone);
      setWeekStartsOn(user.settings?.weekStartsOn ?? 1);
      setDayStartHour(user.settings?.dayStartHour ?? 0);
      setIsInitialized(true);
    }
  }, [user, isInitialized, detectedTimezone]);

  useEffect(() => {
    if (
      isInitialized &&
      (user?.settings?.weekStartsOn ?? 1) !== weekStartsOn
    ) {
      if (weekStartsOnTimeoutRef.current) {
        clearTimeout(weekStartsOnTimeoutRef.current);
      }
      weekStartsOnTimeoutRef.current = setTimeout(() => {
        debouncedUpdatePreferences('weekStartsOn', weekStartsOn);
      }, 500);
    }

    return () => {
      if (weekStartsOnTimeoutRef.current) {
        clearTimeout(weekStartsOnTimeoutRef.current);
      }
    };
  }, [weekStartsOn, user?.settings?.weekStartsOn, debouncedUpdatePreferences, isInitialized]);

  useEffect(() => {
    if (
      isInitialized &&
      (user?.settings?.dayStartHour ?? 0) !== dayStartHour
    ) {
      if (dayStartHourTimeoutRef.current) {
        clearTimeout(dayStartHourTimeoutRef.current);
      }
      dayStartHourTimeoutRef.current = setTimeout(() => {
        debouncedUpdatePreferences('dayStartHour', dayStartHour);
      }, 500);
    }

    return () => {
      if (dayStartHourTimeoutRef.current) {
        clearTimeout(dayStartHourTimeoutRef.current);
      }
    };
  }, [dayStartHour, user?.settings?.dayStartHour, debouncedUpdatePreferences, isInitialized]);

  useEffect(() => {
    // Avoid wiping editor state when user is temporarily null (e.g. auth state transitions)
    if (user?.about !== undefined) {
      aboutRef.current = user.about;
    }
    // AboutEditor will sync automatically via useEffect watching aboutRef.current
  }, [user?.about]);

  // Auto-save preferences when they change (only after initialization)
  useEffect(() => {
    if (
      isInitialized &&
      user?.settings?.timezone !== timezone &&
      timezone !== (user?.settings?.timezone || detectedTimezone)
    ) {
      if (timezoneTimeoutRef.current) {
        clearTimeout(timezoneTimeoutRef.current);
      }
      timezoneTimeoutRef.current = setTimeout(() => {
        debouncedUpdatePreferences('timezone', timezone);
      }, 500);
    }

    return () => {
      if (timezoneTimeoutRef.current) {
        clearTimeout(timezoneTimeoutRef.current);
      }
    };
  }, [
    timezone,
    user?.settings?.timezone,
    debouncedUpdatePreferences,
    isInitialized,
    detectedTimezone,
  ]);

  useEffect(() => {
    if (isInitialized && user?.settings?.blurAdultContent !== blurAdult) {
      if (blurAdultTimeoutRef.current) {
        clearTimeout(blurAdultTimeoutRef.current);
      }
      blurAdultTimeoutRef.current = setTimeout(() => {
        debouncedUpdatePreferences('blurAdultContent', blurAdult);
      }, 500);
    }

    return () => {
      if (blurAdultTimeoutRef.current) {
        clearTimeout(blurAdultTimeoutRef.current);
      }
    };
  }, [
    blurAdult,
    user?.settings?.blurAdultContent,
    debouncedUpdatePreferences,
    isInitialized,
  ]);

  useEffect(() => {
    if (
      isInitialized &&
      user?.settings?.hideAdultFromSearch !== hideAdultFromSearch
    ) {
      if (hideAdultFromSearchTimeoutRef.current) {
        clearTimeout(hideAdultFromSearchTimeoutRef.current);
      }
      hideAdultFromSearchTimeoutRef.current = setTimeout(() => {
        debouncedUpdatePreferences('hideAdultFromSearch', hideAdultFromSearch);
      }, 500);
    }

    return () => {
      if (hideAdultFromSearchTimeoutRef.current) {
        clearTimeout(hideAdultFromSearchTimeoutRef.current);
      }
    };
  }, [
    hideAdultFromSearch,
    user?.settings?.hideAdultFromSearch,
    debouncedUpdatePreferences,
    isInitialized,
  ]);

  useEffect(() => {
    if (
      isInitialized &&
      user?.settings?.hideUnmatchedLogsAlert !== hideUnmatchedAlert
    ) {
      if (hideUnmatchedTimeoutRef.current) {
        clearTimeout(hideUnmatchedTimeoutRef.current);
      }
      hideUnmatchedTimeoutRef.current = setTimeout(() => {
        debouncedUpdatePreferences(
          'hideUnmatchedLogsAlert',
          hideUnmatchedAlert,
        );
      }, 500);
    }

    return () => {
      if (hideUnmatchedTimeoutRef.current) {
        clearTimeout(hideUnmatchedTimeoutRef.current);
      }
    };
  }, [
    hideUnmatchedAlert,
    user?.settings?.hideUnmatchedLogsAlert,
    debouncedUpdatePreferences,
    isInitialized,
  ]);

  useEffect(() => {
    if (
      isInitialized &&
      user?.settings?.hideRankingFeatures !== hideRankingFeatures
    ) {
      if (hideRankingTimeoutRef.current) {
        clearTimeout(hideRankingTimeoutRef.current);
      }
      hideRankingTimeoutRef.current = setTimeout(() => {
        debouncedUpdatePreferences('hideRankingFeatures', hideRankingFeatures);
      }, 500);
    }

    return () => {
      if (hideRankingTimeoutRef.current) {
        clearTimeout(hideRankingTimeoutRef.current);
      }
    };
  }, [
    hideRankingFeatures,
    user?.settings?.hideRankingFeatures,
    debouncedUpdatePreferences,
    isInitialized,
  ]);

  const { mutate: syncLogs, isPending: isSyncPending } = useMutation({
    mutationFn: importLogsFn,
    onSuccess: (data) => {
      toast.success(data.message);
      void queryClient.invalidateQueries({
        predicate: (query) => {
          return [
            'logs',
            'user',
            'ranking',
            'ImmersionList',
            'userStats',
          ].includes(query.queryKey[0] as string);
        },
      });
      void queryClient.invalidateQueries({ queryKey: ['dailyGoals'] });
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(getApiErrorMessage(error));
      } else {
        toast.error(error.message ? error.message : tCommon('errors.generic'));
      }
    },
  });

  const { mutate: importFileLogs, isPending: isImportPending } = useMutation({
    mutationFn: importLogFileFn,
    onSuccess: (data) => {
      const logImportInput = document.getElementById(
        'logFileImport',
      ) as HTMLInputElement;
      if (logImportInput) {
        logImportInput.value = '';
      }
      toast.success(data.message);
      void queryClient.invalidateQueries({
        predicate: (query) => {
          return [
            'logs',
            'user',
            'ranking',
            'ImmersionList',
            'userStats',
          ].includes(query.queryKey[0] as string);
        },
      });
      void queryClient.invalidateQueries({ queryKey: ['dailyGoals'] });
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(getApiErrorMessage(error));
      } else {
        toast.error(error.message ? error.message : tCommon('errors.generic'));
      }
    },
  });

  const { mutate: exportLogs, isPending: isExportPending } = useMutation({
    mutationFn: exportLogsCSVFn,
    onSuccess: (data) => {
      const blob = new Blob([data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `nihongotracker-export-${user?.username || 'data'}-${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(t('toast.exportSuccess'));
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(error.response?.data.message || t('toast.exportFailed'));
      } else {
        toast.error(t('toast.exportFailed'));
      }
    },
  });

  const { mutate: clearData, isPending: isClearDataPending } = useMutation({
    mutationFn: clearUserDataFn,
    onSuccess: (data) => {
      toast.success(data.message);
      if (data.user) {
        setUser(data.user);
      }
      void queryClient.invalidateQueries();
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(getApiErrorMessage(error));
      } else {
        toast.error(error.message ? error.message : tCommon('errors.generic'));
      }
    },
  });

  const { mutate: fetchApiKeys, isPending: isLoadingApiKeys } = useMutation({
    mutationFn: listApiKeysFn,
    onSuccess: (data) => {
      setApiKeys(data);
    },
  });

  const { mutate: generateApiKey, isPending: isGeneratingKey } = useMutation({
    mutationFn: generateApiKeyFn,
    onSuccess: (data) => {
      setNewlyCreatedKey(data);
      setApiKeyName('');
      fetchApiKeys();
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(
          error.response?.data.message || t('toast.apiKeyCreateFailed'),
        );
      } else {
        toast.error(t('toast.apiKeyCreateFailed'));
      }
    },
  });

  const { mutate: deleteApiKey, isPending: isDeletingKey } = useMutation({
    mutationFn: deleteApiKeyFn,
    onSuccess: () => {
      toast.success(t('toast.apiKeyRevoked'));
      fetchApiKeys();
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(
          error.response?.data.message || t('toast.apiKeyRevokeFailed'),
        );
      } else {
        toast.error(t('toast.apiKeyRevokeFailed'));
      }
    },
  });

  const { mutate: unlinkPatreon, isPending: isUnlinkingPatreon } = useMutation({
    mutationFn: unlinkPatreonAccountFn,
    onSuccess: (data) => {
      toast.success(data.message);
      // Reset Patreon state
      setCustomBadgeText('');
      setBadgeColor('#ff69b4');
      setBadgeTextColor('#ffffff');
      setPatreonStatus({ isActive: false });
      const currentUser = useUserDataStore.getState().user;
      if (currentUser) {
        useUserDataStore.getState().setUser({
          ...currentUser,
          patreon: {
            ...currentUser.patreon,
            patreonId: undefined,
            patreonEmail: undefined,
            tier: null,
            isActive: false,
          },
        });
      }
      // Invalidate user query to update profile display
      void queryClient.invalidateQueries({
        queryKey: ['user'],
      });
      void queryClient.invalidateQueries({ queryKey: ['userCosmetics'] });
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(getApiErrorMessage(error));
      } else {
        toast.error(t('toast.patreonUnlinkFailed'));
      }
    },
  });

  const {
    mutate: recheckPatreonMembership,
    isPending: isRecheckingPatreon,
  } = useMutation({
    mutationFn: recheckPatreonMembershipFn,
    onSuccess: async (result) => {
      await fetchPatreonStatus();
      if (result.isActive) {
        toast.success(t('patreon.membershipRechecked'));
      } else {
        toast.info(t('patreon.errors.noActiveMembership'));
      }
      void queryClient.invalidateQueries({ queryKey: ['user'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  // ── AniList integration ──
  const { data: anilistStatus, refetch: refetchAnilistStatus } = useQuery({
    queryKey: ['anilist', 'status'],
    queryFn: getAnilistStatusFn,
    enabled: Boolean(user),
  });

  // Prefer the server's error `code` translated into the active language, and
  // only fall back to a local string when the failure carries no code.
  function reportAnilistError(
    error: unknown,
    fallbackKey: ParseKeys<'errors'>,
  ) {
    toast.error(getApiErrorMessage(error, fallbackKey));
  }

  /** A sync writes logs, so every view of the user's data is now stale. */
  function invalidateAfterAnilistSync() {
    void refetchAnilistStatus();
    void queryClient.invalidateQueries({ queryKey: ['logs'] });
    void queryClient.invalidateQueries({ queryKey: ['user'] });
  }

  const { mutate: syncAnilist, isPending: isSyncingAnilist } = useMutation({
    mutationFn: () => {
      if (!anilistStatus?.linked) throw new Error('AniList is not linked');
      return syncAnilistNowFn(anilistStatus);
    },
    onSuccess: (result) => {
      if (result.created > 0) {
        toast.success(t('anilist.syncCreated', { count: result.created }));
      } else {
        toast.info(t('anilist.syncNothingNew'));
      }
      invalidateAfterAnilistSync();
    },
    onError: (error) => reportAnilistError(error, 'anilist.syncFailed'),
  });

  const [includeExistingAnilistMedia, setIncludeExistingAnilistMedia] =
    useState(false);

  const { mutate: backfillAnilist, isPending: isBackfillingAnilist } =
    useMutation({
      mutationFn: (includeExistingMedia: boolean) => {
        if (!anilistStatus?.linked) throw new Error('AniList is not linked');
        return backfillAnilistFn(anilistStatus, includeExistingMedia);
      },
      onSuccess: (result) => {
        toast.success(
          t('anilist.backfillDone', {
            count: result.created,
            scanned: result.scanned,
          }),
        );
        invalidateAfterAnilistSync();
      },
      onError: (error) => reportAnilistError(error, 'anilist.syncFailed'),
    });

  const {
    mutate: toggleAnilistAutoSync,
    isPending: isUpdatingAnilistSettings,
  } = useMutation({
    mutationFn: updateAnilistSettingsFn,
    onSuccess: () => {
      void refetchAnilistStatus();
    },
    onError: (error) => reportAnilistError(error, 'common.unexpected'),
  });

  // ── AniList exclusion list ──
  const excludedMedia = useMemo(
    () => anilistStatus?.excludedMedia ?? [],
    [anilistStatus],
  );

  function saveAnilistExclusions(
    next: IAnilistMediaExclusion[],
    successMessage?: string,
  ) {
    const payload: IUpdateAnilistSettings = { excludedMedia: next };
    updateAnilistSettings(payload, {
      onSuccess: (updated) => {
        void queryClient.setQueryData<IAnilistStatus>(
          ['anilist', 'status'],
          updated,
        );
        if (successMessage) toast.success(successMessage);
      },
      onError: (error) => reportAnilistError(error, 'common.unexpected'),
    });
  }

  const { mutate: updateAnilistSettings, isPending: isSavingAnilistSettings } =
    useMutation({
      mutationFn: updateAnilistSettingsFn,
      onSuccess: () => {
        void refetchAnilistStatus();
      },
      onError: () => {
        /* handled by saveAnilistExclusions */
      },
    });

  const [isExclusionPickerOpen, setIsExclusionPickerOpen] = useState(false);

  const { mutate: unlinkAnilist, isPending: isUnlinkingAnilist } = useMutation({
    mutationFn: unlinkAnilistAccountFn,
    onSuccess: () => {
      (
        document.getElementById(
          'anilist_unlink_modal',
        ) as HTMLDialogElement | null
      )?.close();
      toast.success(t('anilist.unlinked'));
      void refetchAnilistStatus();
    },
    onError: (error) => reportAnilistError(error, 'common.unexpected'),
  });

  const [isInitiatingAnilistOAuth, setIsInitiatingAnilistOAuth] =
    useState(false);

  async function handleAnilistOAuth() {
    setIsInitiatingAnilistOAuth(true);
    try {
      const { authUrl } = await initiateAnilistOAuthFn();
      window.location.href = authUrl;
    } catch (error) {
      setIsInitiatingAnilistOAuth(false);
      reportAnilistError(error, 'anilist.notConfigured');
    }
  }

  const { mutate: updateBadgeText, isPending: isUpdatingBadge } = useMutation({
    mutationFn: updateCustomBadgeTextFn,
    onSuccess: (data) => {
      toast.success(t('toast.badgeTextUpdated'));
      setUser(data.user);
      fetchPatreonStatus();
      // Invalidate user query to update profile display
      void queryClient.invalidateQueries({
        queryKey: ['user'],
      });
      void queryClient.invalidateQueries({ queryKey: ['userCosmetics'] });
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(getApiErrorMessage(error));
      } else {
        toast.error(t('toast.badgeTextFailed'));
      }
    },
  });

  const { mutate: updateBadgeColors, isPending: isUpdatingColors } =
    useMutation({
      mutationFn: () => updateBadgeColorsFn(badgeColor, badgeTextColor),
      onSuccess: (data) => {
        toast.success(t('toast.badgeColorsUpdated'));
        setUser(data.user);
        fetchPatreonStatus();
        // Invalidate user queries to update ProfileHeader
        void queryClient.invalidateQueries({
          queryKey: ['user'],
        });
        void queryClient.invalidateQueries({ queryKey: ['userCosmetics'] });
      },
      onError: (error) => {
        if (error instanceof AxiosError) {
          toast.error(getApiErrorMessage(error));
        } else {
          toast.error(t('toast.badgeColorsFailed'));
        }
      },
    });

  const { mutate: updateBadgeVisibility, isPending: isUpdatingVisibility } =
    useMutation({
      mutationFn: updateBadgeVisibilityFn,
      // Optimistic: the switch is the only control, so it has to move on click.
      onMutate: (nextHidden: boolean) => {
        const previous = hideBadge;
        setHideBadge(nextHidden);
        return previous;
      },
      onSuccess: (data) => {
        toast.success(t('toast.badgeVisibilityUpdated'));
        setHideBadge(data.hideBadge);
        if (user?.patreon) {
          setUser({
            ...user,
            patreon: { ...user.patreon, hideBadge: data.hideBadge },
          });
        }
        void queryClient.invalidateQueries({ queryKey: ['user'] });
        void queryClient.invalidateQueries({ queryKey: ['userCosmetics'] });
      },
      onError: (error, _next, previous) => {
        setHideBadge(previous ?? false);
        if (error instanceof AxiosError) {
          toast.error(getApiErrorMessage(error));
        } else {
          toast.error(t('toast.badgeVisibilityFailed'));
        }
      },
    });

  // Fetch Patreon status and API keys on mount
  useEffect(() => {
    fetchPatreonStatus();
    fetchApiKeys();

    // Handle OAuth callback from Patreon
    const params = new URLSearchParams(window.location.search);
    const patreonStatus = params.get('patreon');
    const message = params.get('message');

    if (patreonStatus === 'success') {
      if (message === 'no_active_membership') {
        toast.info(t('patreon.errors.noActiveMembership'));
      } else {
        toast.success(t('toast.patreonLinked'));
      }
      // Limpiar URL sin recargar la página
      window.history.replaceState({}, '', '/settings');
      // Recargar el estado de Patreon
      fetchPatreonStatus();
    } else if (patreonStatus === 'error') {
      const errorKeys = {
        missing_params: 'patreon.errors.missingParams',
        invalid_state: 'patreon.errors.invalidState',
        oauth_not_configured: 'patreon.errors.oauthNotConfigured',
        account_already_linked: 'patreon.errors.accountAlreadyLinked',
        user_not_found: 'patreon.errors.userNotFound',
        oauth_failed: 'patreon.errors.oauthFailed',
      } as const;
      const errorMessage = t(
        (message && errorKeys[message as keyof typeof errorKeys]) ||
          'patreon.errors.linkFailed',
      );
      toast.error(`❌ ${errorMessage}`);
      // Limpiar URL
      window.history.replaceState({}, '', '/settings');
    }

    // AniList uses the same ?<provider>=success|error contract as Patreon.
    const anilistResult = params.get('anilist');
    if (anilistResult === 'success') {
      // No refetch needed: the OAuth redirect is a full page load, so the
      // status query is already fetching fresh data.
      toast.success(`${t('anilist.linked')}`);
      setActiveTab('advanced');
      window.history.replaceState({}, '', '/settings');
    } else if (anilistResult === 'error') {
      const anilistErrorKeys = {
        missing_params: 'anilist.errors.missingParams',
        invalid_state: 'anilist.errors.invalidState',
        oauth_not_configured: 'anilist.errors.notConfigured',
        account_already_linked: 'anilist.errors.accountAlreadyLinked',
        user_not_found: 'anilist.errors.userNotFound',
        oauth_failed: 'anilist.errors.oauthFailed',
      } as const;
      toast.error(
        `❌ ${t(
          (message &&
            anilistErrorKeys[message as keyof typeof anilistErrorKeys]) ||
            'anilist.errors.oauthFailed',
        )}`,
      );
      setActiveTab('advanced');
      window.history.replaceState({}, '', '/settings');
    }
  }, [fetchApiKeys, t]);

  async function fetchPatreonStatus() {
    try {
      const status = await getPatreonStatusFn();
      setPatreonStatus(status);
      const currentUser = useUserDataStore.getState().user;
      if (currentUser) {
        useUserDataStore.getState().setUser({
          ...currentUser,
          patreon: {
            ...currentUser.patreon,
            ...status,
            tier:
              status.tier !== undefined
                ? status.tier
                : (currentUser.patreon?.tier ?? null),
          },
        });
      }

      if (status.customBadgeText) {
        setCustomBadgeText(status.customBadgeText);
      }
      if (status.badgeColor) {
        setBadgeColor(status.badgeColor);
      }
      if (status.badgeTextColor) {
        setBadgeTextColor(status.badgeTextColor);
      }
      setHideBadge(status.hideBadge ?? false);
    } catch (error) {
      console.error('Failed to fetch Patreon status:', error);
    }
  }

  async function handleSyncLogs(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    syncLogs();
  }

  async function handleFileImport(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const logImportInput = document.getElementById(
      'logFileImport',
    ) as HTMLInputElement;
    if (!logImportInput.files || logImportInput.files.length === 0) {
      toast.error(t('toast.selectFile'));
      return;
    }
    const file = logImportInput.files[0];
    const formData = new FormData();
    formData.append('logFileImport', file);
    formData.append('logImportType', importType ?? '');
    importFileLogs(formData);
  }

  const handleAdvancedOptionsToggle = useCallback(
    (event: React.SyntheticEvent<HTMLDetailsElement>) => {
      const advancedOptions = event.currentTarget;
      if (!advancedOptions.open) {
        return;
      }
      (
        document.getElementById(
          'advanced_options_info_modal',
        ) as HTMLDialogElement | null
      )?.showModal();
    },
    [],
  );

  const closeAdvancedOptions = useCallback(() => {
    if (advancedOptionsRef.current) {
      advancedOptionsRef.current.open = false;
    }
  }, []);

  async function handleClearData() {
    if (!user) return;
    const inputValue = confirmUsernameRef.current?.value || '';
    if (inputValue !== user.username) {
      toast.error(t('toast.usernameMismatch'));
      return;
    }
    (document.getElementById('clear_data_modal') as HTMLDialogElement).close();
    if (confirmUsernameRef.current) {
      confirmUsernameRef.current.value = '';
    }
    setIsUsernameMatch(false);
    clearData(inputValue);
  }

  async function handleUnlinkPatreon() {
    unlinkPatreon();
  }

  async function handlePatreonOAuth() {
    setIsInitiatingOAuth(true);
    try {
      const { authUrl } = await initiatePatreonOAuthFn();
      // Redirigir al usuario a Patreon para autorizar
      window.location.href = authUrl;
    } catch (error) {
      setIsInitiatingOAuth(false);
      toast.error(t('toast.patreonOauthFailed'));
      console.error('OAuth initiation error:', error);
    }
  }

  const openBadgeColorModal = useCallback(() => {
    setPendingBadgeColor(badgeColor);
    const modal = document.getElementById(
      'bg_color_modal',
    ) as HTMLDialogElement | null;
    modal?.showModal();
  }, [badgeColor]);

  const openBadgeTextColorModal = useCallback(() => {
    setPendingBadgeTextColor(badgeTextColor);
    const modal = document.getElementById(
      'text_color_modal',
    ) as HTMLDialogElement | null;
    modal?.showModal();
  }, [badgeTextColor]);

  const handleBadgeColorModalClose = useCallback(() => {
    setPendingBadgeColor(null);
  }, []);

  const handleBadgeTextModalClose = useCallback(() => {
    setPendingBadgeTextColor(null);
  }, []);

  const handleBadgeColorDone = useCallback(() => {
    const modal = document.getElementById(
      'bg_color_modal',
    ) as HTMLDialogElement | null;
    const rawValue =
      pendingBadgeColor === null || pendingBadgeColor === ''
        ? badgeColor
        : pendingBadgeColor;
    const finalColor = isPresetBackground(rawValue)
      ? rawValue
      : (sanitizeHex(rawValue) ?? badgeColor);
    if (finalColor && finalColor !== badgeColor) {
      setBadgeColor(finalColor);
    }
    modal?.close();
    setPendingBadgeColor(null);
  }, [pendingBadgeColor, badgeColor]);

  const handleBadgeTextDone = useCallback(() => {
    const modal = document.getElementById(
      'text_color_modal',
    ) as HTMLDialogElement | null;
    const rawValue =
      pendingBadgeTextColor === null || pendingBadgeTextColor === ''
        ? badgeTextColor
        : pendingBadgeTextColor;
    const finalColor = isPresetTextColor(rawValue)
      ? rawValue
      : (sanitizeHex(rawValue) ?? badgeTextColor);
    if (finalColor && finalColor !== badgeTextColor) {
      setBadgeTextColor(finalColor);
    }
    modal?.close();
    setPendingBadgeTextColor(null);
  }, [pendingBadgeTextColor, badgeTextColor]);

  const insertHeading = useCallback(
    (level: 1 | 2 | 3) => {
      const editor = aboutEditorRef.current;
      if (!editor) return;
      const hashes = '#'.repeat(level);
      const prefix = `${editor.needsLineBreak() ? '\n' : ''}${hashes} `;
      editor.insertSnippet(
        prefix,
        '',
        t('markdown.snippets.heading', { level }),
      );
    },
    [t],
  );

  const insertListItem = useCallback(
    (ordered: boolean) => {
      const editor = aboutEditorRef.current;
      if (!editor) return;
      const bullet = ordered ? '1. ' : '- ';
      const prefix = `${editor.needsLineBreak() ? '\n' : ''}${bullet}`;
      editor.insertSnippet(prefix, '', t('markdown.snippets.listItem'));
    },
    [t],
  );

  const insertQuote = useCallback(() => {
    const editor = aboutEditorRef.current;
    if (!editor) return;
    const prefix = `${editor.needsLineBreak() ? '\n' : ''}> `;
    editor.insertSnippet(prefix, '', t('markdown.snippets.quote'));
  }, [t]);

  const insertCodeBlock = useCallback(() => {
    const editor = aboutEditorRef.current;
    if (!editor) return;
    const lineBreak = editor.needsLineBreak() ? '\n' : '';
    const prefix = `${lineBreak}\`\`\`\n`;
    editor.insertSnippet(prefix, '\n```\n', t('markdown.snippets.code'));
  }, [t]);

  const insertBold = useCallback(() => {
    aboutEditorRef.current?.insertSnippet(
      '**',
      '**',
      t('markdown.snippets.bold'),
    );
  }, [t]);

  const insertItalic = useCallback(() => {
    aboutEditorRef.current?.insertSnippet(
      '*',
      '*',
      t('markdown.snippets.italic'),
    );
  }, [t]);

  const insertInlineCode = useCallback(() => {
    aboutEditorRef.current?.insertSnippet(
      '`',
      '`',
      t('markdown.snippets.inlineCode'),
    );
  }, [t]);

  const insertLink = useCallback(() => {
    aboutEditorRef.current?.insertSnippet(
      '[',
      '](https://example.com)',
      t('markdown.snippets.link'),
    );
  }, [t]);

  const insertSpoiler = useCallback(() => {
    aboutEditorRef.current?.insertSnippet(
      '||',
      '||',
      t('markdown.snippets.spoiler'),
    );
  }, [t]);

  async function handleUpdateUser(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData();
    const currentEmail = emailRef.current?.value || '';
    const currentPassword = passwordRef.current?.value || '';
    const currentNewPassword = newPasswordRef.current?.value || '';
    const currentNewPasswordConfirm =
      newPasswordConfirmRef.current?.value || '';

    const trimmedUsername = username.trim();
    if (trimmedUsername && trimmedUsername !== (user?.username || '')) {
      formData.append('username', trimmedUsername);
    }
    if (currentEmail !== (user?.email || ''))
      formData.append('email', currentEmail);
    if (currentPassword.trim()) formData.append('password', currentPassword);
    if (currentNewPassword.trim())
      formData.append('newPassword', currentNewPassword);
    if (currentNewPasswordConfirm.trim())
      formData.append('newPasswordConfirm', currentNewPasswordConfirm);

    updateUser(formData);
  }

  async function handleUpdateDiscord(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData();
    const pwd = discordPasswordRef.current?.value || '';
    if (pwd.trim()) formData.append('password', pwd);
    formData.append('discordId', discordId);
    updateUser(formData);
  }

  async function handleUpdateProfile(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData();

    if (displayName.trim() !== (user?.displayName ?? '')) {
      if (displayNameLength(displayName) > DISPLAY_NAME_MAX_LENGTH) {
        toast.error(t('profile.displayNameTooLong', { max: DISPLAY_NAME_MAX_LENGTH }));
        return;
      }
      formData.append('displayName', displayName.trim());
    }

    const storedAbout = user?.about ?? '';
    if (aboutRef.current !== storedAbout) {
      formData.append('about', aboutRef.current);
    }

    const selectedAvatarFile = avatarInputRef.current?.files?.[0];
    const selectedBannerFile = bannerInputRef.current?.files?.[0];

    const removingAvatar =
      avatarMarkedForRemoval && !croppedAvatarFile && !selectedAvatarFile;
    const removingBanner =
      bannerMarkedForRemoval && !croppedBannerFile && !selectedBannerFile;

    if (removingAvatar) {
      formData.append('removeAvatar', 'true');
    }

    if (removingBanner) {
      formData.append('removeBanner', 'true');
    }

    if (croppedAvatarFile) {
      formData.append('avatar', croppedAvatarFile);
    } else if (selectedAvatarFile) {
      formData.append('avatar', selectedAvatarFile);
    }

    if (
      selectedAvatarFile &&
      isGifMimeType(avatarMimeType) &&
      avatarCropMetadata
    ) {
      formData.append('avatarCrop', JSON.stringify(avatarCropMetadata));
    }

    if (croppedBannerFile) {
      formData.append('banner', croppedBannerFile);
    } else if (selectedBannerFile) {
      formData.append('banner', selectedBannerFile);
    }

    if (
      selectedBannerFile &&
      isGifMimeType(bannerMimeType) &&
      bannerCropMetadata
    ) {
      formData.append('bannerCrop', JSON.stringify(bannerCropMetadata));
    }

    updateUser(formData);
  }

  const getDefaultAvatarCrop = useCallback(
    (image: HTMLImageElement): PercentCrop => {
      const sizePx = Math.min(image.naturalWidth, image.naturalHeight) * 0.9;
      const widthPercent = (sizePx / image.naturalWidth) * 100;
      const heightPercent = (sizePx / image.naturalHeight) * 100;

      return {
        unit: '%',
        width: widthPercent,
        height: heightPercent,
        x: (100 - widthPercent) / 2,
        y: (100 - heightPercent) / 2,
      };
    },
    [],
  );

  const getInitialBannerCrop = useCallback(
    (image: HTMLImageElement): PercentCrop => {
      const { naturalWidth, naturalHeight } = image;
      const targetAspectRatio = BANNER_ASPECT_RATIO;
      const imageAspectRatio = naturalWidth / naturalHeight;

      let cropWidthPercent: number;
      let cropHeightPercent: number;

      if (imageAspectRatio > targetAspectRatio) {
        cropHeightPercent = 80;
        cropWidthPercent =
          (cropHeightPercent * targetAspectRatio * naturalHeight) /
          naturalWidth;

        if (cropWidthPercent > 95) {
          cropWidthPercent = 80;
          cropHeightPercent =
            (cropWidthPercent * naturalWidth) /
            (targetAspectRatio * naturalHeight);
        }
      } else {
        cropWidthPercent = 80;
        cropHeightPercent =
          (cropWidthPercent * naturalWidth) /
          (targetAspectRatio * naturalHeight);

        if (cropHeightPercent > 95) {
          cropHeightPercent = 80;
          cropWidthPercent =
            (cropHeightPercent * targetAspectRatio * naturalHeight) /
            naturalWidth;
        }
      }

      const cropX = (100 - cropWidthPercent) / 2;
      const cropY = (100 - cropHeightPercent) / 2;

      return {
        unit: '%',
        width: cropWidthPercent,
        height: cropHeightPercent,
        x: cropX,
        y: cropY,
      };
    },
    [],
  );

  const handleAvatarCropApply = useCallback(
    async ({ crop, image }: ImageCropResult) => {
      const selectedFile = avatarInputRef.current?.files?.[0];
      const isGifSelection =
        (selectedFile ? isGifUploadFile(selectedFile) : false) ||
        isGifMimeType(avatarMimeType);

      if (isGifSelection) {
        setAvatarCropMetadata({
          x: Math.round(crop.x),
          y: Math.round(crop.y),
          width: Math.round(crop.width),
          height: Math.round(crop.height),
          sourceWidth: image.naturalWidth,
          sourceHeight: image.naturalHeight,
        });
        setCroppedAvatarFile(null);
        if (avatarPreviewCanvasRef.current) {
          const canvas = avatarPreviewCanvasRef.current;
          const context = canvas.getContext('2d');
          if (context) {
            context.clearRect(0, 0, canvas.width, canvas.height);
          }
          canvas.classList.add('hidden');
        }
        return;
      }

      if (!avatarPreviewCanvasRef.current) {
        return;
      }

      setAvatarCropMetadata(null);
      await canvasPreview(image, avatarPreviewCanvasRef.current, crop);
      avatarPreviewCanvasRef.current.classList.remove('hidden');

      avatarPreviewCanvasRef.current.toBlob(
        (blob) => {
          if (blob) {
            const sourceName = avatarOriginalFileName || avatarFileName;
            const baseName = sourceName
              ? sourceName.replace(/\.[^/.]+$/, '')
              : 'avatar';
            const croppedFile = new File([blob], `${baseName}-cropped.jpg`, {
              type: 'image/jpeg',
            });
            setCroppedAvatarFile(croppedFile);
            setAvatarMimeType(croppedFile.type);
            setAvatarFileName(croppedFile.name);
            if (avatarInputRef.current) {
              const dataTransfer = new DataTransfer();
              dataTransfer.items.add(croppedFile);
              avatarInputRef.current.files = dataTransfer.files;
            }
          }
        },
        'image/jpeg',
        0.9,
      );
    },
    [avatarFileName, avatarMimeType, avatarOriginalFileName],
  );

  const handleBannerCropApply = useCallback(
    async ({ crop, image }: ImageCropResult) => {
      const selectedFile = bannerInputRef.current?.files?.[0];
      const isGifSelection =
        (selectedFile ? isGifUploadFile(selectedFile) : false) ||
        isGifMimeType(bannerMimeType);

      if (isGifSelection) {
        setBannerCropMetadata({
          x: Math.round(crop.x),
          y: Math.round(crop.y),
          width: Math.round(crop.width),
          height: Math.round(crop.height),
          sourceWidth: image.naturalWidth,
          sourceHeight: image.naturalHeight,
        });
        setCroppedBannerFile(null);
        if (bannerPreviewCanvasRef.current) {
          const canvas = bannerPreviewCanvasRef.current;
          const context = canvas.getContext('2d');
          if (context) {
            context.clearRect(0, 0, canvas.width, canvas.height);
          }
          canvas.classList.add('hidden');
        }
        return;
      }

      if (!bannerPreviewCanvasRef.current) {
        return;
      }

      setBannerCropMetadata(null);
      await canvasPreview(image, bannerPreviewCanvasRef.current, crop);
      bannerPreviewCanvasRef.current.classList.remove('hidden');

      bannerPreviewCanvasRef.current.toBlob(
        (blob) => {
          if (blob) {
            const sourceName = bannerOriginalFileName || bannerFileName;
            const baseName = sourceName
              ? sourceName.replace(/\.[^/.]+$/, '')
              : 'banner';
            const croppedFile = new File([blob], `${baseName}-cropped.jpg`, {
              type: 'image/jpeg',
            });
            setCroppedBannerFile(croppedFile);
            setBannerMimeType(croppedFile.type);
            setBannerFileName(croppedFile.name);
            if (bannerInputRef.current) {
              const dataTransfer = new DataTransfer();
              dataTransfer.items.add(croppedFile);
              bannerInputRef.current.files = dataTransfer.files;
            }
          }
        },
        'image/jpeg',
        0.9,
      );
    },
    [bannerFileName, bannerMimeType, bannerOriginalFileName],
  );

  const handleAvatarCropClose = useCallback(() => {
    setShowAvatarCrop(false);
    setAvatarSrc('');
  }, []);

  const handleAvatarCropCancel = useCallback(() => {
    setShowAvatarCrop(false);
    setAvatarSrc('');
    setAvatarFileName(null);
    setAvatarOriginalFileName(null);
    setCroppedAvatarFile(null);
    setAvatarCropMetadata(null);
    setAvatarMimeType(null);
    if (avatarInputRef.current) {
      avatarInputRef.current.value = '';
    }
  }, []);

  const handleBannerCropClose = useCallback(() => {
    setShowBannerCrop(false);
    setBannerSrc('');
  }, []);

  const handleBannerCropCancel = useCallback(() => {
    setShowBannerCrop(false);
    setBannerSrc('');
    setBannerFileName(null);
    setBannerOriginalFileName(null);
    setCroppedBannerFile(null);
    setBannerCropMetadata(null);
    setBannerMimeType(null);
    if (bannerInputRef.current) {
      bannerInputRef.current.value = '';
    }
  }, []);

  const handleRemoveAvatarClick = useCallback(() => {
    setAvatarMarkedForRemoval(true);
    setShowAvatarCrop(false);
    setAvatarSrc('');
    setAvatarFileName(null);
    setAvatarOriginalFileName(null);
    setCroppedAvatarFile(null);
    setAvatarCropMetadata(null);
    setAvatarMimeType(null);
    if (avatarInputRef.current) {
      avatarInputRef.current.value = '';
    }
    if (avatarPreviewCanvasRef.current) {
      const canvas = avatarPreviewCanvasRef.current;
      const context = canvas.getContext('2d');
      if (context) {
        context.clearRect(0, 0, canvas.width, canvas.height);
      }
      canvas.classList.add('hidden');
    }
  }, []);

  const handleRemoveBannerClick = useCallback(() => {
    setBannerMarkedForRemoval(true);
    setShowBannerCrop(false);
    setBannerSrc('');
    setBannerFileName(null);
    setBannerOriginalFileName(null);
    setCroppedBannerFile(null);
    setBannerCropMetadata(null);
    setBannerMimeType(null);
    if (bannerInputRef.current) {
      bannerInputRef.current.value = '';
    }
    if (bannerPreviewCanvasRef.current) {
      const canvas = bannerPreviewCanvasRef.current;
      const context = canvas.getContext('2d');
      if (context) {
        context.clearRect(0, 0, canvas.width, canvas.height);
      }
      canvas.classList.add('hidden');
    }
  }, []);

  function onSelectAvatarFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > avatarMaxSizeBytes) {
      toast.error(t('profile.avatarTooLarge', { size: avatarMaxSizeMb }));
      e.target.value = '';
      return;
    }

    setAvatarMarkedForRemoval(false);
    setAvatarFileName(file.name);
    setAvatarOriginalFileName(file.name);
    setAvatarMimeType(file.type);
    const reader = new FileReader();
    reader.onload = () => {
      setAvatarSrc(reader.result as string);
      setShowAvatarCrop(true);
    };
    reader.readAsDataURL(file);
  }

  function onSelectBannerFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > bannerMaxSizeBytes) {
      toast.error(t('profile.bannerTooLarge', { size: bannerMaxSizeMb }));
      e.target.value = '';
      return;
    }

    setBannerMarkedForRemoval(false);
    setBannerFileName(file.name);
    setBannerOriginalFileName(file.name);
    setBannerMimeType(file.type);
    const reader = new FileReader();
    reader.onload = () => {
      setBannerSrc(reader.result as string);
      setShowBannerCrop(true);
    };
    reader.readAsDataURL(file);
  }

  const badgeHexInputValue = (() => {
    if (isPresetBackground(pendingBadgeColor ?? badgeColor)) return '';
    return pendingBadgeColor ?? badgeColor;
  })();

  const badgeInputBackgroundColor = (() => {
    const value = pendingBadgeColor ?? badgeColor;
    if (isPresetBackground(value)) return undefined;
    return sanitizeHex(value) ?? undefined;
  })();

  const badgeInputTextColor = (() => {
    return getContrastColor(badgeInputBackgroundColor ?? null);
  })();

  const badgeWheelColor = (() => {
    const value = pendingBadgeColor ?? badgeColor;
    if (isPresetBackground(value)) return DEFAULT_BADGE_COLOR;
    return sanitizeHex(value) ?? DEFAULT_BADGE_COLOR;
  })();

  const badgeTextHexInputValue = (() => {
    if (isPresetTextColor(pendingBadgeTextColor ?? badgeTextColor)) return '';
    return pendingBadgeTextColor ?? badgeTextColor;
  })();

  const badgeTextInputBackgroundColor = (() => {
    const value = pendingBadgeTextColor ?? badgeTextColor;
    if (isPresetTextColor(value)) return undefined;
    return sanitizeHex(value) ?? undefined;
  })();

  const badgeTextInputTextColor = (() => {
    return getContrastColor(badgeTextInputBackgroundColor ?? null);
  })();

  const badgeTextWheelColor = (() => {
    const value = pendingBadgeTextColor ?? badgeTextColor;
    if (isPresetTextColor(value)) return DEFAULT_BADGE_TEXT_COLOR;
    return sanitizeHex(value) ?? DEFAULT_BADGE_TEXT_COLOR;
  })();

  const renderedAboutPreview = useMemo(() => {
    if (!aboutPreviewText.trim()) return '';
    return renderMarkdownWithSpoilers(aboutPreviewText);
  }, [aboutPreviewText]);

  // ::: Markdown toolbar :::
  const MarkdownToolbar = (
    <div className="flex flex-wrap gap-1 mb-2 p-2 bg-base-200 rounded-t-lg border border-base-300 border-b-0">
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={() => insertHeading(1)}
        title={t('markdown.heading1')}
        aria-label={t('markdown.a11y.heading1')}
      >
        <Heading1 className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={() => insertHeading(2)}
        title={t('markdown.heading2')}
        aria-label={t('markdown.a11y.heading2')}
      >
        <Heading2 className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={() => insertHeading(3)}
        title={t('markdown.heading3')}
        aria-label={t('markdown.a11y.heading3')}
      >
        <Heading3 className="w-4 h-4" />
      </button>
      <div
        className="w-px bg-base-300/60 self-stretch"
        aria-hidden="true"
      ></div>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={insertBold}
        title={t('markdown.bold')}
        aria-label={t('markdown.a11y.bold')}
      >
        <Bold className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={insertItalic}
        title={t('markdown.italic')}
        aria-label={t('markdown.a11y.italic')}
      >
        <Italic className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={insertInlineCode}
        title={t('markdown.inlineCode')}
        aria-label={t('markdown.a11y.inlineCode')}
      >
        <Type className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={insertCodeBlock}
        title={t('markdown.codeBlock')}
        aria-label={t('markdown.a11y.codeBlock')}
      >
        <Code className="w-4 h-4" />
      </button>
      <div
        className="w-px bg-base-300/60 self-stretch"
        aria-hidden="true"
      ></div>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={() => insertListItem(false)}
        title={t('markdown.bulletedList')}
        aria-label={t('markdown.a11y.bulletedList')}
      >
        <List className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={() => insertListItem(true)}
        title={t('markdown.numberedList')}
        aria-label={t('markdown.a11y.numberedList')}
      >
        <ListOrdered className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={insertQuote}
        title={t('markdown.quote')}
        aria-label={t('markdown.a11y.quote')}
      >
        <Quote className="w-4 h-4" />
      </button>
      <div
        className="w-px bg-base-300/60 self-stretch"
        aria-hidden="true"
      ></div>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={insertLink}
        title={t('markdown.link')}
        aria-label={t('markdown.a11y.link')}
      >
        <LinkIcon className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={insertSpoiler}
        title={t('markdown.spoiler')}
        aria-label={t('markdown.a11y.spoiler')}
      >
        <EyeOff className="w-4 h-4" />
      </button>
      <MentionButton
        className="btn btn-ghost btn-xs"
        onInsert={(token) =>
          aboutEditorRef.current?.insertSnippet(token, '', '')
        }
      />
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={() => {
          setImageUrl('');
          setImageAlt('');
          setIsImageModalOpen(true);
        }}
        title={t('markdown.image')}
        aria-label={t('markdown.a11y.image')}
      >
        <ImageIcon className="w-4 h-4" />
      </button>

      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          className={`btn btn-xs ${aboutViewMode === 'edit' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setAboutViewMode('edit')}
          title={t('markdown.editOnly')}
        >
          <Code className="w-3 h-3" />
        </button>
        <button
          type="button"
          className={`btn btn-xs ${aboutViewMode === 'split' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setAboutViewMode('split')}
          title={t('markdown.splitView')}
        >
          <SplitSquareHorizontal className="w-3 h-3" />
        </button>
        <button
          type="button"
          className={`btn btn-xs ${aboutViewMode === 'preview' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => setAboutViewMode('preview')}
          title={t('markdown.previewOnly')}
        >
          <Eye className="w-3 h-3" />
        </button>
      </div>
    </div>
  );

  /* A pending crop replaces the stored image, so neither a remove button nor
     the "current image" thumbnail applies while one is staged. */
  const avatarHasPendingCrop = Boolean(croppedAvatarFile || avatarCropMetadata);
  const bannerHasPendingCrop = Boolean(croppedBannerFile || bannerCropMetadata);
  /* Whether the join shows a remove/undo pair at all. Which of the two it is
     comes from `*MarkedForRemoval`. */
  const canToggleAvatarRemoval = Boolean(user?.avatar && !avatarHasPendingCrop);
  const canToggleBannerRemoval = Boolean(user?.banner && !bannerHasPendingCrop);
  /* The preview column stays mounted (the crop handler draws into its canvas
     before any state updates) but must leave the flex row when it has nothing
     to show — otherwise its `gap` shortens the avatar input next to it, which
     is why it did not line up with the full-width banner input. The banner
     preview needs no such wrapper — it is a block in a column, so its hidden
     canvas already takes no space. */
  const showAvatarPreview =
    avatarHasPendingCrop || (Boolean(user?.avatar) && !avatarMarkedForRemoval);
  const clearNativeDirty = useNativeUnsavedChanges(nativeDirty || avatarHasPendingCrop || bannerHasPendingCrop || avatarMarkedForRemoval || bannerMarkedForRemoval, activeTab !== 'customization');

  if (isMobileApp() && !TAB_CONFIG.some(({ id }) => id === searchParams.get('tab'))) return <NativeSettingsIndex />;
  return (
    <div className="min-h-screen bg-base-200 pt-20">
      <UnsavedChangesGuard
        dirty={
          activeTab !== 'customization' &&
          (nativeDirty ||
            avatarHasPendingCrop ||
            bannerHasPendingCrop ||
            avatarMarkedForRemoval ||
            bannerMarkedForRemoval)
        }
      />
      <dialog
        id="clear_data_modal"
        className="modal modal-bottom sm:modal-middle"
      >
        <div className="modal-box">
          <h3 className="font-bold text-lg text-error mb-2">
            {t('danger.clearAll')}
          </h3>
          <p className="text-base-content/70 mb-4">
            {t('danger.deleteWarning')}{' '}
            <span className="font-bold text-error">
              {t('danger.cannotBeUndone')}
            </span>
            .
          </p>
          <p className="text-base-content/70 mb-4">
            {t('danger.confirmUsername')}{' '}
            <span className="font-bold">{user?.username}</span>
          </p>
          <input
            type="text"
            className="input w-full mb-4"
            placeholder={t('account.usernamePlaceholder')}
            ref={confirmUsernameRef}
            onChange={(e) => {
              setIsUsernameMatch(e.target.value === user?.username);
            }}
          />
          <div className="modal-action">
            <form method="dialog">
              <button
                className="btn btn-ghost"
                onClick={() => {
                  if (confirmUsernameRef.current) {
                    confirmUsernameRef.current.value = '';
                  }
                  setIsUsernameMatch(false);
                }}
              >
                {t('common.cancel')}
              </button>
            </form>
            <button
              className="btn btn-error"
              onClick={handleClearData}
              disabled={!isUsernameMatch || isClearDataPending}
            >
              {isClearDataPending ? (
                <Spinner size="sm" />
              ) : (
                <>
                  <Trash2 className="h-4 w-4" />
                  {t('danger.clearAll')}
                </>
              )}
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button
            onClick={() => {
              if (confirmUsernameRef.current) {
                confirmUsernameRef.current.value = '';
              }
              setIsUsernameMatch(false);
            }}
          >
            close
          </button>
        </form>
      </dialog>

      <ImageCropDialog
        title={t('crop.avatarTitle')}
        imageSrc={avatarSrc}
        isOpen={showAvatarCrop}
        aspect={1}
        modalBoxClassName="max-w-2xl"
        circular
        onClose={handleAvatarCropClose}
        onCancel={handleAvatarCropCancel}
        onApply={handleAvatarCropApply}
        getInitialCrop={getDefaultAvatarCrop}
      />

      <ImageCropDialog
        title={t('crop.bannerTitle')}
        imageSrc={bannerSrc}
        isOpen={showBannerCrop}
        aspect={BANNER_ASPECT_RATIO}
        minWidth={170}
        minHeight={33}
        keepSelection
        ruleOfThirds
        onClose={handleBannerCropClose}
        onCancel={handleBannerCropCancel}
        onApply={handleBannerCropApply}
        getInitialCrop={getInitialBannerCrop}
      />

      <div className="container mx-auto px-4 py-8 max-w-7xl">
        {/* Page Header: same block every other screen uses. A full-bleed
            bg-base-100 band here was the only one in the app. */}
        <div className="native-web-only mb-8">
          <h1 className="text-3xl font-bold text-base-content mb-2">
            {t('header.title')}
          </h1>
        </div>

        <div className="flex flex-col lg:flex-row gap-6">
          <aside className="native-web-only lg:w-64 flex-shrink-0">
            <div className="card surface sticky top-[calc(var(--site-header-offset)+1.5rem)] follow-site-header">
              <div className="card-body p-2">
                <nav className="flex flex-row lg:flex-col gap-1">
                  {TAB_CONFIG.map(({ id, labelKey, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      id={`settings-tab-${id}`}
                      className={`flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-all duration-150 text-left w-full cursor-pointer
 ${
   activeTab === id
     ? 'bg-primary text-primary-content shadow-sm'
     : 'text-base-content/70 hover:bg-base-200 hover:text-base-content'
 }`}
                      aria-label={t(labelKey)}
                      aria-current={activeTab === id ? 'page' : undefined}
                      onClick={() => {
                        setActiveTab(id);
                        // Keep the tab in the URL so a reload or a shared link opens it.
                        setSearchParams(
                          (previous) => {
                            const next = new URLSearchParams(previous);
                            next.set('tab', id);
                            return next;
                          },
                          { replace: true },
                        );
                      }}
                    >
                      <Icon className="h-4 w-4 flex-shrink-0" />
                      <span className="hidden sm:block">{t(labelKey)}</span>
                    </button>
                  ))}
                </nav>
              </div>
            </div>
          </aside>

          <main className="flex-1 min-w-0 space-y-6" onInputCapture={() => { if (activeTab === 'profile' || activeTab === 'account') setNativeDirty(true); }} onChangeCapture={() => { if (activeTab === 'profile' || activeTab === 'account') setNativeDirty(true); }}>
            {activeTab === 'profile' && (
              <div className="space-y-6">
                <div className="card surface">
                  <div className="card-body">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="p-3 bg-primary/10 rounded-lg">
                        <UserRound className="h-6 w-6 text-primary" />
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold">
                          {t('profile.tab')}
                        </h2>
                      </div>
                    </div>

                    <form onSubmit={handleUpdateProfile} className="space-y-8">
                      <Field
                        label={t('profile.displayName')}
                        aside={`${displayNameLength(displayName)}/${DISPLAY_NAME_MAX_LENGTH}`}
                      >
                        <input
                          type="text"
                          className="input w-full focus:input-primary"
                          placeholder={user?.username}
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                        />
                      </Field>

                      <Field
                        label={t('profile.about')}
                        aside={t('profile.markdownSupported')}
                      >
                        {MarkdownToolbar}

                        <div
                          className={`border border-base-300 rounded-b-lg overflow-hidden ${aboutViewMode === 'split' ? 'grid grid-cols-2 divide-x divide-base-300' : ''}`}
                        >
                          {(aboutViewMode === 'edit' ||
                            aboutViewMode === 'split') && (
                            <div
                              className={aboutViewMode === 'split' ? '' : ''}
                            >
                              <AboutEditor
                                ref={aboutEditorRef}
                                aboutRef={aboutRef}
                                maxLength={ABOUT_MAX_LENGTH}
                                initialValue={user?.about}
                                onSave={handleSaveAbout}
                                isSaving={isSavingAbout}
                                onPreviewChange={setAboutPreviewText}
                              />
                            </div>
                          )}

                          {(aboutViewMode === 'preview' ||
                            aboutViewMode === 'split') && (
                            <div className="p-4 min-h-48 bg-base-50">
                              {aboutViewMode === 'split' && (
                                <div className="text-xs text-base-content/70 font-medium uppercase tracking-wide mb-3 flex items-center gap-1">
                                  <Eye className="w-3 h-3" />
                                  {t('profile.preview')}
                                </div>
                              )}
                              {renderedAboutPreview ? (
                                <MarkdownContent
                                  className="prose prose-sm max-w-none"
                                  html={renderedAboutPreview}
                                />
                              ) : (
                                <p className="text-base-content/70 text-sm italic">
                                  {aboutViewMode === 'preview'
                                    ? t('profile.previewEmpty')
                                    : t('profile.previewPlaceholder')}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </Field>

                      <Field label={t('profile.avatar')}>
                        <div className="flex flex-col sm:flex-row gap-4 items-start">
                          <div className="flex-1 w-full">
                            <div className="join w-full">
                              <input
                                type="file"
                                id="avatar"
                                ref={avatarInputRef}
                                className="file-input file-input-primary join-item flex-1"
                                accept={
                                  hasPatreonMediaAccess
                                    ? 'image/*'
                                    : 'image/jpeg,image/jpg,image/png,image/webp'
                                }
                                onChange={onSelectAvatarFile}
                              />
                              {canToggleAvatarRemoval &&
                                (avatarMarkedForRemoval ? (
                                  <button
                                    type="button"
                                    className="btn btn-outline join-item"
                                    onClick={() =>
                                      setAvatarMarkedForRemoval(false)
                                    }
                                  >
                                    <RotateCcw className="w-4 h-4" />
                                    {t('profile.undoRemove')}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-error btn-outline join-item"
                                    onClick={handleRemoveAvatarClick}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    {t('profile.removeAvatar')}
                                  </button>
                                ))}
                            </div>
                            <label className="label pt-1 flex flex-col items-start gap-1">
                              <span className="text-base-content/70 leading-relaxed">
                                {t('profile.allowedFormats', {
                                  gif: hasPatreonMediaAccess ? ', GIF' : '',
                                  maxSize: avatarMaxSizeMb,
                                  dimensions: AVATAR_DIMENSIONS,
                                })}
                              </span>
                              {avatarHasPendingCrop && (
                                <span className="text-success">
                                  {t('profile.avatarCropped')}
                                </span>
                              )}
                              {canToggleAvatarRemoval &&
                                avatarMarkedForRemoval && (
                                  <span className="text-warning">
                                    {t('profile.removeAvatarPending')}
                                  </span>
                                )}
                            </label>
                          </div>
                          {/* Always mounted: handleAvatarCropApply draws into
                              this canvas, so gating it on an existing avatar
                              would silently drop the crop for users without
                              one. Hidden rather than unmounted when empty so it
                              stops adding a gap beside the input. */}
                          <div
                            className={`flex-col items-center gap-2 ${
                              showAvatarPreview ? 'flex' : 'hidden'
                            }`}
                          >
                            {user?.avatar &&
                              !croppedAvatarFile &&
                              !avatarMarkedForRemoval && (
                                <img
                                  src={user.avatar}
                                  alt={t('profile.currentAvatarAlt')}
                                  className="rounded-lg border-2 border-base-300 shadow-sm object-cover"
                                  style={{
                                    width: 120,
                                    height: 120,
                                  }}
                                />
                              )}
                            <canvas
                              ref={avatarPreviewCanvasRef}
                              className="rounded-lg border-2 border-base-300 hidden shadow-sm flex-shrink-0"
                              style={{
                                objectFit: 'contain',
                                width: 120,
                                height: 120,
                              }}
                            />
                            {avatarCropMetadata && !croppedAvatarFile && (
                              <span className="text-xs text-success text-center max-w-[120px]">
                                {t('profile.gifCropOnSave')}
                              </span>
                            )}
                          </div>
                        </div>
                      </Field>

                      <Field label={t('profile.banner')}>
                        <div className="flex flex-col gap-4">
                          <div className="w-full">
                            <div className="join w-full">
                              <input
                                type="file"
                                id="banner"
                                ref={bannerInputRef}
                                className="file-input file-input-primary join-item flex-1"
                                accept={
                                  hasPatreonMediaAccess
                                    ? 'image/*'
                                    : 'image/jpeg,image/jpg,image/png,image/webp'
                                }
                                onChange={onSelectBannerFile}
                              />
                              {canToggleBannerRemoval &&
                                (bannerMarkedForRemoval ? (
                                  <button
                                    type="button"
                                    className="btn btn-outline join-item"
                                    onClick={() =>
                                      setBannerMarkedForRemoval(false)
                                    }
                                  >
                                    <RotateCcw className="w-4 h-4" />
                                    {t('profile.undoRemove')}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-error btn-outline join-item"
                                    onClick={handleRemoveBannerClick}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    {t('profile.removeBanner')}
                                  </button>
                                ))}
                            </div>
                            <label className="label pt-1 flex flex-col items-start gap-1">
                              <span className="text-base-content/70 leading-relaxed">
                                {t('profile.allowedFormats', {
                                  gif: hasPatreonMediaAccess ? ', GIF' : '',
                                  maxSize: bannerMaxSizeMb,
                                  dimensions: BANNER_DIMENSIONS,
                                })}
                              </span>
                              {bannerHasPendingCrop && (
                                <span className="text-success">
                                  {t('profile.bannerCropped')}
                                </span>
                              )}
                              {canToggleBannerRemoval &&
                                bannerMarkedForRemoval && (
                                  <span className="text-warning">
                                    {t('profile.removeBannerPending')}
                                  </span>
                                )}
                            </label>
                          </div>
                          {/* Always mounted: see the avatar canvas above. */}
                          {user?.banner &&
                            !croppedBannerFile &&
                            !bannerMarkedForRemoval && (
                              <img
                                src={user.banner}
                                alt={t('profile.currentBannerAlt')}
                                className="rounded-lg border-2 border-base-300 shadow-sm object-cover object-center w-full"
                                style={{
                                  aspectRatio: BANNER_ASPECT_CSS,
                                }}
                              />
                            )}
                          <canvas
                            ref={bannerPreviewCanvasRef}
                            className="rounded-lg border-2 border-base-300 hidden shadow-sm w-full"
                            style={{
                              objectFit: 'cover',
                              aspectRatio: BANNER_ASPECT_CSS,
                            }}
                          />
                          {bannerCropMetadata && !croppedBannerFile && (
                            <span className="text-xs text-success">
                              {t('profile.gifCropOnSave')}
                            </span>
                          )}
                        </div>
                      </Field>

                      <div className="card-actions justify-end pt-2">
                        <button
                          type="submit"
                          className="btn btn-primary"
                          disabled={isPending}
                        >
                          {isPending ? (
                            <>
                              <Spinner size="sm" />
                              {t('profile.saving')}
                            </>
                          ) : (
                            <>
                              <Check className="h-4 w-4" />
                              {t('profile.save')}
                            </>
                          )}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>

                <ProfileLayoutEditor />
              </div>
            )}

            {activeTab === 'customization' && <CustomizationSettings />}

            {activeTab === 'account' && (
              <div className="space-y-6">
                <div className="card surface">
                  <div className="card-body">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="p-3 bg-secondary/10 rounded-lg">
                        <ShieldCheck className="h-6 w-6 text-secondary" />
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold">
                          {t('account.tab')}
                        </h2>
                        <p className="text-base-content/70">
                          {t('account.subtitle')}
                        </p>
                      </div>
                    </div>

                    <div className="alert alert-info alert-soft mb-6">
                      <ShieldCheck className="h-5 w-5 shrink-0" />
                      <div>
                        <p className="font-semibold text-sm">
                          {t('account.passwordRequired')}
                        </p>
                        <p className="text-xs">{t('account.identityNote')}</p>
                      </div>
                    </div>

                    <form onSubmit={handleUpdateUser} className="space-y-6">
                      {/* Current Password: shown prominently at top */}
                      <div className="w-full surface-muted rounded-box p-4">
                        <div className="mb-2 flex items-center justify-between gap-4">
                          <label
                            htmlFor="settings-current-password"
                            className="flex items-center gap-2 font-semibold"
                          >
                            <Lock className="h-4 w-4 text-secondary" />
                            {t('account.currentPassword')}
                          </label>
                          <span className="text-right text-sm text-base-content/70">
                            {t('account.requiredForChanges')}
                          </span>
                        </div>
                        <input
                          id="settings-current-password"
                          ref={passwordRef}
                          name="settings_current_password"
                          type="password"
                          autoComplete="new-password"
                          className="input focus:input-secondary transition-colors w-full"
                          placeholder={t('account.currentPasswordPlaceholder')}
                          onChange={(e) =>
                            setHasPassword(e.target.value.trim().length > 0)
                          }
                        />
                      </div>

                      <div className="divider text-xs text-base-content/70">
                        {t('account.detailsHeading')}
                      </div>

                      <Field label={t('account.username')} className="w-full">
                        <input
                          type="text"
                          className="input focus:input-secondary transition-colors w-full"
                          placeholder={
                            user?.username || t('account.usernamePlaceholder')
                          }
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                        />
                        <label className="label">
                          <span className="text-base-content/70">
                            {t('account.currentUsername', {
                              username: user?.username || t('account.notSet'),
                            })}
                          </span>
                        </label>
                      </Field>

                      <Field
                        label={t('account.email')}
                        aside={
                          user?.email && (
                            <span
                              className={`badge badge-sm ${
                                user.verified
                                  ? 'badge-success'
                                  : 'badge-warning'
                              }`}
                            >
                              {user.verified
                                ? t('account.verified')
                                : t('account.notVerified')}
                            </span>
                          )
                        }
                        className="w-full"
                      >
                        <input
                          ref={emailRef}
                          name="settings_email"
                          type="email"
                          autoComplete="off"
                          className="input focus:input-secondary transition-colors w-full"
                          placeholder={t('account.emailPlaceholder')}
                          defaultValue={user?.email || ''}
                          onChange={(e) => {
                            const emailValue = e.target.value;
                            setIsEmailChanged(
                              emailValue !== (user?.email || ''),
                            );
                          }}
                        />

                        {user?.email && !user.verified && (
                          <div className="mt-3 p-3 bg-warning/10 rounded-lg border border-warning/20">
                            <p className="text-sm text-warning mb-2">
                              📧 Verification email sent to your inbox. Check
                              your spam folder if needed.
                            </p>
                            <button
                              type="button"
                              className="btn btn-warning btn-sm"
                              onClick={() => resendVerificationEmail()}
                              disabled={resendCooldown > 0 || isResendingEmail}
                            >
                              {isResendingEmail ? (
                                <>
                                  <Spinner size="sm" />
                                  {t('account.sending')}
                                </>
                              ) : resendCooldown > 0 ? (
                                <>
                                  <Clock3 className="w-4 h-4" />
                                  Resend in {resendCooldown}s
                                </>
                              ) : (
                                <>
                                  <Mail className="w-4 h-4" />
                                  {t('account.resendVerification')}
                                </>
                              )}
                            </button>
                          </div>
                        )}

                        {!user?.email && (
                          <label className="label">
                            <span className="text-base-content/70">
                              {t('account.recoveryHint')}
                            </span>
                          </label>
                        )}
                      </Field>

                      <div className="divider text-xs text-base-content/70">
                        {t('account.changePasswordHeading')}
                      </div>

                      <Field
                        label={t('account.newPassword')}
                        className="w-full"
                      >
                        <input
                          ref={newPasswordRef}
                          type="password"
                          className="input focus:input-secondary transition-colors w-full"
                          placeholder={t('account.newPasswordPlaceholder')}
                          onChange={(e) => {
                            const newPwd = e.target.value;
                            setHasNewPassword(newPwd.trim().length > 0);
                            const confirmPwd =
                              newPasswordConfirmRef.current?.value || '';
                            setPasswordsMatch(!newPwd || newPwd === confirmPwd);
                          }}
                        />
                        <label className="label">
                          <span className="text-base-content/70">
                            {t('account.keepPasswordHint')}
                          </span>
                        </label>
                      </Field>

                      <Field
                        label={t('account.confirmPassword')}
                        className="w-full"
                      >
                        <input
                          ref={newPasswordConfirmRef}
                          type="password"
                          className={`input focus:input-secondary transition-colors w-full ${!passwordsMatch ? 'input-error' : ''}`}
                          placeholder={t('account.confirmPasswordPlaceholder')}
                          onChange={(e) => {
                            const confirmPwd = e.target.value;
                            const newPwd = newPasswordRef.current?.value || '';
                            setPasswordsMatch(!newPwd || newPwd === confirmPwd);
                          }}
                        />
                        {!passwordsMatch && (
                          <label className="label">
                            <span className="text-error">
                              {t('account.passwordMismatch')}
                            </span>
                          </label>
                        )}
                      </Field>

                      <div className="card-actions justify-end pt-4">
                        <button
                          type="submit"
                          className="btn btn-secondary"
                          disabled={
                            isPending ||
                            !hasPassword ||
                            (!isEmailChanged &&
                              !hasNewPassword &&
                              username.trim() === (user?.username || '')) ||
                            (hasNewPassword && !passwordsMatch)
                          }
                        >
                          {isPending ? (
                            <>
                              <Spinner size="sm" />
                              {t('account.updating')}
                            </>
                          ) : (
                            <>
                              <KeyRound className="h-4 w-4" />
                              {t('account.update')}
                            </>
                          )}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>

                <div className="card bg-error/5 border border-error/20 shadow-sm">
                  <div className="card-body">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="p-3 bg-error/10 rounded-lg">
                        <TriangleAlert className="h-6 w-6 text-error" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold text-error">
                          {t('danger.title')}
                        </h2>
                        <p className="text-error/70 text-sm">
                          {t('danger.subtitle')}
                        </p>
                      </div>
                    </div>

                    <div className="alert alert-error alert-soft mb-4">
                      <XCircle className="stroke-current shrink-0 h-6 w-6" />
                      <div>
                        <h3 className="font-bold">{t('danger.warning')}</h3>
                        <div className="text-xs">
                          {t('danger.irreversibleNote')}
                        </div>
                      </div>
                    </div>

                    <button
                      className="btn btn-error w-full"
                      onClick={() =>
                        (
                          document.getElementById(
                            'clear_data_modal',
                          ) as HTMLDialogElement
                        )?.showModal()
                      }
                    >
                      <Trash2 className="h-5 w-5" />
                      {t('danger.clearAll')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'preferences' && (
              <div className="space-y-6">
                <div className="card surface">
                  <div className="card-body">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="p-3 bg-accent/10 rounded-lg">
                        <Settings2 className="h-6 w-6 text-accent" />
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold">
                          {t('preferences.title')}
                        </h2>
                      </div>
                    </div>

                    <div className="space-y-6">
                      <LanguagePicker />

                      <fieldset className="fieldset w-full p-0">
                        <legend className="fieldset-legend font-medium">
                          {t('preferences.theme')}
                        </legend>
                        <ThemeSwitcher />
                      </fieldset>

                      <fieldset className="fieldset w-full p-0">
                        <legend className="fieldset-legend font-medium gap-2">
                          {t('preferences.weekStartsOn')}
                          {isPreferencesPending && (
                            <Spinner size="sm" />
                          )}
                        </legend>
                        <DropdownSelect
                          className="w-full"
                          value={weekStartsOn}
                          onChange={(event) =>
                            setWeekStartsOn(Number(event.target.value) as 0 | 1)
                          }
                          disabled={isPending || isPreferencesPending}
                        >
                          <option value={1}>{t('preferences.monday')}</option>
                          <option value={0}>{t('preferences.sunday')}</option>
                        </DropdownSelect>
                      </fieldset>

                      <fieldset className="fieldset w-full p-0">
                        <legend className="fieldset-legend font-medium gap-2">
                          {t('preferences.dayStartHour')}
                          {isPreferencesPending && (
                            <Spinner size="sm" />
                          )}
                        </legend>
                        <DropdownSelect
                          className="w-full"
                          value={dayStartHour}
                          onChange={(event) =>
                            setDayStartHour(Number(event.target.value))
                          }
                          disabled={isPending || isPreferencesPending}
                        >
                          {DAY_START_HOURS.map((hour) => (
                            <option key={hour} value={hour}>
                              {hour === 0
                                ? t('preferences.dayStartMidnight')
                                : `${String(hour).padStart(2, '0')}:00`}
                            </option>
                          ))}
                        </DropdownSelect>
                        <p className="label text-base-content/70 text-wrap">
                          {t('preferences.dayStartHourHint')}
                        </p>
                      </fieldset>

                      <fieldset className="fieldset w-full p-0">
                        <legend className="fieldset-legend font-medium gap-2">
                          {t('preferences.timezone')}
                          {isPreferencesPending && (
                            <Spinner size="sm" />
                          )}
                        </legend>
                        <TimezonePicker
                          value={timezone}
                          onChange={setTimezone}
                          disabled={isPending || isPreferencesPending}
                        />
                      </fieldset>

                      <div>
                        <label className="flex w-full cursor-pointer items-center justify-between gap-4">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="font-medium">
                              {t('preferences.blurAdult')}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {isPreferencesPending && (
                              <Spinner size="sm" />
                            )}
                            <input
                              type="checkbox"
                              className="toggle toggle-accent"
                              checked={blurAdult}
                              onChange={(e) => setBlurAdult(e.target.checked)}
                              disabled={isPreferencesPending}
                            />
                          </div>
                        </label>
                      </div>

                      <div>
                        <label className="flex w-full cursor-pointer items-center justify-between gap-4">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="font-medium">
                              {t('preferences.hideAdultFromSearch')}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {isPreferencesPending && (
                              <Spinner size="sm" />
                            )}
                            <input
                              type="checkbox"
                              className="toggle toggle-accent"
                              checked={hideAdultFromSearch}
                              onChange={(e) =>
                                setHideAdultFromSearch(e.target.checked)
                              }
                              disabled={isPreferencesPending}
                            />
                          </div>
                        </label>
                      </div>

                      <div>
                        <label className="flex w-full cursor-pointer items-center justify-between gap-4">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="font-medium">
                              {t('preferences.hideUnmatched')}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {isPreferencesPending && (
                              <Spinner size="sm" />
                            )}
                            <input
                              type="checkbox"
                              className="toggle toggle-accent"
                              checked={hideUnmatchedAlert}
                              onChange={(e) =>
                                setHideUnmatchedAlert(e.target.checked)
                              }
                              disabled={isPreferencesPending}
                            />
                          </div>
                        </label>
                      </div>

                      <div>
                        <label className="flex w-full cursor-pointer items-center justify-between gap-4">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="font-medium">
                              {t('preferences.hideRankingFeatures')}
                            </span>
                            <span className="text-sm text-base-content/70">
                              {t('preferences.hideRankingFeaturesHint')}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {isPreferencesPending && (
                              <Spinner size="sm" />
                            )}
                            <input
                              type="checkbox"
                              className="toggle toggle-accent"
                              checked={hideRankingFeatures}
                              onChange={(e) =>
                                setHideRankingFeatures(e.target.checked)
                              }
                              disabled={isPreferencesPending}
                            />
                          </div>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="card surface">
                  <div className="card-body">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="p-3 bg-accent/10 rounded-lg">
                        <Tag className="h-6 w-6 text-accent" />
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold">
                          {t('tags.title')}
                        </h2>
                      </div>
                    </div>
                    <TagManager />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'privacy' && (
              <div className="card surface">
                <div className="card-body">
                  <div className="mb-6 flex items-center gap-3">
                    <div className="rounded-lg bg-primary/10 p-3">
                      <Lock className="h-6 w-6 text-primary" />
                    </div>
                    <div>
                      <h2 className="text-2xl font-bold">
                        {t('privacy.title')}
                      </h2>
                    </div>
                  </div>
                  <SocialPrivacySettings />
                </div>
              </div>
            )}

            {activeTab === 'patreon' && (
              <div className="space-y-6">
                <div className="card surface">
                  <div className="card-body">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="p-3 bg-primary/10 rounded-lg">
                        <Heart className="h-6 w-6 text-primary" />
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold">
                          {t('patreon.title')}
                        </h2>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {patreonStatus.patreonId ? (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between p-4 bg-success/10 border border-success/20 rounded-lg">
                            <div className="flex items-center gap-3">
                              <HeartHandshake className="w-5 h-5 text-success" />
                              <div>
                                <div className="font-semibold text-success">
                                  {t('patreon.connected')}
                                </div>
                                {patreonStatus.patreonEmail && (
                                  <div className="text-xs text-base-content/70">
                                    {patreonStatus.patreonEmail}
                                  </div>
                                )}
                                <div className="text-xs text-base-content/70 mt-1">
                                  ID: {patreonStatus.patreonId}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {patreonStatus.tier ? (
                                <span className="badge badge-primary badge-sm">
                                  {patreonStatus.tier === 'donator' &&
                                    'Donator'}
                                  {patreonStatus.tier === 'enthusiast' &&
                                    'Enthusiast'}
                                  {patreonStatus.tier === 'consumer' &&
                                    'Consumer'}
                                </span>
                              ) : (
                                <span className="badge badge-ghost badge-sm">
                                  {t('patreon.freeTier')}
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            className="btn btn-outline btn-sm w-full"
                            onClick={() => recheckPatreonMembership()}
                            disabled={isRecheckingPatreon}
                          >
                            {isRecheckingPatreon ? (
                              <Spinner size="sm" />
                            ) : (
                              <>
                                <RefreshCw className="h-4 w-4" />
                                {t('patreon.recheckMembership')}
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            className="btn btn-error btn-outline btn-sm w-full"
                            onClick={handleUnlinkPatreon}
                            disabled={isUnlinkingPatreon}
                          >
                            {isUnlinkingPatreon ? (
                              <Spinner size="sm" />
                            ) : (
                              <>
                                <Unlink2 className="h-4 w-4" />
                                {t('patreon.unlink')}
                              </>
                            )}
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              className="btn btn-primary flex-1 gap-2"
                              onClick={handlePatreonOAuth}
                              disabled={isInitiatingOAuth}
                            >
                              {isInitiatingOAuth ? (
                                <Spinner size="sm" />
                              ) : (
                                <>
                                  <HeartHandshake className="size-5" />
                                  {t('patreon.connect')}
                                </>
                              )}
                            </button>
                            <a
                              href={`${import.meta.env.VITE_DOMAIN_URL}/support`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-ghost btn-sm gap-1"
                            >
                              <Info className="h-4 w-4" />
                              {t('patreon.benefits')}
                            </a>
                          </div>
                          <div className="text-xs text-center text-base-content/70">
                            <Lock className="h-4 w-4" />
                            {t('patreon.oauthNote')}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {patreonStatus.isActive && patreonStatus.tier && (
                  <div className="card surface">
                    <div className="card-body">
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div className="p-3 bg-primary/10 rounded-lg">
                            {hideBadge ? (
                              <EyeOff className="h-5 w-5 text-primary" />
                            ) : (
                              <Eye className="h-5 w-5 text-primary" />
                            )}
                          </div>
                          <div>
                            <h3 className="text-xl font-bold">
                              {t('patreon.badgeVisibility')}
                            </h3>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          className="toggle toggle-primary"
                          checked={!hideBadge}
                          disabled={isUpdatingVisibility}
                          onChange={(e) =>
                            updateBadgeVisibility(!e.target.checked)
                          }
                          aria-label={t('patreon.badgeVisibility')}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Custom Badge Text - Enthusiast+ Only */}
                {patreonStatus.patreonId &&
                  (patreonStatus.tier === 'enthusiast' ||
                    patreonStatus.tier === 'consumer') && (
                    <div className="card surface">
                      <div className="card-body">
                        <div className="flex items-center gap-3 mb-4">
                          <div className="p-3 bg-primary/10 rounded-lg">
                            <Tag className="h-5 w-5 text-primary" />
                          </div>
                          <div>
                            <h3 className="text-xl font-bold">
                              {t('patreon.customBadgeText')}
                            </h3>
                            <p className="text-base-content/70 text-sm">
                              {t('patreon.enthusiastOnly')}
                            </p>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            className="input focus:input-primary transition-colors flex-1"
                            placeholder={t('patreon.customTextPlaceholder')}
                            value={customBadgeText}
                            onChange={(e) =>
                              setCustomBadgeText(e.target.value.slice(0, 20))
                            }
                            maxLength={20}
                          />
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => updateBadgeText(customBadgeText)}
                            disabled={isUpdatingBadge}
                          >
                            {isUpdatingBadge ? (
                              <Spinner size="sm" />
                            ) : (
                              <>
                                <Check className="h-4 w-4" />
                                {t('common.save')}
                              </>
                            )}
                          </button>
                        </div>
                        <label className="label">
                          <span className="text-base-content/70">
                            {customBadgeText.length}/20 · Leave empty to use
                            default tier name
                          </span>
                        </label>
                      </div>
                    </div>
                  )}

                {/* Badge Color Customization - Consumer Only */}
                <div className="card surface relative overflow-hidden">
                  {!(
                    patreonStatus.isActive && patreonStatus.tier === 'consumer'
                  ) && (
                    <div className="absolute inset-0 bg-base-300/70 backdrop-blur-sm rounded-xl z-10 flex items-center justify-center">
                      <div className="text-center p-6">
                        <div className="p-4 bg-base-100/80 rounded-lg inline-block">
                          <Lock className="h-12 w-12 text-primary mx-auto mb-3" />
                          <h3 className="text-xl font-bold mb-2">
                            {t('patreon.consumerOnly')}
                          </h3>
                          {patreonStatus.patreonId ? (
                            <>
                              <p className="text-sm text-base-content/70 mb-4">
                                {t('patreon.becomeConsumer')}
                              </p>
                              <a
                                href="https://www.patreon.com/nihongotracker"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-primary btn-sm gap-2"
                              >
                                <HeartHandshake className="w-4 h-4" />
                                {t('patreon.pledge')}
                              </a>
                            </>
                          ) : (
                            <>
                              <p className="text-sm text-base-content/70 mb-4">
                                {t('patreon.unlockBadgeColors')}
                              </p>
                              <button
                                className="btn btn-primary btn-sm gap-2"
                                onClick={handlePatreonOAuth}
                                disabled={isInitiatingOAuth}
                              >
                                <HeartHandshake className="size-5" />
                                {t('patreon.support')}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="card-body">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="p-3 bg-primary/10 rounded-lg">
                        <Heart className="h-6 w-6 text-primary" />
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold">
                          {t('patreon.badgeColors')}
                        </h2>
                      </div>
                    </div>

                    <div className="space-y-6">
                      <div className="flex items-center justify-center p-6 surface-muted">
                        <div
                          className={`badge badge-lg gap-2 px-4 py-3 font-bold ${badgeColor === 'rainbow' ? 'badge-rainbow' : badgeColor === 'primary' ? 'badge-primary' : badgeColor === 'secondary' ? 'badge-secondary' : ''}`}
                          style={
                            badgeColor !== 'rainbow' &&
                            badgeColor !== 'primary' &&
                            badgeColor !== 'secondary'
                              ? {
                                  backgroundColor: badgeColor,
                                  color:
                                    badgeTextColor === 'primary-content'
                                      ? undefined
                                      : badgeTextColor === 'secondary-content'
                                        ? undefined
                                        : badgeTextColor,
                                  border: 'none',
                                }
                              : {
                                  color:
                                    badgeTextColor === 'primary-content' ||
                                    badgeTextColor === 'secondary-content'
                                      ? undefined
                                      : badgeTextColor,
                                }
                          }
                        >
                          <Heart className="inline-block w-4 h-4" />
                          <span className="font-bold">
                            {user?.patreon?.customBadgeText || 'Consumer'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-center gap-4">
                        <button
                          type="button"
                          className="flex flex-col items-center gap-2 hover:opacity-80 transition-opacity"
                          onClick={openBadgeColorModal}
                        >
                          <div
                            className={`w-16 h-16 rounded-lg border-2 border-base-300 cursor-pointer hover:border-primary transition-colors ${badgeColor === 'rainbow' ? 'badge-rainbow' : badgeColor === 'primary' ? 'bg-primary' : badgeColor === 'secondary' ? 'bg-secondary' : ''}`}
                            style={
                              badgeColor !== 'rainbow' &&
                              badgeColor !== 'primary' &&
                              badgeColor !== 'secondary'
                                ? { backgroundColor: badgeColor }
                                : undefined
                            }
                          />
                          <span className="text-xs text-base-content/70">
                            {t('patreon.background')}
                          </span>
                        </button>

                        <button
                          type="button"
                          className="flex flex-col items-center gap-2 hover:opacity-80 transition-opacity"
                          onClick={openBadgeTextColorModal}
                        >
                          <div
                            className={`w-16 h-16 rounded-lg border-2 border-base-300 cursor-pointer hover:border-primary transition-colors ${badgeTextColor === 'primary-content' ? 'bg-primary-content' : badgeTextColor === 'secondary-content' ? 'bg-secondary-content' : ''}`}
                            style={
                              badgeTextColor !== 'primary-content' &&
                              badgeTextColor !== 'secondary-content'
                                ? { backgroundColor: badgeTextColor }
                                : undefined
                            }
                          />
                          <span className="text-xs text-base-content/70">
                            {t('patreon.text')}
                          </span>
                        </button>
                      </div>

                      <button
                        type="button"
                        className="btn btn-primary w-full"
                        onClick={() => updateBadgeColors()}
                        disabled={isUpdatingColors}
                      >
                        {isUpdatingColors ? (
                          <>
                            <Spinner size="sm" />
                            {t('profile.saving')}
                          </>
                        ) : (
                          <>
                            <Check className="h-5 w-5" />
                            {t('patreon.saveBadgeColors')}
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'advanced' && (
              <div className="space-y-6">
                {/* AniList lives here rather than in its own tab: it is how logs
                    get in automatically, alongside the manual import/export. */}
                <div className="card surface overflow-hidden">
                  <div className="flex flex-col items-start gap-4 border-b border-base-300/50 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                    <div className="flex items-center gap-3">
                      <div className="rounded-box bg-primary/10 p-3">
                        <MonitorPlay className="size-6 text-primary" />
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold">
                          {t('anilist.title')}
                        </h2>
                        <p className="text-base-content/70">
                          {t('anilist.subtitle')}
                        </p>
                      </div>
                    </div>
                    {anilistStatus?.linked && (
                      <span className="badge badge-success badge-soft gap-2">
                        <span
                          className="size-2 rounded-full bg-success"
                          aria-hidden="true"
                        />
                        {t('anilist.connected')}
                      </span>
                    )}
                  </div>

                  {anilistStatus?.linked ? (
                    <>
                      <div className="space-y-6 p-5 sm:p-6">
                        <div className="surface-muted flex flex-col items-start gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex min-w-0 items-center gap-3">
                            {anilistStatus.anilistAvatar ? (
                              <img
                                src={anilistStatus.anilistAvatar}
                                alt={anilistStatus.anilistUsername ?? 'AniList'}
                                className="size-11 shrink-0 rounded-full object-cover"
                              />
                            ) : (
                              <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10">
                                <Link2 className="size-5 text-primary" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-semibold">
                                {anilistStatus.anilistUsername}
                              </div>
                              <div className="text-sm text-base-content/70">
                                {t('anilist.syncedLogs', {
                                  count: anilistStatus.syncedLogCount ?? 0,
                                })}
                              </div>
                            </div>
                          </div>
                          <a
                            href={`https://anilist.co/user/${anilistStatus.anilistUsername}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonClass({
                              appearance: 'ghost',
                              size: 'sm',
                              className: 'gap-2',
                            })}
                          >
                            <LinkIcon className="size-4" />
                            {t('anilist.viewProfile')}
                          </a>
                        </div>

                        {anilistStatus.tokenExpired && (
                          <div role="alert" className="alert alert-warning">
                            <TriangleAlert className="size-5" />
                            <span>{t('anilist.tokenExpired')}</span>
                          </div>
                        )}

                        {anilistStatus.lastSyncStatus === 'error' && (
                          <div role="alert" className="alert alert-error">
                            <XCircle className="size-5" />
                            <div>
                              <div>{t('anilist.lastSyncFailed')}</div>
                              {anilistStatus.lastSyncError && (
                                <div className="text-xs opacity-80">
                                  {anilistStatus.lastSyncError}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-4 border-y border-base-300/50 py-4">
                          <div>
                            <div className="font-medium">
                              {t('anilist.autoSync')}
                            </div>
                            <p className="text-sm text-base-content/70">
                              {t('anilist.autoSyncHint')}
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            className="toggle toggle-primary shrink-0"
                            aria-label={t('anilist.autoSync')}
                            checked={anilistStatus.autoSync ?? true}
                            disabled={isUpdatingAnilistSettings}
                            onChange={(event) =>
                              toggleAnilistAutoSync({
                                autoSync: event.target.checked,
                              })
                            }
                          />
                        </div>

                        <section
                          className="space-y-3"
                          aria-labelledby="anilist-excluded-shows"
                        >
                          <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
                            <div>
                              <h3
                                id="anilist-excluded-shows"
                                className="font-semibold"
                              >
                                {t('anilist.excludedMedia')}
                              </h3>
                              <p className="text-sm text-base-content/70">
                                {t('anilist.excludedMediaHint')}
                              </p>
                            </div>
                            <Button
                              size="sm"
                              appearance="outline"
                              className="gap-2"
                              disabled={isSavingAnilistSettings}
                              onClick={() => setIsExclusionPickerOpen(true)}
                            >
                              <Plus className="size-4" />
                              {t('anilist.excludedAdd')}
                            </Button>
                          </div>

                          {excludedMedia.length === 0 ? (
                            <div className="surface-muted flex items-center gap-3 p-4 text-sm text-base-content/70">
                              <List className="size-5 shrink-0" />
                              <span>{t('anilist.excludedMediaEmpty')}</span>
                            </div>
                          ) : (
                            <ul className="list surface-muted overflow-hidden">
                              {excludedMedia.map((ex) => (
                                <li key={ex.anilistId} className="list-row">
                                  {ex.image ? (
                                    <img
                                      src={ex.image}
                                      alt={ex.title ?? ''}
                                      className="h-12 w-9 shrink-0 rounded-field object-cover"
                                      loading="lazy"
                                    />
                                  ) : (
                                    <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded-field bg-base-300">
                                      <Film className="size-4 opacity-50" />
                                    </div>
                                  )}
                                  <span className="list-col-grow min-w-0 self-center truncate text-sm">
                                    {ex.title || t('anilist.excludedUntitled')}
                                  </span>
                                  <Button
                                    appearance="ghost"
                                    size="sm"
                                    shape="square"
                                    aria-label={`${t('anilist.excludedRemove')}: ${ex.title || t('anilist.excludedUntitled')}`}
                                    disabled={isSavingAnilistSettings}
                                    onClick={() =>
                                      saveAnilistExclusions(
                                        excludedMedia.filter(
                                          (item) =>
                                            item.anilistId !== ex.anilistId,
                                        ),
                                        t('anilist.excludedRemoved'),
                                      )
                                    }
                                  >
                                    <X className="size-4" />
                                  </Button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </section>

                        <section
                          className="flex flex-col items-start gap-4 lg:flex-row lg:items-center lg:justify-between"
                          aria-labelledby="anilist-manual-sync"
                        >
                          <div>
                            <h3
                              id="anilist-manual-sync"
                              className="font-semibold"
                            >
                              {t('anilist.manualSync')}
                            </h3>
                            <div className="mt-1 flex items-center gap-2 text-sm text-base-content/70">
                              <Clock3 className="size-4 shrink-0" />
                              <span>
                                {anilistStatus.lastSyncedAt
                                  ? t('anilist.lastSyncedAt', {
                                      date: new Date(
                                        anilistStatus.lastSyncedAt,
                                      ).toLocaleString(),
                                    })
                                  : t('anilist.neverSynced')}
                              </span>
                            </div>
                          </div>
                          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                            <Button
                              variant="primary"
                              size="sm"
                              className="gap-2"
                              loading={isSyncingAnilist}
                              loadingText={t('anilist.syncNow')}
                              onClick={() => syncAnilist()}
                              disabled={isBackfillingAnilist}
                            >
                              <RefreshCw className="size-4" />
                              {t('anilist.syncNow')}
                            </Button>
                            <Button
                              appearance="outline"
                              size="sm"
                              className="gap-2"
                              loading={isBackfillingAnilist}
                              loadingText={t('anilist.backfill')}
                              onClick={() => {
                                setIncludeExistingAnilistMedia(
                                  anilistStatus.fullSyncIncludeExistingMedia ??
                                    false,
                                );
                                (
                                  document.getElementById(
                                    'anilist_backfill_modal',
                                  ) as HTMLDialogElement | null
                                )?.showModal();
                              }}
                              disabled={isSyncingAnilist}
                            >
                              <CloudDownload className="size-4" />
                              {t('anilist.backfill')}
                            </Button>
                          </div>
                        </section>

                        <div
                          role="note"
                          className="alert alert-info alert-soft"
                        >
                          <Info className="size-5" />
                          <span>{t('anilist.animeOnlyNote')}</span>
                        </div>
                      </div>

                      <div className="flex flex-col items-start gap-4 border-t border-base-300/50 bg-base-200/50 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                        <div>
                          <h3 className="font-semibold">
                            {t('anilist.connection')}
                          </h3>
                        </div>
                        <Button
                          variant="error"
                          appearance="outline"
                          size="sm"
                          className="gap-2"
                          onClick={() =>
                            (
                              document.getElementById(
                                'anilist_unlink_modal',
                              ) as HTMLDialogElement | null
                            )?.showModal()
                          }
                        >
                          <Unlink2 className="size-4" />
                          {t('anilist.unlink')}
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-4 p-5 sm:p-6">
                      <Button
                        variant="primary"
                        block
                        className="gap-2"
                        loading={isInitiatingAnilistOAuth}
                        loadingText={t('anilist.connect')}
                        onClick={handleAnilistOAuth}
                      >
                        <Link2 className="size-5" />
                        {t('anilist.connect')}
                      </Button>
                      <div className="flex items-center justify-center gap-2 text-center text-xs text-base-content/70">
                        <Lock className="size-4" />
                        {t('anilist.oauthNote')}
                      </div>
                      <div role="note" className="alert alert-info alert-soft">
                        <Info className="size-5" />
                        <span>{t('anilist.animeOnlyNote')}</span>
                      </div>
                    </div>
                  )}
                </div>

                <dialog
                  id="anilist_backfill_modal"
                  className="modal modal-bottom sm:modal-middle"
                >
                  <div className="modal-box max-w-2xl p-5 sm:p-6">
                    <h3 className="text-xl font-bold leading-tight">
                      {t('anilist.backfillConfirmTitle')}
                    </h3>
                    <p className="mt-3 text-sm leading-relaxed text-base-content/80 sm:text-base">
                      {t('anilist.backfillConfirmBody')}
                    </p>
                    {!anilistStatus?.hasCompletedFullSync && (
                      <label
                        htmlFor="anilist-include-existing-media"
                        className="surface-muted mt-5 flex cursor-pointer items-start gap-3 p-4"
                      >
                        <input
                          id="anilist-include-existing-media"
                          type="checkbox"
                          className="checkbox checkbox-primary mt-0.5 shrink-0"
                          checked={includeExistingAnilistMedia}
                          onChange={(event) =>
                            setIncludeExistingAnilistMedia(event.target.checked)
                          }
                        />
                        <span className="min-w-0">
                          <span className="block font-semibold leading-snug">
                            {t('anilist.includeExistingMedia')}
                          </span>
                          <span className="mt-1 block text-sm leading-relaxed text-base-content/70">
                            {t('anilist.includeExistingMediaHint')}
                          </span>
                        </span>
                      </label>
                    )}
                    <div className="modal-action mt-6">
                      <form
                        method="dialog"
                        className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row"
                      >
                        <button className="btn btn-ghost sm:btn-sm">
                          {t('common.cancel')}
                        </button>
                        <button
                          className="btn btn-primary whitespace-normal sm:btn-sm"
                          onClick={() =>
                            backfillAnilist(includeExistingAnilistMedia)
                          }
                        >
                          {t('anilist.backfill')}
                        </button>
                      </form>
                    </div>
                  </div>
                  <form method="dialog" className="modal-backdrop">
                    <button>close</button>
                  </form>
                </dialog>

                <dialog
                  id="anilist_unlink_modal"
                  className="modal modal-bottom sm:modal-middle"
                >
                  <div className="modal-box p-5 sm:p-6">
                    <h3 className="text-xl font-bold leading-tight">
                      {t('anilist.unlinkConfirmTitle')}
                    </h3>
                    <p className="mt-3 text-sm leading-relaxed text-base-content/75 sm:text-base">
                      {t('anilist.unlinkConfirmBody')}
                    </p>
                    <div className="modal-action mt-6 flex-col-reverse gap-2 sm:flex-row">
                      <Button
                        appearance="ghost"
                        size="sm"
                        onClick={() =>
                          (
                            document.getElementById(
                              'anilist_unlink_modal',
                            ) as HTMLDialogElement | null
                          )?.close()
                        }
                      >
                        {t('common.cancel')}
                      </Button>
                      <Button
                        variant="error"
                        size="sm"
                        className="gap-2"
                        loading={isUnlinkingAnilist}
                        loadingText={t('anilist.unlinkConfirm')}
                        onClick={() => unlinkAnilist()}
                      >
                        <Unlink2 className="size-4" />
                        {t('anilist.unlinkConfirm')}
                      </Button>
                    </div>
                  </div>
                  <form method="dialog" className="modal-backdrop">
                    <button>{t('common.close')}</button>
                  </form>
                </dialog>

                <AnilistExclusionPickerModal
                  isOpen={isExclusionPickerOpen}
                  onClose={() => setIsExclusionPickerOpen(false)}
                  existingIds={new Set(excludedMedia.map((ex) => ex.anilistId))}
                  onSelect={(media) => {
                    if (
                      excludedMedia.some(
                        (ex) => ex.anilistId === media.anilistId,
                      )
                    ) {
                      return;
                    }
                    saveAnilistExclusions(
                      [...excludedMedia, media],
                      t('anilist.excludedAdded'),
                    );
                    setIsExclusionPickerOpen(false);
                  }}
                />

                <div className="card surface">
                  <div className="card-body">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="p-3 bg-info/10 rounded-lg">
                        <CloudDownload className="h-6 w-6 text-info" />
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold">
                          {t('data.title')}
                        </h2>
                      </div>
                    </div>

                    <div className="space-y-8">
                      <ManualImmersionSettings />
                      <div>
                        <h3 className="font-semibold mb-3 text-base-content flex items-center gap-2">
                          <CloudUpload className="h-4 w-4 text-info" />
                          {t('data.importFrom')}
                        </h3>
                        <form onSubmit={handleFileImport} className="space-y-3">
                          <input
                            type="file"
                            id="logFileImport"
                            className="file-input file-input-info w-full"
                            accept=".csv,.tsv,.jsonl"
                          />
                          <div className="dropdown dropdown-center w-full">
                            <div
                              tabIndex={0}
                              role="button"
                              className="btn btn-outline w-full gap-2"
                            >
                              {importType
                                ? IMPORT_TYPE_LABELS[importType]
                                : t('data.chooseFormat')}
                            </div>
                            <ul
                              tabIndex={0}
                              className="dropdown-content menu surface-raised z-1 w-full p-2"
                            >
                              <li>
                                <button
                                  type="button"
                                  className={`hover:bg-base-200 ${importType === 'tmw' ? 'active' : ''}`}
                                  onClick={() => {
                                    setImportType('tmw');
                                    (
                                      document.activeElement as HTMLElement
                                    )?.blur();
                                  }}
                                >
                                  TheMoeWay
                                </button>
                              </li>
                              <li>
                                <button
                                  type="button"
                                  className={`hover:bg-base-200 ${importType === 'manabe' ? 'active' : ''}`}
                                  onClick={() => {
                                    setImportType('manabe');
                                    (
                                      document.activeElement as HTMLElement
                                    )?.blur();
                                  }}
                                >
                                  Manabe
                                </button>
                              </li>
                              <li>
                                <button
                                  type="button"
                                  className={`hover:bg-base-200 ${importType === 'vncr' ? 'active' : ''}`}
                                  onClick={() => {
                                    setImportType('vncr');
                                    (
                                      document.activeElement as HTMLElement
                                    )?.blur();
                                  }}
                                >
                                  VN Club Resurrection
                                </button>
                              </li>
                              <li>
                                <button
                                  type="button"
                                  className={`hover:bg-base-200 ${importType === 'kechimochi' ? 'active' : ''}`}
                                  onClick={() => {
                                    setImportType('kechimochi');
                                    (
                                      document.activeElement as HTMLElement
                                    )?.blur();
                                  }}
                                >
                                  Kechimochi
                                </button>
                              </li>
                              <li>
                                <button
                                  type="button"
                                  className={`hover:bg-base-200 ${importType === 'other' ? 'active' : ''}`}
                                  onClick={() => {
                                    setImportType('other');
                                    (
                                      document.activeElement as HTMLElement
                                    )?.blur();
                                  }}
                                >
                                  NihongoTracker | Other
                                </button>
                              </li>
                            </ul>
                          </div>
                          {(importType === 'other' ||
                            importType === 'kechimochi') && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm gap-1 text-info self-start"
                              onClick={() =>
                                (
                                  document.getElementById(
                                    importType === 'other'
                                      ? 'other_csv_help_modal'
                                      : 'kechimochi_csv_help_modal',
                                  ) as HTMLDialogElement
                                ).showModal()
                              }
                            >
                              <HelpCircle className="w-4 h-4" />
                              {importType === 'other'
                                ? t('data.csvFormatHelp')
                                : t('data.kechimochiHelp')}
                            </button>
                          )}
                          <button
                            type="submit"
                            className="btn btn-info w-full"
                            disabled={isImportPending}
                          >
                            {isImportPending ? (
                              <>
                                <Spinner size="sm" />
                                {t('data.importing')}
                              </>
                            ) : (
                              <>
                                <CloudUpload className="h-5 w-5" />
                                {t('data.import')}
                              </>
                            )}
                          </button>
                        </form>
                      </div>

                      <div className="divider"></div>

                      <div id="vndb-import">
                        <h3 className="font-semibold mb-1 text-base-content flex items-center gap-2">
                          <ListPlus className="h-4 w-4 text-info" />
                          {t('data.vndbImportTitle')}
                        </h3>
                        <p className="text-base-content/70 text-sm mb-3">
                          {t('data.vndbImportHint')}
                        </p>
                        <button
                          type="button"
                          className="btn btn-info btn-outline w-full"
                          onClick={() => setVndbImportOpen(true)}
                        >
                          <ListPlus className="h-5 w-5" />
                          {t('list.vndbImport.button', { ns: 'media' })}
                        </button>
                        <VndbImportModal
                          open={vndbImportOpen}
                          onClose={() => setVndbImportOpen(false)}
                        />
                      </div>

                      <div className="divider"></div>

                      <div>
                        <h3 className="font-semibold mb-1 text-base-content flex items-center gap-2">
                          <Download className="h-4 w-4 text-success" />
                          {t('data.export')}
                        </h3>
                        <button
                          type="button"
                          className="btn btn-success btn-outline w-full"
                          disabled={isExportPending}
                          onClick={() => exportLogs()}
                        >
                          {isExportPending ? (
                            <>
                              <Spinner size="sm" />
                              {t('data.exporting')}
                            </>
                          ) : (
                            <>
                              <Download className="h-5 w-5" />
                              {t('data.exportCsv')}
                            </>
                          )}
                        </button>
                      </div>

                      <div className="divider"></div>

                      <div>
                        <h3 className="font-semibold mb-1 text-base-content flex items-center gap-2">
                          <Key className="h-4 w-4" />
                          {t('apiKeys.title')}
                        </h3>
                        <p className="text-base-content/70 text-sm mb-3">
                          {t('apiKeys.intro')}{' '}
                          <a
                            href="/api/docs"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="link link-primary"
                          >
                            {t('apiKeys.docs')}
                          </a>{' '}
                          {t('apiKeys.introEnd')}
                        </p>

                        <div className="flex gap-2 mb-4">
                          <input
                            type="text"
                            className="input focus:input-primary transition-colors flex-1"
                            placeholder={t('apiKeys.namePlaceholder')}
                            value={apiKeyName}
                            maxLength={100}
                            onChange={(e) => setApiKeyName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && apiKeyName.trim()) {
                                generateApiKey({ name: apiKeyName.trim() });
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={!apiKeyName.trim() || isGeneratingKey}
                            onClick={() =>
                              generateApiKey({ name: apiKeyName.trim() })
                            }
                          >
                            {isGeneratingKey ? (
                              <Spinner size="sm" />
                            ) : (
                              <Plus className="h-4 w-4" />
                            )}
                            {t('apiKeys.generate')}
                          </button>
                        </div>

                        {newlyCreatedKey && (
                          <div className="alert alert-success mb-4 max-w-full overflow-hidden">
                            <div className="w-full min-w-0 space-y-2">
                              <p className="font-semibold text-sm leading-snug">
                                Key created, copy it now, it won&apos;t be shown
                                again!
                              </p>

                              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 min-w-0">
                                <div className="min-w-0">
                                  <code className="block w-full text-xs bg-success-content/10 rounded px-2 py-2 overflow-x-auto whitespace-nowrap select-all">
                                    {newlyCreatedKey.key}
                                  </code>
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm shrink-0"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(
                                      newlyCreatedKey.key,
                                    );
                                    setCopiedKeyId('new');
                                    setTimeout(
                                      () => setCopiedKeyId(null),
                                      2000,
                                    );
                                  }}
                                >
                                  {copiedKeyId === 'new' ? (
                                    <Check className="h-4 w-4 text-success" />
                                  ) : (
                                    <Copy className="h-4 w-4" />
                                  )}
                                </button>
                              </div>

                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  onClick={() => setNewlyCreatedKey(null)}
                                >
                                  {t('common.dismiss')}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {isLoadingApiKeys ? (
                          <div className="flex justify-center py-4">
                            <Spinner size="md" />
                          </div>
                        ) : apiKeys.length === 0 ? (
                          <p className="text-base-content/70 text-sm text-center py-4">
                            {t('apiKeys.empty')}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {apiKeys.map((key) => (
                              <div
                                key={key._id}
                                className="flex items-center gap-3 p-3 surface-muted"
                              >
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium text-sm truncate">
                                    {key.name}
                                  </p>
                                  <p className="text-xs text-base-content/70 font-mono">
                                    {key.keyPrefix}••••••••
                                  </p>
                                  <p className="text-xs text-base-content/70 mt-0.5">
                                    Created{' '}
                                    {new Date(
                                      key.createdAt,
                                    ).toLocaleDateString()}
                                    {key.lastUsedAt && (
                                      <>
                                        {' '}
                                        · Last used{' '}
                                        {new Date(
                                          key.lastUsedAt,
                                        ).toLocaleDateString()}
                                      </>
                                    )}
                                    {key.expiresAt && (
                                      <>
                                        {' '}
                                        · Expires{' '}
                                        {new Date(
                                          key.expiresAt,
                                        ).toLocaleDateString()}
                                      </>
                                    )}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm text-error hover:bg-error/10"
                                  disabled={isDeletingKey}
                                  onClick={async () => {
                                    const confirmed = await confirmDialog(
                                      t('apiKeys.revokeConfirm', {
                                        name: key.name,
                                      }),
                                      {
                                        destructive: true,
                                        confirmLabel: t('apiKeys.revoke'),
                                      },
                                    );
                                    if (confirmed) deleteApiKey(key._id);
                                  }}
                                  title={t('apiKeys.revoke')}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="divider"></div>

                      <details
                        ref={advancedOptionsRef}
                        className="collapse collapse-arrow bg-base-200 border border-base-300"
                        onToggle={handleAdvancedOptionsToggle}
                      >
                        <summary className="collapse-title font-semibold text-base-content">
                          {t('advanced.title')}
                        </summary>
                        <div className="collapse-content space-y-6 pt-2">
                          <form
                            onSubmit={handleUpdateDiscord}
                            className="space-y-4"
                          >
                            {/* The field's own legend is the heading here:
                                a separate <h3> repeated the same string. */}
                            <Field
                              label={t('advanced.discordId')}
                              className="w-full"
                            >
                              <div className="relative w-full">
                                <input
                                  type="text"
                                  className="input focus:input-primary transition-colors w-full pr-10"
                                  placeholder={t(
                                    'advanced.discordIdPlaceholder',
                                  )}
                                  value={discordId}
                                  onChange={(e) => setDiscordId(e.target.value)}
                                />
                                {discordId && (
                                  <button
                                    type="button"
                                    aria-label={t('advanced.clearDiscordId')}
                                    className="btn btn-ghost btn-xs btn-circle absolute right-2 top-1/2 -translate-y-1/2 text-base-content/70 hover:text-error"
                                    onClick={() => setDiscordId('')}
                                  >
                                    <XCircle className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                              <label className="label flex-col items-start gap-1">
                                <span className="text-base-content/70 break-all">
                                  {user?.discordId
                                    ? `Current: ${user.discordId}`
                                    : null}
                                </span>
                                <span className="text-base-content/70">
                                  {t('advanced.unlinkHint')}
                                </span>
                              </label>
                            </Field>
                            <Field
                              label={
                                <>
                                  <Lock className="h-4 w-4 text-base-content/70" />
                                  {t('account.currentPassword')}
                                </>
                              }
                              aside={t('advanced.requiredToSave')}
                              className="w-full"
                            >
                              <input
                                ref={discordPasswordRef}
                                type="password"
                                autoComplete="new-password"
                                className="input focus:input-primary transition-colors w-full"
                                placeholder={t('danger.passwordPlaceholder')}
                              />
                            </Field>
                            <div className="flex justify-end">
                              <button
                                type="submit"
                                className="btn btn-primary btn-sm"
                                disabled={
                                  isPending ||
                                  discordId === (user?.discordId || '')
                                }
                              >
                                {isPending ? (
                                  <Spinner size="sm" />
                                ) : (
                                  <>
                                    <Check className="h-4 w-4" />
                                    {t('advanced.saveDiscordId')}
                                  </>
                                )}
                              </button>
                            </div>
                          </form>

                          <div className="divider my-1"></div>

                          <div>
                            <h3 className="font-semibold mb-3 text-base-content">
                              {t('data.syncExternal')}
                            </h3>
                            <form onSubmit={handleSyncLogs}>
                              <button
                                type="submit"
                                className="btn btn-warning w-full"
                                disabled={isSyncPending}
                              >
                                {isSyncPending ? (
                                  <>
                                    <Spinner size="sm" />
                                    {t('data.syncing')}
                                  </>
                                ) : (
                                  <>
                                    <RefreshCw className="h-5 w-5" />
                                    {t('data.syncLogs')}
                                  </>
                                )}
                              </button>
                            </form>
                          </div>
                        </div>
                      </details>
                    </div>
                  </div>
                </div>

                <div className="card surface">
                  <div className="card-body">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="p-3 bg-warning/10 rounded-lg">
                        <Link2 className="h-6 w-6 text-warning" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold">{t('logs.title')}</h2>
                        <p className="text-base-content/70 text-sm">
                          {t('logs.matchSubtitle')}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="alert alert-info">
                        <Info className="stroke-current shrink-0 h-6 w-6" />
                        <div>
                          <h3 className="font-bold">{t('logs.matchMedia')}</h3>
                        </div>
                      </div>

                      <button
                        className="btn btn-warning w-full"
                        onClick={() => navigate('/matchmedia')}
                      >
                        <Link2 className="h-5 w-5" />
                        {t('logs.goToMatch')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      <dialog
        id="insert-image-modal"
        className={`modal modal-bottom sm:modal-middle ${isImageModalOpen ? 'modal-open' : ''}`}
        onClose={() => setIsImageModalOpen(false)}
      >
        <div className="modal-box space-y-4">
          <h3 className="font-bold text-lg">
            {t('markdown.insertImageTitle')}
          </h3>
          <fieldset className="fieldset">
            <legend className="fieldset-legend">
              {t('markdown.imageUrl')}
            </legend>
            <input
              type="url"
              className="input"
              placeholder={t('markdown.imageUrlPlaceholder')}
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              ref={imageUrlInputRef}
            />
          </fieldset>
          <fieldset className="fieldset">
            <legend className="fieldset-legend">{t('markdown.altText')}</legend>
            <input
              type="text"
              className="input"
              placeholder={t('markdown.imageAltPlaceholder')}
              value={imageAlt}
              onChange={(e) => setImageAlt(e.target.value)}
            />
          </fieldset>
          <div className="modal-action">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setIsImageModalOpen(false)}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (!imageUrl.trim()) {
                  toast.error(t('toast.imageUrlRequired'));
                  return;
                }
                const url = imageUrl.trim();
                const alt = imageAlt.trim() || t('markdown.snippets.imageAlt');
                aboutEditorRef.current?.insertSnippet('![', `](${url})`, alt);
                setIsImageModalOpen(false);
              }}
            >
              {t('markdown.insert')}
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop cursor-default">
          <button className="cursor-default">close</button>
        </form>
      </dialog>

      <dialog
        id="bg_color_modal"
        className="modal modal-bottom sm:modal-middle"
        onClose={handleBadgeColorModalClose}
      >
        <div className="modal-box max-w-md">
          <h3 className="font-bold text-lg mb-4">
            {t('patreon.badgeBackgroundColor')}
          </h3>

          <div className="space-y-3 mb-4">
            <button
              type="button"
              className="btn btn-outline w-full justify-start"
              onClick={() => setPendingBadgeColor('primary')}
            >
              <div className="w-6 h-6 rounded bg-primary"></div>
              <span>{t('patreon.primary')}</span>
            </button>
            <button
              type="button"
              className="btn btn-outline w-full justify-start"
              onClick={() => setPendingBadgeColor('secondary')}
            >
              <div className="w-6 h-6 rounded bg-secondary"></div>
              <span>{t('patreon.secondary')}</span>
            </button>
            <button
              type="button"
              className="btn btn-outline w-full justify-start badge-rainbow"
              style={{ justifyContent: 'flex-start' }}
              onClick={() => setPendingBadgeColor('rainbow')}
            >
              <div className="w-6 h-6 rounded badge-rainbow"></div>
              <span style={{ color: 'inherit' }}>🌈 Rainbow</span>
            </button>
          </div>

          <div className="divider">OR</div>

          <div className="flex flex-col items-center gap-3">
            <div style={{ width: '200px', height: '200px' }}>
              <Wheel
                color={badgeWheelColor}
                onChange={(color: { hex: string }) =>
                  setPendingBadgeColor(color.hex)
                }
              />
            </div>
            <input
              type="text"
              className="input input-sm w-full text-center"
              value={badgeHexInputValue}
              onChange={(e) => setPendingBadgeColor(e.target.value)}
              placeholder="#ff69b4"
              style={{
                backgroundColor: badgeInputBackgroundColor,
                color: badgeInputBackgroundColor
                  ? badgeInputTextColor
                  : undefined,
              }}
            />
          </div>

          <div className="modal-action">
            <button
              className="btn btn-sm"
              type="button"
              onClick={handleBadgeColorDone}
            >
              {t('common.done')}
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop cursor-default">
          <button className="cursor-default">close</button>
        </form>
      </dialog>

      <dialog
        id="text_color_modal"
        className="modal modal-bottom sm:modal-middle"
        onClose={handleBadgeTextModalClose}
      >
        <div className="modal-box max-w-md">
          <h3 className="font-bold text-lg mb-4">
            {t('patreon.badgeTextColor')}
          </h3>

          <div className="space-y-3 mb-4">
            <button
              type="button"
              className="btn btn-outline w-full justify-start"
              onClick={() => setPendingBadgeTextColor('primary-content')}
            >
              <div className="w-6 h-6 rounded bg-primary-content border border-base-300"></div>
              <span>{t('patreon.primaryText')}</span>
            </button>
            <button
              type="button"
              className="btn btn-outline w-full justify-start"
              onClick={() => setPendingBadgeTextColor('secondary-content')}
            >
              <div className="w-6 h-6 rounded bg-secondary-content border border-base-300"></div>
              <span>{t('patreon.secondaryText')}</span>
            </button>
          </div>

          <div className="divider">OR</div>

          <div className="flex flex-col items-center gap-3">
            <div style={{ width: '200px', height: '200px' }}>
              <Wheel
                color={badgeTextWheelColor}
                onChange={(color: { hex: string }) =>
                  setPendingBadgeTextColor(color.hex)
                }
              />
            </div>
            <input
              type="text"
              className="input input-sm w-full text-center"
              value={badgeTextHexInputValue}
              onChange={(e) => setPendingBadgeTextColor(e.target.value)}
              placeholder="#ffffff"
              style={{
                backgroundColor: badgeTextInputBackgroundColor,
                color: badgeTextInputBackgroundColor
                  ? badgeTextInputTextColor
                  : undefined,
              }}
            />
          </div>

          <div className="modal-action">
            <button
              className="btn btn-sm"
              type="button"
              onClick={handleBadgeTextDone}
            >
              {t('common.done')}
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>

      <dialog
        className="modal modal-bottom sm:modal-middle"
        open={showEmailSentModal}
        onClose={() => setShowEmailSentModal(false)}
      >
        <div className="modal-box">
          <h3 className="text-lg font-bold">
            {t('account.verificationSentTitle')}
          </h3>
          <div className="py-4">
            <p className="mb-3">
              {t('account.verificationSentBody')}{' '}
              <span className="font-semibold">{emailSentTo}</span>
            </p>
            <div className="alert alert-info">
              <Info className="h-6 w-6 shrink-0 stroke-current" />
              <span>{t('account.checkSpam')}</span>
            </div>
          </div>
          <div className="modal-action">
            <button
              className="btn btn-primary"
              onClick={() => setShowEmailSentModal(false)}
            >
              {t('account.gotIt')}
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button onClick={() => setShowEmailSentModal(false)}>close</button>
        </form>
      </dialog>

      <dialog
        id="advanced_options_info_modal"
        className="modal modal-bottom sm:modal-middle"
      >
        <div className="modal-box">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Info className="h-5 w-5 text-info" />
              <h3 className="text-lg font-bold">{t('advanced.aboutTitle')}</h3>
            </div>
            <form method="dialog">
              <button
                className="btn btn-ghost btn-sm btn-circle"
                type="submit"
                aria-label={t('common.close')}
              >
                ✕
              </button>
            </form>
          </div>

          <div className="space-y-3 text-base-content/80">
            <p>{t('advanced.manabeNote')}</p>
            <p>{t('advanced.ignoreNote')}</p>
          </div>

          <div className="modal-action">
            <form method="dialog">
              <button
                className="btn btn-ghost"
                type="submit"
                onClick={closeAdvancedOptions}
              >
                {t('advanced.decline')}
              </button>
            </form>
            <form method="dialog">
              <button className="btn btn-primary" type="submit">
                {t('advanced.confirm')}
              </button>
            </form>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop cursor-default">
          <button className="cursor-default">close</button>
        </form>
      </dialog>

      <dialog
        id="other_csv_help_modal"
        className="modal modal-bottom sm:modal-middle"
      >
        <div className="modal-box">
          <h3 className="text-lg font-bold mb-4">{t('csvHelp.title')}</h3>
          <p className="text-base-content/70 mb-4">{t('csvHelp.headerNote')}</p>
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>{t('csvHelp.field')}</th>
                  <th>{t('csvHelp.required')}</th>
                  <th>{t('csvHelp.description')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <code className="badge badge-neutral badge-sm">date</code>
                  </td>
                  <td>
                    <span className="text-error font-semibold">
                      {t('csvHelp.yes')}
                    </span>
                  </td>
                  <td>
                    Date of the log (e.g.{' '}
                    <code className="text-xs">2025-01-15</code>)
                  </td>
                </tr>
                <tr>
                  <td>
                    <code className="badge badge-neutral badge-sm">type</code>
                  </td>
                  <td>
                    <span className="text-error font-semibold">
                      {t('csvHelp.yes')}
                    </span>
                  </td>
                  <td>
                    Log type:{' '}
                    <code className="text-xs">
                      reading, anime, vn, video, manga, audio, movie, other, tv
                      show
                    </code>
                  </td>
                </tr>
                <tr>
                  <td>
                    <code className="badge badge-neutral badge-sm">
                      mediaId
                    </code>
                  </td>
                  <td>{t('csvHelp.no')}</td>
                  <td>{t('csvHelp.mediaId')}</td>
                </tr>
                <tr>
                  <td>
                    <code className="badge badge-neutral badge-sm">time</code>
                  </td>
                  <td>{t('csvHelp.no')}</td>
                  <td>{t('csvHelp.time')}</td>
                </tr>
                <tr>
                  <td>
                    <code className="badge badge-neutral badge-sm">
                      characters
                    </code>
                  </td>
                  <td>{t('csvHelp.no')}</td>
                  <td>{t('csvHelp.chars')}</td>
                </tr>
                <tr>
                  <td>
                    <code className="badge badge-neutral badge-sm">
                      episodes
                    </code>
                  </td>
                  <td>{t('csvHelp.no')}</td>
                  <td>{t('csvHelp.episodes')}</td>
                </tr>
                <tr>
                  <td>
                    <code className="badge badge-neutral badge-sm">pages</code>
                  </td>
                  <td>{t('csvHelp.no')}</td>
                  <td>{t('csvHelp.pages')}</td>
                </tr>
                <tr>
                  <td>
                    <code className="badge badge-neutral badge-sm">
                      description
                    </code>
                  </td>
                  <td>{t('csvHelp.no')}</td>
                  <td>{t('csvHelp.descriptionField')}</td>
                </tr>
                <tr>
                  <td>
                    <code className="badge badge-neutral badge-sm">tags</code>
                  </td>
                  <td>{t('csvHelp.no')}</td>
                  <td>
                    <Trans
                      i18nKey="csvHelp.tags"
                      ns="settings"
                      components={{ code: <code className="text-xs" /> }}
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mt-4 p-3 surface-muted">
            <p className="text-sm font-semibold mb-1">{t('csvHelp.example')}</p>
            <code className="text-xs block whitespace-pre-wrap text-base-content/80">
              {`date,type,mediaId,time,characters,episodes,pages,description,tags\n2025-01-15,reading,,60,5000,,,My Novel,novels;fiction\n2025-01-16,anime,21,24,,2,,Anime Title,`}
            </code>
          </div>
          <div className="modal-action">
            <form method="dialog">
              <button className="btn btn-primary">{t('account.gotIt')}</button>
            </form>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>

      <dialog
        id="kechimochi_csv_help_modal"
        className="modal modal-bottom sm:modal-middle"
      >
        <div className="modal-box">
          <h3 className="text-lg font-bold mb-4">
            {t('csvHelp.kechimochiTitle')}
          </h3>
          <div role="alert" className="alert alert-info alert-soft mb-4">
            <span>{t('csvHelp.kechimochiHint')}</span>
          </div>
          <div role="alert" className="alert alert-warning alert-soft mb-4">
            <span>{t('csvHelp.kechimochiOnlyActivity')}</span>
          </div>
          <div className="mt-3 p-3 surface-muted">
            <p className="text-sm font-semibold mb-2">
              {t('csvHelp.importedAsOther')}
            </p>
            <ul className="list-disc pl-5 text-sm text-base-content/80 space-y-1">
              <li>{t('csvHelp.noneOrUnknown')}</li>
              <li>{t('csvHelp.unrecognized')}</li>
            </ul>
          </div>
          <div className="mt-3 p-3 surface-muted">
            <p className="text-sm font-semibold mb-2">{t('csvHelp.notes')}</p>
            <ul className="list-disc pl-5 text-sm text-base-content/80 space-y-1">
              <li>{t('csvHelp.kechimochiWatching')}</li>
              <li>{t('csvHelp.readingListening')}</li>
            </ul>
          </div>
          <div className="modal-action">
            <form method="dialog">
              <button className="btn btn-primary">{t('account.gotIt')}</button>
            </form>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop cursor-default">
          <button className="cursor-default">close</button>
        </form>
      </dialog>
    </div>
  );
}

// ─── Profile Layout Editor ───────────────────────────────────────────────────
// Reorder + show/hide the widgets in the left column of your profile page.

type SortableWidgetRowProps = {
  id: string;
  label: string;
  description?: string;
  visible: boolean;
  ownerOnly?: boolean;
  onToggle: () => void;
};

function SortableWidgetRow({
  id,
  label,
  description,
  visible,
  ownerOnly,
  onToggle,
}: SortableWidgetRowProps) {
  const { t } = useTranslation('settings');
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 10 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-3 rounded-lg border border-base-300 bg-base-100 p-3 ${
        !visible ? 'opacity-60' : ''
      }`}
    >
      <button
        type="button"
        className="cursor-grab touch-none text-base-content/70 hover:text-base-content/70 active:cursor-grabbing"
        aria-label={t('layout.dragToReorder')}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{label}</span>
          {ownerOnly && (
            <span className="badge badge-ghost badge-xs shrink-0">
              {t('layout.onlyYou')}
            </span>
          )}
        </div>
        {description && (
          <p className="truncate text-xs text-base-content/70">{description}</p>
        )}
      </div>
      <button
        type="button"
        onClick={onToggle}
        className="btn btn-ghost btn-sm btn-square"
        title={visible ? t('profileWidgets.hide') : t('profileWidgets.show')}
        aria-label={
          visible ? t('profileWidgets.hide') : t('profileWidgets.show')
        }
      >
        {visible ? (
          <Eye className="h-4 w-4" />
        ) : (
          <EyeOff className="h-4 w-4 text-base-content/70" />
        )}
      </button>
    </div>
  );
}

function ProfileLayoutEditor() {
  const { t } = useTranslation('settings');
  const tSettings = t;
  const { user, setUser } = useUserDataStore();
  const queryClient = useQueryClient();
  const [layout, setLayout] = useState<ProfileWidgetLayout[]>(() =>
    resolveProfileLayout(user?.settings?.profileLayout),
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const { mutate: save, isPending } = useMutation({
    mutationFn: updateProfileLayoutFn,
    onSuccess: (data) => {
      if (user) {
        setUser({
          ...user,
          settings: {
            ...user.settings,
            profileLayout: data.profileLayout,
          },
        } as ILoginResponse);
      }
      void queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] === 'user',
      });
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        toast.error(
          t('toast.layoutSaveFailedDetail', {
            message: error.response?.data?.message ?? '',
          }),
        );
      } else {
        toast.error(t('toast.layoutSaveFailed'));
      }
    },
  });

  const persist = (next: ProfileWidgetLayout[]) => {
    setLayout(next);
    save(next);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = layout.findIndex((w) => w.id === active.id);
    const newIndex = layout.findIndex((w) => w.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    persist(arrayMove(layout, oldIndex, newIndex));
  };

  const toggleVisibility = (id: string) => {
    persist(
      layout.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)),
    );
  };

  const resetDefault = () => {
    persist(PROFILE_WIDGETS.map((w) => ({ id: w.id, visible: true })));
  };

  return (
    <div className="card surface">
      <div className="card-body">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-primary/10 p-3">
              <LayoutList className="h-6 w-6 text-primary" />
            </div>
            <div>
              <h2 className="text-2xl font-bold">{t('layout.title')}</h2>
              <p className="text-base-content/70">{t('layout.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetDefault}
            className="btn btn-ghost btn-sm gap-1"
            disabled={isPending}
            title={t('layout.resetTitle')}
          >
            <RotateCcw className="h-4 w-4" />
            {t('common.reset')}
          </button>
        </div>

        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={layout.map((w) => w.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="flex flex-col gap-2">
              {layout.map((w) => {
                const meta = PROFILE_WIDGET_META[w.id];
                if (!meta) return null;
                return (
                  <SortableWidgetRow
                    key={w.id}
                    id={w.id}
                    label={tSettings(meta.labelKey)}
                    description={
                      meta.descriptionKey && tSettings(meta.descriptionKey)
                    }
                    visible={w.visible}
                    ownerOnly={meta.ownerOnly}
                    onToggle={() => toggleVisibility(w.id)}
                  />
                );
              })}
            </div>
          </SortableContext>
        </DndContext>

        <p className="mt-3 text-xs text-base-content/70">
          {t('layout.autosaveNote')}
        </p>
      </div>
    </div>
  );
}

interface IAnilistExclusionPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** AniList ids already excluded, hidden from results. */
  existingIds: Set<number>;
  /** Called with the chosen show's display data. */
  onSelect: (media: IAnilistMediaExclusion) => void;
}

function AnilistExclusionPickerModal({
  isOpen,
  onClose,
  existingIds,
  onSelect,
}: IAnilistExclusionPickerModalProps) {
  const { t } = useTranslation('settings');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<IMediaDocument[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const debouncedQuery = useDebounce(query, 300);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setResults([]);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!debouncedQuery.trim() || debouncedQuery.trim().length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      setIsSearching(true);
      try {
        const found = await searchAnilist(debouncedQuery, 'ANIME', 1, 10);
        if (controller.signal.aborted) return;
        setResults(found);
      } catch {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    })();
    return () => controller.abort();
  }, [debouncedQuery]);

  if (!isOpen) return null;

  const hasQuery = debouncedQuery.trim().length >= 2;
  const visibleResults = results.filter(
    (m) => !existingIds.has(Number(m.contentId)),
  );

  return (
    <dialog
      className="modal modal-bottom sm:modal-middle modal-open"
      onClick={onClose}
    >
      <div
        className="modal-box max-w-2xl p-0 overflow-hidden border border-base-300"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-base-content/10">
          <Search className="w-5 h-5 text-base-content/70 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            className="flex-1 bg-transparent outline-none text-base placeholder:text-base-content/30"
            placeholder={t('anilist.exclusionSearchPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {isSearching && (
            <Spinner size="sm" className="text-primary" />
          )}
          <button className="btn btn-ghost btn-sm btn-circle" onClick={onClose}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[28rem] overflow-y-auto overscroll-contain">
          {!hasQuery && (
            <div className="px-4 py-16 text-center text-base-content/70">
              <Search className="w-8 h-8 mx-auto mb-3 opacity-30" />
              <p className="text-sm">{t('anilist.exclusionSearchHint')}</p>
            </div>
          )}

          {hasQuery && !isSearching && visibleResults.length === 0 && (
            <div className="px-4 py-16 text-center text-base-content/70">
              <p className="text-sm">
                {t('anilist.excludedNoResults')} &ldquo;{debouncedQuery}&rdquo;
              </p>
            </div>
          )}

          {visibleResults.length > 0 && (
            <div className="divide-y divide-base-content/5">
              {visibleResults.map((media) => (
                <button
                  key={media.contentId}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer transition-all duration-200 hover:bg-base-content/5"
                  onClick={() => {
                    onSelect({
                      anilistId: Number(media.contentId),
                      title:
                        media.title.contentTitleNative ||
                        media.title.contentTitleRomaji ||
                        media.title.contentTitleEnglish ||
                        '',
                      image: media.contentImage ?? media.coverImage,
                    });
                  }}
                >
                  <div className="w-9 h-12 rounded-md overflow-hidden flex-shrink-0 ring-1 ring-base-content/10">
                    {media.contentImage ? (
                      <img
                        src={media.contentImage}
                        alt={media.title.contentTitleNative}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex items-center justify-center w-full h-full bg-base-300">
                        <Film className="w-4 h-4 opacity-50" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm truncate leading-tight">
                      {media.title.contentTitleNative ||
                        media.title.contentTitleEnglish ||
                        media.title.contentTitleRomaji}
                    </p>
                    {media.title.contentTitleEnglish &&
                      media.title.contentTitleNative && (
                        <p className="text-xs text-base-content/70 truncate mt-0.5">
                          {media.title.contentTitleEnglish}
                        </p>
                      )}
                  </div>
                  <Plus className="w-4 h-4 text-base-content/70 flex-shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button onClick={onClose}>close</button>
      </form>
    </dialog>
  );
}

export default SettingsScreen;
