import Spinner from '../components/ui/Spinner';
import OfflineImage from '../components/OfflineImage';
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from 'react';
import Field from '../components/ui/Field';
import { MentionButton } from '../components/mentions/MentionPicker';
import DatePickerInput from '../components/ui/DatePickerInput';
import { formatDateValue, parseDateValue } from '../utils/dateInput';
import {
  ICreateLog,
  ILog,
  ILoginResponse,
  IMediaDocument,
  youtubeChannelInfo,
} from '../types';
import {
  calculateXpScenarioFn,
  createLogFn,
  getMediaFn,
  getUserFn,
  getUserLogsFn,
  searchYouTubePlaylistFn,
  IPlaylistResult,
} from '../api/trackerApi';
import { toast } from 'react-toastify';
import { AxiosError } from 'axios';
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useDebounce } from '../hooks/useDebounce';
import { MEDIA_TYPE_CLASSES } from '../constants/mediaColors';
import VnRoutePicker from '../components/vn/VnRoutePicker';
import {
  NO_VN_ROUTE,
  isVndbMediaId,
  resolveVnRouteChoice,
  type VnRouteChoice,
} from '../utils/vnRoutes';
import { getApiErrorMessage } from '../utils/apiError';
import useSearch from '../hooks/useSearch';
import { useUserDataStore } from '../store/userData';
import { validateLogData } from '../utils/validation';
import { invalidateLogScreenQueries } from '../utils/logQueryInvalidation.js';
import MediaStats from '../components/MediaStats';
import TagSelector from '../components/TagSelector';
import {
  CircleCheck,
  CircleX,
  Clapperboard,
  Clock,
  Info,
  Pencil,
  Plus,
  Search,
  StickyNote,
  Tag,
  Trash2,
} from 'lucide-react';
import PlaylistSelectorModal, {
  PlaylistVideoWithOverride,
} from '../components/PlaylistSelectorModal';
import type { ValidationKey } from '../utils/validation';
import { useValidationText } from '../hooks/useValidationText';
import { useTranslation } from 'react-i18next';
import { LOG_TYPE_OPTIONS } from '../utils/logTypes';
import { useTimezone } from '../hooks/useTimezone';
import { pickedDayToUtc } from '../utils/timezone';
import LogPrivacyToggle from '../components/LogPrivacyToggle';
import { useNavigate } from 'react-router-dom';
import { isMobileApp } from '../utils/nativeRuntime';
import { useNativeUnsavedChanges } from '../native/NativeDirtyContext';
import UnsavedChangesGuard from '../components/UnsavedChangesGuard';

interface logDataType {
  type: ILog['type'] | null;
  titleNative: string;
  titleRomaji: string;
  titleEnglish: string;
  description: string;
  mediaDescription: {
    description: string;
    language: 'eng' | 'jpn' | 'spa';
  }[];
  mediaName: string;
  mediaId: string;
  episodes: number;
  duration: number;
  customDuration?: number;
  synonyms: string[];
  isAdult: boolean;
  isAdultImage?: boolean;
  watchedEpisodes: number;
  time: number;
  chars: number;
  readChars: number;
  logVolume: number | undefined;
  pages: number;
  readPages: number;
  chapters: undefined | number;
  volumes: undefined | number;
  pageCount?: number;
  authors?: string[];
  publishedDate?: string;
  hours: number;
  minutes: number;
  showTime: boolean;
  showChars: boolean;
  img: undefined | string;
  cover: undefined | string;
  private: boolean;
  unknownDate: boolean;
  date: Date | undefined;
  runtime?: number;
  youtubeChannelInfo: youtubeChannelInfo | null;
}

const createInitialLogState = (
  type: ILog['type'] | null = null
): logDataType => ({
  type,
  titleNative: '',
  titleRomaji: '',
  titleEnglish: '',
  description: '',
  mediaDescription: [
    {
      description: '',
      language: 'eng',
    },
  ],
  mediaName: '',
  mediaId: '',
  episodes: 0,
  duration: 0,
  customDuration: undefined,
  synonyms: [],
  isAdult: false,
  isAdultImage: false,
  watchedEpisodes: 0,
  time: 0,
  chars: 0,
  readChars: 0,
  logVolume: undefined,
  pages: 0,
  readPages: 0,
  chapters: undefined,
  volumes: undefined,
  pageCount: undefined,
  authors: undefined,
  publishedDate: undefined,
  hours: 0,
  minutes: 0,
  showTime: false,
  showChars: false,
  img: undefined,
  cover: undefined,
  private: false,
  unknownDate: false,
  date: undefined,
  runtime: undefined,
  youtubeChannelInfo: null,
});

// Date, privacy, and tags are shared form settings. They apply to every
// queued video at submit time.
interface QueuedVideo {
  key: number;
  data: logDataType;
}

const getVideoMinutes = (data: logDataType) => data.hours * 60 + data.minutes;

const LAST_LOGGED_VOLUME_KEY_PREFIX = 'nt_last_logged_volume';

const getLastLoggedVolumeKey = (type: 'manga' | 'light-novel', mediaId: string) =>
  `${LAST_LOGGED_VOLUME_KEY_PREFIX}:${type}:${mediaId}`;

const readLastLoggedVolume = (
  type: 'manga' | 'light-novel',
  mediaId: string
): number | undefined => {
  const stored = localStorage.getItem(getLastLoggedVolumeKey(type, mediaId));
  if (!stored) return undefined;
  const parsed = Number(stored);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.floor(parsed);
};

const writeLastLoggedVolume = (
  type: 'manga' | 'light-novel',
  mediaId: string,
  volume: number
) => {
  if (!Number.isFinite(volume) || volume <= 0) return;
  localStorage.setItem(
    getLastLoggedVolumeKey(type, mediaId),
    String(Math.floor(volume))
  );
};

const parseVolumeNumberFromTitle = (
  title: string | null | undefined
): number | null => {
  if (!title) return null;
  const match = title.match(/(\d+)/);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const getDeckForVolume = (
  subDecks:
    | Array<{
        originalTitle: string;
        romajiTitle: string | null;
        englishTitle: string | null;
        characterCount: number;
      }>
    | undefined,
  volume: number
) => {
  const decks = subDecks ?? [];
  const byTitle = decks.find((deck) => {
    const candidates = [
      deck.originalTitle,
      deck.romajiTitle,
      deck.englishTitle,
    ];
    return candidates.some(
      (candidate) => parseVolumeNumberFromTitle(candidate) === volume
    );
  });

  if (byTitle) return byTitle;
  return decks[volume - 1];
};

function LogScreen() {
  const { t, i18n } = useTranslation(['logs', 'common']);
  const { t: tCommon } = useTranslation('common');
  const vt = useValidationText();
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  // Keep the route choice with its VN, so a change of media clears it.
  const [vnRouteState, setVnRouteState] = useState<{
    mediaId: string;
    choice: VnRouteChoice;
  }>({ mediaId: '', choice: NO_VN_ROUTE });
  const [logData, setLogData] = useState<logDataType>(() =>
    createInitialLogState()
  );
  const [dateInput, setDateInput] = useState('');
  const navigate = useNavigate();
  const [nativeDirty, setNativeDirty] = useState(false);
  const [isSuggestionsOpen, setIsSuggestionsOpen] = useState(false);
  const [isAdvancedOptions, setIsAdvancedOptions] = useState<boolean>(false);
  const [showNotes, setShowNotes] = useState(false);
  const [showTags, setShowTags] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [videoQueue, setVideoQueue] = useState<QueuedVideo[]>([]);
  // Position of the form video between the saved videos.
  const [activeVideoIndex, setActiveVideoIndex] = useState(0);
  const videoQueueKeyRef = useRef(0);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const hasDraft = nativeDirty || Boolean(
    logData.mediaId || logData.mediaName || logData.hours || logData.minutes ||
    logData.watchedEpisodes || logData.readChars || logData.readPages || selectedTags.length ||
    videoQueue.length
  );
  const clearNativeDirty = useNativeUnsavedChanges(hasDraft);
  const [errors, setErrors] = useState<Record<string, ValidationKey>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const parsedDateInput = parseDateValue(dateInput);
  const isDateInputInvalid =
    !logData.unknownDate &&
    dateInput !== '' &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput) ||
      !parsedDateInput ||
      parsedDateInput > new Date());

  // ── Playlist state ────────────────────────────────────────────────────────
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [isFetchingPlaylist, setIsFetchingPlaylist] = useState(false);
  const [playlistResult, setPlaylistResult] = useState<IPlaylistResult | null>(
    null
  );
  const [isBatchLogging, setIsBatchLogging] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  // ─────────────────────────────────────────────────────────────────────────

  const suggestionRef = useRef<HTMLDivElement>(null);
  const pendingVolumeRef = useRef<{
    type: ILog['type'] | null;
    mediaId?: string;
    volume?: number;
  } | null>(null);
  const { user, setUser } = useUserDataStore();
  const { timezone } = useTimezone();

  const resolveNextRememberedVolume = async (
    type: 'manga' | 'light-novel',
    mediaId: string,
    submittedVolume: number
  ): Promise<number> => {
    if (!user?.username) return submittedVolume;

    try {
      const [mediaData, userLogs] = await Promise.all([
        getMediaFn(mediaId, type, user.username),
        getUserLogsFn(user.username, {
          mediaId,
          type,
          limit: 0,
          page: 1,
        }),
      ]);

      const logsArray = Array.isArray(userLogs) ? userLogs : [];
      const subDecks = mediaData?.jiten?.subDecks;
      const currentDeck = getDeckForVolume(subDecks, submittedVolume);
      const currentVolumeCharCount = currentDeck?.characterCount ?? 0;

      if (currentVolumeCharCount <= 0) return submittedVolume;

      const currentVolumeCharsRead = logsArray
        .filter((log) => log.volume === submittedVolume)
        .reduce((acc, log) => acc + (log.chars ?? 0), 0);

      if (currentVolumeCharsRead < currentVolumeCharCount) {
        return submittedVolume;
      }

      const totalVolumes =
        mediaData?.volumes ?? mediaData?.jiten?.subDecks?.length ?? 0;
      const canAdvance = totalVolumes > 0 && submittedVolume < totalVolumes;
      return canAdvance ? submittedVolume + 1 : submittedVolume;
    } catch {
      return submittedVolume;
    }
  };
  // ── Playlist helpers ────────────────────────────────────────────────────────
  // queryClient is declared here so handlePlaylistConfirm can reference it
  const queryClient = useQueryClient();

  const detectPlaylistUrl = useCallback((value: string): string | null => {
    try {
      const parsed = new URL(
        value.startsWith('http://') || value.startsWith('https://')
          ? value
          : `https://${value}`
      );
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const isYouTubeHost = host.endsWith('youtube.com') || host === 'youtu.be';
      if (!isYouTubeHost) return null;
      const list = parsed.searchParams.get('list');
      if (list && list.length > 2) return value; // return original URL
    } catch {
      /* not a URL */
    }
    return null;
  }, []);

  const handlePlaylistPaste = useCallback(
    async (url: string) => {
      setPlaylistResult(null);
      setPlaylistModalOpen(true);
      setIsFetchingPlaylist(true);
      try {
        const result = await searchYouTubePlaylistFn(url);
        setPlaylistResult(result);
      } catch (err) {
        toast.error(
          err instanceof AxiosError
            ? (err.response?.data?.message ?? t('toast.playlistLoadFailed'))
            : t('toast.playlistLoadFailed')
        );
        setPlaylistModalOpen(false);
      } finally {
        setIsFetchingPlaylist(false);
      }
    },
    [t]
  );

  const handlePlaylistConfirm = useCallback(
    async (selected: PlaylistVideoWithOverride[]) => {
      if (!selected.length) return;
      setIsBatchLogging(true);
      setBatchProgress({ current: 0, total: selected.length });
      const playlistBatchId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `playlist-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const playlistBatchTitle =
        playlistResult?.playlistTitle ?? 'YouTube playlist';

      let loggedCount = 0;
      for (const { playlistVideo, override } of selected) {
        const { video, channel } = playlistVideo;
        const totalMinutes = override.durationMinutes;
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;

        try {
          await createLogFn({
            type: 'video',
            description: override.description || '',
            playlistBatchId,
            playlistBatchTitle,
            mediaId: channel.contentId,
            mediaData: {
              contentId: channel.contentId,
              contentTitleNative: channel.title.contentTitleNative,
              contentTitleEnglish:
                channel.title.contentTitleEnglish ??
                channel.title.contentTitleNative,
              contentImage: channel.contentImage ?? null,
              coverImage: channel.contentImage ?? null,
              description: undefined,
              isAdult: false,
            },
            time: hours * 60 + minutes || undefined,
            date:
              override.unknownDate || !override.date
                ? undefined
                : pickedDayToUtc(override.date, timezone),
            unknownDate: override.unknownDate,
            private: logData.private,
            isAdult: false,
          } as ICreateLog);
          loggedCount++;
        } catch (err) {
          console.error(
            'Playlist batch log error for video',
            video.contentId,
            err
          );
        }

        setBatchProgress((prev) =>
          prev ? { ...prev, current: prev.current + 1 } : null
        );
      }

      setIsBatchLogging(false);
      setBatchProgress(null);
      setPlaylistModalOpen(false);
      setPlaylistResult(null);

      void queryClient.invalidateQueries({
        predicate: (q) =>
          ['logs', user?.username, 'user', 'recentLogs', 'dailyGoals'].includes(
            q.queryKey[0] as string
          ),
      });
      void queryClient.invalidateQueries({ queryKey: ['dailyGoals'] });
      invalidateLogScreenQueries(queryClient, 'video', user?.username);

      toast.success(
        t('toast.playlistLogged', {
          count: selected.length,
          logged: loggedCount,
        })
      );
    },
    [
      queryClient,
      user?.username,
      playlistResult?.playlistTitle,
      t,
      timezone,
      logData.private,
    ]
  );

  // ── End playlist helpers ────────────────────────────────────────────────────

  // Refresh the stored user so the rest of the UI (header, profile)
  // reflects the new stats. The celebration overlay itself is driven
  // globally from the createLog response (see LogCelebrationHost).
  const refreshStoredUser = async () => {
    if (!user?.username) return;
    try {
      const updatedUser = await getUserFn(user.username);

      const loginResponse: ILoginResponse = {
        _id: updatedUser._id || user._id,
        username: updatedUser.username || user.username,
        email: updatedUser.email ?? user.email,
        verified: updatedUser.verified ?? user.verified,
        stats: updatedUser.stats || user.stats,
        avatar: updatedUser.avatar ?? user.avatar,
        banner: updatedUser.banner ?? user.banner,
        titles: updatedUser.titles || user.titles,
        roles: updatedUser.roles || user.roles,
        discordId: updatedUser.discordId ?? '',
        patreon: updatedUser.patreon ?? user.patreon,
        settings: updatedUser.settings ?? user.settings,
        about: updatedUser.about ?? user.about,
      };
      setUser(loginResponse);
    } catch (e) {
      console.error('Error fetching user data:', e);
    }
  };

  // ── Video queue helpers ─────────────────────────────────────────────────────
  const createVideoEntry = (data: logDataType): QueuedVideo => ({
    key: ++videoQueueKeyRef.current,
    data,
  });

  const isCurrentVideoEmpty =
    !logData.mediaName.trim() && !logData.hours && !logData.minutes;

  // Return the full list in display order, with the video in the form at
  // its position. Return null when the form video is not valid.
  const collectVideoEntries = (): QueuedVideo[] | null => {
    if (isCurrentVideoEmpty) return videoQueue;
    if (!validateCurrentVideo()) return null;
    const entries = [...videoQueue];
    entries.splice(activeVideoIndex, 0, createVideoEntry(logData));
    return entries;
  };

  const loadVideoIntoForm = (data: logDataType) => {
    setLogData((prev) => ({
      ...data,
      private: prev.private,
      unknownDate: prev.unknownDate,
      date: prev.date,
    }));
    setTouched({});
    setErrors({});
  };

  const validateCurrentVideo = () => {
    const videoTouched = { mediaName: true, hours: true, minutes: true };
    setTouched((prev) => ({ ...prev, ...videoTouched }));
    const validation = validateLogData(
      {
        type: logData.type,
        mediaName: logData.mediaName,
        watchedEpisodes: logData.watchedEpisodes,
        hours: logData.hours,
        minutes: logData.minutes,
        readChars: logData.readChars,
        readPages: logData.readPages,
      },
      videoTouched
    );
    setErrors(validation.errors);
    return validation.isValid && !!logData.mediaName.trim();
  };

  const handleAddVideo = () => {
    if (isCurrentVideoEmpty) {
      mediaInputRef.current?.focus();
      return;
    }
    const entries = collectVideoEntries();
    if (!entries) {
      toast.error(t('toast.fixValidation'));
      return;
    }
    setVideoQueue(entries);
    setActiveVideoIndex(entries.length);
    loadVideoIntoForm(createInitialLogState('video'));
    mediaInputRef.current?.focus();
  };

  const handleEditVideo = (key: number) => {
    const entries = collectVideoEntries();
    if (!entries) {
      toast.error(t('toast.fixValidation'));
      return;
    }
    const index = entries.findIndex((entry) => entry.key === key);
    if (index < 0) return;
    setVideoQueue(entries.filter((entry) => entry.key !== key));
    setActiveVideoIndex(index);
    loadVideoIntoForm(entries[index].data);
    mediaInputRef.current?.focus();
  };

  const removeQueuedVideo = (key: number) => {
    const index = videoQueue.findIndex((entry) => entry.key === key);
    if (index < 0) return;
    setVideoQueue((prev) => prev.filter((entry) => entry.key !== key));
    if (index < activeVideoIndex) setActiveVideoIndex((prev) => prev - 1);
  };

  const clearCurrentVideo = () => {
    loadVideoIntoForm(createInitialLogState('video'));
  };

  const submitVideoQueue = async (entries: QueuedVideo[]) => {
    if (!entries.length) return;
    setIsBatchLogging(true);
    setBatchProgress({ current: 0, total: entries.length });

    const date =
      logData.unknownDate || !logData.date
        ? undefined
        : pickedDayToUtc(logData.date, timezone);
    const failed: QueuedVideo[] = [];

    for (const entry of entries) {
      const { data } = entry;
      try {
        await createLogFn({
          type: 'video',
          mediaId: data.mediaId,
          description:
            data.description || (data.mediaId ? '' : data.mediaName),
          mediaTitle: data.mediaId ? undefined : data.mediaName.trim(),
          episodes: data.watchedEpisodes,
          time: getVideoMinutes(data) || undefined,
          date,
          unknownDate: logData.unknownDate,
          private: logData.private,
          tags: selectedTags.length > 0 ? selectedTags : undefined,
        } as ICreateLog);
      } catch (err) {
        console.error('Video queue log error for', data.mediaName, err);
        failed.push(entry);
      }
      setBatchProgress((prev) =>
        prev ? { ...prev, current: prev.current + 1 } : null
      );
    }

    setIsBatchLogging(false);
    setBatchProgress(null);
    // Keep failed videos in the list so the user can retry them.
    setVideoQueue(failed);
    setActiveVideoIndex(failed.length);

    const loggedCount = entries.length - failed.length;
    if (loggedCount === 0) {
      toast.error(tCommon('errors.generic'));
      return;
    }

    setLogData(createInitialLogState('video'));
    setDateInput('');
    setSelectedTags([]);
    setTouched({});
    setErrors({});

    void queryClient.invalidateQueries({
      predicate: (query) =>
        ['logs', user?.username, 'user', 'recentLogs'].includes(
          query.queryKey[0] as string
        ),
    });
    void queryClient.invalidateQueries({ queryKey: ['dailyGoals'] });
    invalidateLogScreenQueries(queryClient, 'video', user?.username);

    const message = t('toast.videosLogged', {
      count: entries.length,
      logged: loggedCount,
    });
    if (failed.length) {
      toast.warning(message);
    } else {
      toast.success(message);
      clearNativeDirty();
      setNativeDirty(false);
    }

    await refreshStoredUser();
    if (!failed.length && isMobileApp()) navigate('/records', { replace: true });
  };
  // ── End video queue helpers ─────────────────────────────────────────────────

  const {
    data: searchResult,
    error: searchError,
    isLoading: isSearching,
  } = useSearch(
    logData.type ?? '', // Always pass the type
    logData.mediaName, // Always pass the search term
    undefined,
    1,
    5
  );
  const { mutate: createLog, isPending: isLogCreating } = useMutation({
    mutationFn: createLogFn,
    onSuccess: async () => {
      clearNativeDirty();
      setNativeDirty(false);
      const pendingVolume = pendingVolumeRef.current;
      if (
        pendingVolume?.mediaId &&
        pendingVolume?.volume &&
        pendingVolume.volume > 0 &&
        (pendingVolume.type === 'manga' || pendingVolume.type === 'light-novel')
      ) {
        const nextRememberedVolume = await resolveNextRememberedVolume(
          pendingVolume.type,
          pendingVolume.mediaId,
          pendingVolume.volume
        );

        writeLastLoggedVolume(
          pendingVolume.type,
          pendingVolume.mediaId,
          nextRememberedVolume
        );
      }
      pendingVolumeRef.current = null;

      const currentType = logData.type;
      setLogData({
        type: currentType,
        titleNative: '',
        titleRomaji: '',
        titleEnglish: '',
        description: '',
        mediaDescription: [
          {
            description: '',
            language: 'eng',
          },
        ],
        mediaName: '',
        mediaId: '',
        episodes: 0,
        duration: 0,
        customDuration: undefined,
        synonyms: [],
        isAdult: false,
        watchedEpisodes: 0,
        time: 0,
        chars: 0,
        readChars: 0,
        logVolume: undefined,
        pages: 0,
        readPages: 0,
        chapters: undefined,
        volumes: undefined,
        hours: 0,
        minutes: 0,
        showTime: false,
        showChars: false,
        img: undefined,
        cover: undefined,
        private: false,
        unknownDate: false,
        date: undefined,
        youtubeChannelInfo: null,
      });
      setDateInput('');
      setSelectedTags([]);
      setTouched({});
      void queryClient.invalidateQueries({
        predicate: (query) =>
          ['logs', user?.username, 'user', 'recentLogs'].includes(
            query.queryKey[0] as string
          ),
      });
      void queryClient.invalidateQueries({ queryKey: ['dailyGoals'] });
      void queryClient.invalidateQueries({ queryKey: ['vnRoutes'] });
      setVnRouteState({ mediaId: '', choice: NO_VN_ROUTE });
      invalidateLogScreenQueries(queryClient, currentType, user?.username);

      await refreshStoredUser();
      if (isMobileApp()) navigate('/records', { replace: true });
    },
    onError: (error) => {
      const errorMessage =
        error instanceof AxiosError
          ? error.response?.data.message
          : tCommon('errors.generic');
      toast.error(errorMessage);
    },
  });

  // Real-time validation with touched state
  useEffect(() => {
    const validation = validateLogData(
      {
        type: logData.type,
        mediaName: logData.mediaName,
        watchedEpisodes: logData.watchedEpisodes,
        hours: logData.hours,
        minutes: logData.minutes,
        readChars: logData.readChars,
        readPages: logData.readPages,
      },
      touched
    );

    setErrors(validation.errors);
  }, [logData, touched]);

  const handleInputChange = (
    field: keyof typeof logData,
    value:
      | string
      | number
      | null
      | Date
      | boolean
      | string[]
      | undefined
      | youtubeChannelInfo
      | IMediaDocument['description']
  ) => {
    setLogData((prev) => ({ ...prev, [field]: value }));
  };

  function preventNegativeValues(e: React.InputEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    if (input.valueAsNumber < 0) input.value = '0';
  }

  // Enhanced field change handler with proper types
  const handleFieldChange = (
    field: keyof logDataType,
    value: string | number | boolean | Date | null | undefined
  ) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    handleInputChange(field, value);
  };

  const handleSuggestionClick = (
    group: IMediaDocument & { __youtubeChannelInfo?: youtubeChannelInfo }
  ) => {
    // Handle YouTube video selection
    if (logData.type === 'video' && group.__youtubeChannelInfo) {
      // Set video title as the media name without filling the optional notes.
      handleInputChange('mediaName', group.title.contentTitleNative);
      handleInputChange('titleNative', group.title.contentTitleNative);
      handleInputChange('titleEnglish', group.title.contentTitleEnglish);

      // Use channel ID as the mediaId (for grouping videos by channel)
      handleInputChange('mediaId', group.__youtubeChannelInfo.channelId);
      handleInputChange('img', group.contentImage);
      handleInputChange('cover', group.__youtubeChannelInfo.channelImage);

      // Store channel info for media creation
      handleInputChange('youtubeChannelInfo', {
        channelId: group.__youtubeChannelInfo.channelId,
        channelTitle: group.__youtubeChannelInfo.channelTitle,
        channelImage: group.__youtubeChannelInfo.channelImage,
        channelDescription: group.__youtubeChannelInfo.channelDescription,
      });

      // Auto-fill duration if available
      if (group.episodeDuration) {
        const totalMinutes = group.episodeDuration;
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        handleInputChange('hours', hours);
        handleInputChange('minutes', minutes);
      }

      handleInputChange('logVolume', undefined);
    } else {
      // Handle regular AniList content
      handleInputChange('mediaName', group.title.contentTitleNative);
      handleInputChange('titleNative', group.title.contentTitleNative);
      handleInputChange('titleRomaji', group.title.contentTitleRomaji ?? '');
      handleInputChange('titleEnglish', group.title.contentTitleEnglish ?? '');
      handleInputChange('mediaId', group.contentId);
      handleInputChange('img', group.contentImage);
      handleInputChange('cover', group.coverImage);
      handleInputChange('isAdult', group.isAdult);
      handleInputChange('isAdultImage', group.isAdultImage ?? false);
      handleInputChange(
        'mediaDescription',
        group.description
          ? group.description
          : [{ description: '', language: 'eng' }]
      );

      // For anime and series, store additional episode information
      if (logData.type === 'anime' || logData.type === 'tv show') {
        if (group.episodes) {
          handleInputChange('episodes', group.episodes);
        }
        if (group.episodeDuration) {
          handleInputChange('duration', group.episodeDuration ?? undefined);
        }
        // Reset custom duration when selecting new media
        handleInputChange('customDuration', undefined);
      }

      // For manga, store chapter/volume information
      if (logData.type === 'manga' || logData.type === 'light-novel') {
        if (group.chapters) {
          handleInputChange('chapters', group.chapters);
        }
        if (group.volumes) {
          handleInputChange('volumes', group.volumes);
        }

        if (group.contentId) {
          handleInputChange(
            'logVolume',
            readLastLoggedVolume(logData.type, group.contentId)
          );
        }
      } else {
        handleInputChange('logVolume', undefined);
      }

      // For books, store Google Books metadata (page count, authors, date)
      if (logData.type === 'book') {
        handleInputChange('pageCount', group.pageCount);
        handleInputChange('authors', group.authors);
        handleInputChange('publishedDate', group.publishedDate);
      }

      // For movies, auto-populate time from runtime
      if (logData.type === 'movie' && group.runtime) {
        const totalMinutes = group.runtime;
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        handleInputChange('hours', hours);
        handleInputChange('minutes', minutes);
      }
    }

    setIsSuggestionsOpen(false);
  };

  const logSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (logData.type === 'video' && videoQueue.length > 0) {
      if (isDateInputInvalid) {
        toast.error(t('create.invalidDate'));
        return;
      }
      const entries = collectVideoEntries();
      if (!entries) {
        toast.error(t('toast.fixValidationAll'));
        return;
      }
      void submitVideoQueue(entries);
      return;
    }

    // Mark all relevant fields as touched for final validation
    const allTouched = {
      type: true,
      mediaName: true,
      episodes: ['anime', 'tv show'].includes(logData.type ?? ''),
      hours: true,
      minutes: true,
      chars: true,
      pages: true,
    };
    setTouched(allTouched);

    const validation = validateLogData(
      {
        type: logData.type,
        mediaName: logData.mediaName,
        watchedEpisodes: logData.watchedEpisodes,
        hours: logData.hours,
        minutes: logData.minutes,
        readChars: logData.readChars,
        readPages: logData.readPages,
      },
      allTouched
    );

    setErrors(validation.errors);

    if (!validation.isValid) {
      toast.error(t('toast.fixValidationAll'));
      return;
    }

    if (isDateInputInvalid) {
      toast.error(t('create.invalidDate'));
      return;
    }

    const totalMinutes = logData.hours * 60 + logData.minutes;

    // Prepare media data based on log type
    let mediaData = undefined;

    if (logData.type !== 'video' && logData.type !== 'audio') {
      // Regular AniList content
      mediaData = {
        contentId: logData.mediaId,
        contentTitleNative: logData.titleNative,
        contentTitleRomaji: logData.titleRomaji,
        contentTitleEnglish: logData.titleEnglish,
        contentImage: logData.img,
        coverImage: logData.cover,
        description: logData.mediaDescription,
        episodes: logData.episodes,
        episodeDuration: logData.duration,
        chapters: logData.chapters,
        volumes: logData.volumes,
        pageCount: logData.pageCount,
        authors: logData.authors,
        publishedDate: logData.publishedDate,
        isAdult: logData.isAdult,
        synonyms: logData.synonyms,
      };
    }

    pendingVolumeRef.current = {
      type: logData.type,
      mediaId: logData.mediaId,
      volume:
        (logData.type === 'manga' || logData.type === 'light-novel') &&
        typeof logData.logVolume === 'number' &&
        logData.logVolume > 0
          ? logData.logVolume
          : undefined,
    };

    let vnRoute: string | null = null;
    if (logData.type === 'vn' && isVndbMediaId(logData.mediaId)) {
      const choice =
        vnRouteState.mediaId === logData.mediaId ? vnRouteState.choice : NO_VN_ROUTE;
      try {
        vnRoute = await resolveVnRouteChoice(logData.mediaId, choice);
      } catch (error) {
        toast.error(getApiErrorMessage(error));
        return;
      }
    }

    createLog({
      type: logData.type,
      mediaId: logData.mediaId,
      vnRoute,
      description: logData.description || (logData.mediaId ? '' : logData.mediaName),
      mediaTitle: logData.mediaId ? undefined : logData.mediaName.trim(),
      mediaData,
      episodes: logData.watchedEpisodes,
      volume:
        (logData.type === 'manga' || logData.type === 'light-novel') &&
        typeof logData.logVolume === 'number' &&
        logData.logVolume > 0
          ? logData.logVolume
          : undefined,
      time: totalMinutes || undefined,
      chars: logData.readChars || undefined,
      pages: logData.readPages || undefined,
      // Anchor the picked day in the user's timezone: the frame streaks and
      // the heatmap bucket by: instead of the browser's local midnight.
      date:
        logData.unknownDate || !logData.date
          ? undefined
          : pickedDayToUtc(logData.date, timezone),
      unknownDate: logData.unknownDate,
      private: logData.private,
      tags: selectedTags.length > 0 ? selectedTags : undefined,
    } as ICreateLog);
  };

  useEffect(() => {
    if (searchError)
      toast.error(t('toast.searchError', { message: searchError.message }));
  }, [searchError, t]);

  const logTypeOptions = LOG_TYPE_OPTIONS.map(({ value, labelKey }) => ({
    value,
    label: tCommon(labelKey),
  }));

  const isSeriesType = logData.type === 'anime' || logData.type === 'tv show';
  const isVideoMode = logData.type === 'video';
  const hasVideoQueue = isVideoMode && videoQueue.length > 0;
  const videoTotalCount = videoQueue.length + (isCurrentVideoEmpty ? 0 : 1);
  const videoTotalMinutes =
    videoQueue.reduce((sum, entry) => sum + getVideoMinutes(entry.data), 0) +
    getVideoMinutes(logData);

  const renderSavedVideo = (entry: QueuedVideo, position: number) => {
    const { data } = entry;
    const minutes = getVideoMinutes(data);
    return (
      <li
        key={entry.key}
        className="surface-muted flex items-center gap-3 p-2 pr-3"
      >
        <button
          type="button"
          className="flex flex-1 min-w-0 items-center gap-3 text-left cursor-pointer"
          onClick={() => handleEditVideo(entry.key)}
          disabled={isBatchLogging}
          title={t('create.videoEdit')}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-base-300 text-xs font-semibold">
            {position}
          </span>
          {data.img ? (
            <OfflineImage
              src={data.img}
              alt={data.mediaName}
              className="hidden sm:block w-20 aspect-video shrink-0 rounded-box object-cover"
            />
          ) : (
            <span className="hidden sm:flex w-20 aspect-video shrink-0 items-center justify-center rounded-box bg-base-300 text-base-content/70">
              <Clapperboard className="w-5 h-5" />
            </span>
          )}
          <span className="flex-1 min-w-0">
            <span className="block truncate text-sm font-semibold">
              {data.mediaName}
            </span>
            <span className="block truncate text-xs text-base-content/70">
              <span className="sm:hidden">
                {t('create.videoMinutes', { minutes })} ·{' '}
              </span>
              {data.youtubeChannelInfo?.channelTitle ??
                t('create.videoCustomTitle')}
            </span>
          </span>
        </button>
        <span className="badge badge-ghost hidden sm:inline-flex gap-1 shrink-0">
          <Clock className="w-3 h-3" />
          {t('create.videoMinutes', { minutes })}
        </span>
        <div className="flex shrink-0">
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            aria-label={t('create.videoEdit')}
            title={t('create.videoEdit')}
            onClick={() => handleEditVideo(entry.key)}
            disabled={isBatchLogging}
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            aria-label={t('create.videoQueueRemove')}
            title={t('create.videoQueueRemove')}
            onClick={() => removeQueuedVideo(entry.key)}
            disabled={isBatchLogging}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </li>
    );
  };

  const showEpisodesInMain = isSeriesType;
  const showTimeInMain = [
    'vn',
    'game',
    'video',
    'light-novel',
    'reading',
    'audio',
    'manga',
    'movie',
    'book',
  ].includes(logData.type ?? '');
  const showCharsInMain = [
    'vn',
    'game',
    'light-novel',
    'reading',
    'manga',
    'book',
  ].includes(logData.type ?? '');
  const showPagesInMain = logData.type === 'manga' || logData.type === 'book';

  const autoCalculatedTime = (() => {
    if (!isSeriesType) return null;
    const durationPerEpisode =
      logData.customDuration && logData.customDuration > 0
        ? logData.customDuration
        : logData.duration && logData.duration > 0
          ? logData.duration
          : null;
    if (!durationPerEpisode || !logData.watchedEpisodes) return null;
    const totalMinutes = logData.watchedEpisodes * durationPerEpisode;
    return {
      totalMinutes,
      hours: Math.floor(totalMinutes / 60),
      minutes: totalMinutes % 60,
    };
  })();

  useEffect(() => {
    if (!autoCalculatedTime) return;
    setLogData((prev) => {
      if (
        prev.hours === autoCalculatedTime.hours &&
        prev.minutes === autoCalculatedTime.minutes
      ) {
        return prev;
      }
      return {
        ...prev,
        hours: autoCalculatedTime.hours,
        minutes: autoCalculatedTime.minutes,
      };
    });
  }, [autoCalculatedTime]);

  const selectType = (newType: ILog['type']) => {
    if (logData.type === newType) return;
    setLogData(createInitialLogState(newType));
    setDateInput('');
    setSelectedTags([]);
    setVideoQueue([]);
    setActiveVideoIndex(0);
    setTouched({});
    setErrors({});
    setIsSuggestionsOpen(false);
    setIsAdvancedOptions(false);
    setShowNotes(false);
    setShowTags(false);
  };

  const handleCancel = () => {
    const historyIndex = (window.history.state as { idx?: number } | null)
      ?.idx;
    if (historyIndex && historyIndex > 0) navigate(-1);
    else navigate('/');
  };

  const summaryMinutes = hasVideoQueue
    ? videoTotalMinutes
    : getVideoMinutes(logData);
  const xpRequest = useMemo(() => {
    if (!logData.type) return null;
    const input = {
      time: summaryMinutes || undefined,
      chars: logData.readChars || undefined,
      pages: logData.readPages || undefined,
      episodes: logData.watchedEpisodes || undefined,
    };
    if (!input.time && !input.chars && !input.pages && !input.episodes) {
      return null;
    }
    return {
      mode: 'direct' as const,
      contextMode: 'personal' as const,
      type: logData.type,
      mediaId: logData.mediaId || undefined,
      input,
    };
  }, [
    logData.type,
    logData.mediaId,
    logData.readChars,
    logData.readPages,
    logData.watchedEpisodes,
    summaryMinutes,
  ]);
  const debouncedXpRequest = useDebounce(xpRequest, 350);
  const xpQuery = useQuery({
    queryKey: ['log-xp-preview', debouncedXpRequest],
    queryFn: () => calculateXpScenarioFn(debouncedXpRequest!),
    enabled: !!debouncedXpRequest && !!user,
    retry: false,
    staleTime: 60_000,
    meta: { persist: false },
  });
  const estimatedXp = xpRequest ? (xpQuery.data?.xp ?? null) : 0;
  const readingSpeed =
    logData.readChars > 0 && summaryMinutes > 0
      ? Math.round((logData.readChars / summaryMinutes) * 60)
      : null;
  const formatMinutes = (minutes: number) =>
    minutes < 60
      ? t('create.durationMinutes', { minutes })
      : t('create.durationTime', {
          hours: Math.floor(minutes / 60),
          minutes: minutes % 60,
        });
  const summaryDate = logData.unknownDate
    ? t('create.dateUnknown')
    : logData.date
      ? logData.date.toLocaleDateString(i18n.language, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : t('create.dateToday');
  const selectedTypeOption = logTypeOptions.find(
    (option) => option.value === logData.type
  );
  const notesOpen = showNotes || !!logData.description;
  const tagsOpen = showTags || selectedTags.length > 0;

  return (
    <>
      <div className="pt-28 pb-16 px-4 bg-base-200 min-h-screen">
        <div className="mx-auto w-full max-w-7xl">
          <form onSubmit={logSubmit} className="native-log-form space-y-6" onChangeCapture={() => { if (isMobileApp()) setNativeDirty(true); }}>
            <div>
              <h1 className="text-3xl font-bold">{t('create.title')}</h1>
              <p className="mt-1 text-base-content/70">{t('create.subtitle')}</p>
            </div>

            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[12rem_minmax(0,1fr)] xl:grid-cols-[12rem_minmax(0,1fr)_20rem]">
              <aside className="min-w-0 lg:sticky lg:top-[calc(var(--site-header-offset)+1rem)] follow-site-header">
                <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-base-content/70">
                  {t('create.typeHeading')}
                </h2>
                <div
                  className={`flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0 ${
                    errors.type ? 'rounded-box ring-2 ring-error' : ''
                  }`}
                >
                  {logTypeOptions.map((option) => {
                    const selected = logData.type === option.value;
                    const colors =
                      MEDIA_TYPE_CLASSES[option.value] ??
                      MEDIA_TYPE_CLASSES.other;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={selected}
                        className={`flex shrink-0 items-center gap-2.5 rounded-field border px-3 py-2 text-left text-sm whitespace-nowrap transition-colors ${
                          selected
                            ? `${colors.bgColor} ${colors.borderColor} font-semibold`
                            : 'border-base-300 bg-base-100 hover:bg-base-300 lg:border-transparent lg:bg-transparent'
                        }`}
                        onClick={() => selectType(option.value)}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${colors.accentColor}`}
                        />
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                {errors.type && (
                  <div className="text-error text-sm mt-2 flex items-center gap-1">
                    <CircleX className="w-4 h-4 shrink-0" /> {vt(errors.type)}
                  </div>
                )}
              </aside>

              {!logData.type && (
                <div className="card surface">
                  <div className="card-body items-center py-16 text-center text-base-content/70">
                    <Info className="mb-2 h-10 w-10" />
                    <p>{t('create.previewNoType')}</p>
                  </div>
                </div>
              )}

            {logData.type && (
              <>
                <div className="min-w-0 space-y-6">
                  <div className="card surface">
                    <div className="card-body">
                      <h2 className="card-title">
                        <span
                          aria-hidden="true"
                          className={`h-3 w-3 shrink-0 rounded-full ${
                            (
                              MEDIA_TYPE_CLASSES[logData.type] ??
                              MEDIA_TYPE_CLASSES.other
                            ).accentColor
                          }`}
                        />
                        {selectedTypeOption?.label}
                      </h2>
                      {hasVideoQueue && activeVideoIndex > 0 && (
                        <ul className="space-y-2">
                          {videoQueue
                            .slice(0, activeVideoIndex)
                            .map((entry, index) =>
                              renderSavedVideo(entry, index + 1)
                            )}
                        </ul>
                      )}
                      <div
                        className={
                          hasVideoQueue
                            ? 'surface-muted p-4 space-y-4'
                            : 'contents'
                        }
                      >
                      {hasVideoQueue && (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-base-300 text-base-content text-xs font-semibold">
                              {activeVideoIndex + 1}
                            </span>
                            <span className="font-semibold">
                              {t('create.videoNumber', {
                                number: activeVideoIndex + 1,
                              })}
                            </span>
                            {hasVideoQueue && (
                              <span className="badge badge-primary badge-soft badge-sm">
                                {t('create.videoEditing')}
                              </span>
                            )}
                          </div>
                          {hasVideoQueue && !isCurrentVideoEmpty && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={clearCurrentVideo}
                              disabled={isBatchLogging}
                            >
                              <Trash2 className="w-4 h-4" />
                              {t('create.videoClear')}
                            </button>
                          )}
                        </div>
                      )}
                      <Field
                        label={
                          logData.type === 'video'
                            ? t('create.videoUrlLabel')
                            : t('create.mediaName')
                        }
                      >
                        <div className="relative">
                          <input
                            ref={mediaInputRef}
                            type="text"
                            placeholder={
                              logData.type === 'video'
                                ? t('create.videoPlaceholder')
                                : t('create.mediaPlaceholder')
                            }
                            className={`input w-full pr-10 ${
                              errors.mediaName
                                ? 'input-error'
                                : touched.mediaName &&
                                    logData.mediaName &&
                                    !errors.mediaName
                                  ? 'input-success'
                                  : ''
                            }`}
                            onFocus={() => setIsSuggestionsOpen(true)}
                            onBlur={() => {
                              setTimeout(
                                () => setIsSuggestionsOpen(false),
                                200
                              );
                            }}
                            onChange={(e) => {
                              const value = e.target.value;
                              if (
                                logData.type === 'video' &&
                                detectPlaylistUrl(value)
                              ) {
                                void handlePlaylistPaste(value);
                                // Do not populate the field: keep it clean
                                return;
                              }
                              handleFieldChange('mediaName', value);
                            }}
                            value={logData.mediaName}
                          />
                          <div className="absolute right-3 top-1/2 transform -translate-y-1/2 text-base-content/70">
                            {isSearching ? (
                              <Spinner size="sm" />
                            ) : (
                              <Search className="w-6 h-6" />
                            )}
                          </div>
                        </div>
                        {errors.mediaName && (
                          <label className="label">
                            <span className="text-error flex items-center gap-1">
                              <CircleX /> {vt(errors.mediaName)}
                            </span>
                          </label>
                        )}
                        <div ref={suggestionRef} className="relative">
                          {isSuggestionsOpen &&
                            searchResult &&
                            searchResult.length > 0 && (
                              <ul className="menu menu-vertical flex-nowrap surface-raised w-full mt-1 absolute z-50 overflow-y-auto overflow-x-hidden max-h-64">
                                {searchResult.map((group, i) => {
                                  const isYouTubeResult = (
                                    group as IMediaDocument & {
                                      __youtubeChannelInfo: youtubeChannelInfo;
                                    }
                                  ).__youtubeChannelInfo;

                                  return (
                                    <li
                                      key={i}
                                      onClick={() =>
                                        handleSuggestionClick(
                                          group as IMediaDocument & {
                                            __youtubeChannelInfo: youtubeChannelInfo;
                                          }
                                        )
                                      }
                                      className="w-full"
                                    >
                                      <a className="flex flex-nowrap items-center gap-3 w-full min-w-0 whitespace-normal p-3">
                                        {group.contentImage && (
                                          <div className="avatar flex-shrink-0">
                                            <div
                                              className={`${isYouTubeResult ? 'w-16 h-12' : 'w-12 h-12'} rounded-lg`}
                                            >
                                              <OfflineImage
                                                src={group.contentImage}
                                                alt={
                                                  group.title.contentTitleNative
                                                }
                                                className="object-cover w-full h-full"
                                              />
                                            </div>
                                          </div>
                                        )}
                                        <div className="flex-1 min-w-0">
                                          <div className="font-semibold text-sm truncate">
                                            {group.title.contentTitleNative}
                                          </div>
                                          {isYouTubeResult ? (
                                            <>
                                              <div className="text-xs opacity-70 truncate">
                                                Channel:{' '}
                                                {
                                                  (
                                                    group as IMediaDocument & {
                                                      __youtubeChannelInfo: youtubeChannelInfo;
                                                    }
                                                  ).__youtubeChannelInfo
                                                    .channelTitle
                                                }
                                              </div>
                                              {group.episodeDuration && (
                                                <div className="text-xs opacity-70">
                                                  Duration:{' '}
                                                  {group.episodeDuration}{' '}
                                                  minutes
                                                </div>
                                              )}
                                            </>
                                          ) : (
                                            <div className="text-xs opacity-70 truncate">
                                              {group.title.contentTitleRomaji ||
                                                group.title.contentTitleEnglish}
                                            </div>
                                          )}
                                        </div>
                                        {isYouTubeResult && (
                                          <div className="flex items-center">
                                            <span className="badge badge-primary badge-xs">
                                              YouTube
                                            </span>
                                          </div>
                                        )}
                                      </a>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          {isSuggestionsOpen && isSearching && (
                            <div className="alert mt-1">
                              <Spinner size="sm" />
                              <span>
                                {logData.type === 'video'
                                  ? t('create.searchingYoutube')
                                  : t('create.searching')}
                              </span>
                            </div>
                          )}
                          {isSuggestionsOpen &&
                            !isSearching &&
                            searchResult?.length === 0 &&
                            logData.mediaName && (
                              <div className="alert alert-info mt-1">
                                <Info />
                                <span>
                                  {logData.type === 'video'
                                    ? t('create.noYoutubeResults')
                                    : t('create.noResults')}
                                </span>
                              </div>
                            )}
                        </div>
                      </Field>

                      <div className="space-y-4">
                        {isSeriesType && (
                          <Field
                            label={t('create.episodesWatched')}
                            aside={
                              logData.customDuration ? (
                                <span className="text-warning">
                                  {t('create.episodeDurationBadge', {
                                    minutes: logData.customDuration,
                                  })}
                                </span>
                              ) : null
                            }
                          >
                            <input
                              type="number"
                              min="1"
                              max="1000"
                              onInput={preventNegativeValues}
                              placeholder={t('create.episodesPlaceholder')}
                              className={`input w-full ${
                                errors.episodes
                                  ? 'input-error'
                                  : touched.episodes &&
                                      logData.watchedEpisodes > 0 &&
                                      !errors.episodes
                                    ? 'input-success'
                                    : ''
                              }`}
                              onChange={(e) => {
                                const episodes = Number(e.target.value);
                                handleFieldChange('watchedEpisodes', episodes);
                                const effectiveDuration =
                                  logData.customDuration || logData.duration;
                                if (effectiveDuration && episodes > 0) {
                                  const totalMinutes =
                                    episodes * effectiveDuration;
                                  const hours = Math.floor(totalMinutes / 60);
                                  const minutes = totalMinutes % 60;
                                  handleFieldChange('hours', hours);
                                  handleFieldChange('minutes', minutes);
                                } else if (episodes === 0) {
                                  handleFieldChange('hours', 0);
                                  handleFieldChange('minutes', 0);
                                }
                              }}
                              value={logData.watchedEpisodes || ''}
                            />
                            {errors.episodes && (
                              <label className="label">
                                <span className="text-error flex items-center gap-1">
                                  <CircleX /> {vt(errors.episodes)}
                                </span>
                              </label>
                            )}
                            {autoCalculatedTime ? (
                              <div className="alert alert-success mt-2">
                                <CircleCheck />
                                <span>
                                  {t('create.autoCalculatedTime', {
                                    hours: autoCalculatedTime.hours,
                                    minutes: autoCalculatedTime.minutes,
                                    episodes: logData.watchedEpisodes,
                                    duration:
                                      logData.customDuration ||
                                      logData.duration,
                                  })}
                                </span>
                              </div>
                            ) : null}
                            {logData.episodes > 0 && (
                              <div className="alert alert-info mt-2">
                                <Info />
                                <span>
                                  {t('create.totalEpisodes', {
                                    total: logData.episodes,
                                  })}
                                </span>
                              </div>
                            )}
                          </Field>
                        )}

                        {logData.type === 'tv show' && !logData.duration && (
                          <Field
                            label={t('create.episodeDuration')}
                            aside={t('create.durationHint')}
                          >
                            <input
                              type="number"
                              min="1"
                              max="300"
                              placeholder={t('create.durationPlaceholder')}
                              className="input w-full"
                              onChange={(e) => {
                                const customDuration = Number(e.target.value);
                                handleFieldChange(
                                  'customDuration',
                                  customDuration
                                );
                                if (logData.watchedEpisodes > 0) {
                                  const totalMinutes =
                                    logData.watchedEpisodes * customDuration;
                                  const hours = Math.floor(totalMinutes / 60);
                                  const minutes = totalMinutes % 60;
                                  handleFieldChange('hours', hours);
                                  handleFieldChange('minutes', minutes);
                                }
                              }}
                              value={logData.customDuration || ''}
                            />
                          </Field>
                        )}

                        {showTimeInMain && (
                          <Field
                            label={t('create.timeSpent')}
                            aside={
                              ['video', 'audio', 'movie'].includes(
                                logData.type || ''
                              ) && (
                                <span className="text-warning">
                                  {t('create.required')}
                                </span>
                              )
                            }
                          >
                            <div className="flex gap-2">
                              <div className="w-1/2">
                                <input
                                  type="number"
                                  min="0"
                                  max="24"
                                  placeholder={t('create.hoursPlaceholder')}
                                  className={`input w-full ${
                                    errors.hours || errors.time
                                      ? 'input-error'
                                      : ''
                                  }`}
                                  onChange={(e) =>
                                    handleFieldChange(
                                      'hours',
                                      Number(e.target.value)
                                    )
                                  }
                                  value={logData.hours || ''}
                                  onInput={preventNegativeValues}
                                />
                              </div>
                              <div className="w-1/2">
                                <input
                                  type="number"
                                  min="0"
                                  max="1440"
                                  placeholder={t('create.minutesPlaceholder')}
                                  className={`input w-full ${
                                    errors.minutes || errors.time
                                      ? 'input-error'
                                      : ''
                                  }`}
                                  onChange={(e) =>
                                    handleFieldChange(
                                      'minutes',
                                      Number(e.target.value)
                                    )
                                  }
                                  value={logData.minutes || ''}
                                  onInput={preventNegativeValues}
                                />
                              </div>
                            </div>
                            {(errors.time ||
                              errors.hours ||
                              errors.minutes) && (
                              <label className="label">
                                <span className="text-error flex items-center gap-1">
                                  <CircleX />
                                  {vt(
                                    errors.time ||
                                      errors.hours ||
                                      errors.minutes
                                  )}
                                </span>
                              </label>
                            )}
                          </Field>
                        )}

                        {showCharsInMain && (
                          <Field label={t('create.charsRead')}>
                            <input
                              type="number"
                              min="0"
                              max="1000000"
                              onInput={preventNegativeValues}
                              placeholder={t('create.charsPlaceholder')}
                              className={`input w-full ${
                                errors.chars
                                  ? 'input-error'
                                  : touched.chars && logData.readChars > 0
                                    ? 'input-success'
                                    : ''
                              }`}
                              onChange={(e) =>
                                handleFieldChange(
                                  'readChars',
                                  Number(e.target.value)
                                )
                              }
                              value={logData.readChars || ''}
                            />
                            {errors.chars && (
                              <label className="label">
                                <span className="text-error flex items-center gap-1">
                                  <CircleX /> {vt(errors.chars)}
                                </span>
                              </label>
                            )}
                          </Field>
                        )}

                        {logData.type === 'vn' && isVndbMediaId(logData.mediaId) && (
                          <VnRoutePicker
                            mediaId={logData.mediaId}
                            value={
                              vnRouteState.mediaId === logData.mediaId
                                ? vnRouteState.choice
                                : NO_VN_ROUTE
                            }
                            onChange={(choice) =>
                              setVnRouteState({ mediaId: logData.mediaId, choice })
                            }
                          />
                        )}

                        {(logData.type === 'manga' ||
                          logData.type === 'light-novel') && (
                          <Field label={t('create.volume')}>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="1"
                                max={logData.volumes}
                                placeholder="1"
                                className="input input-sm w-12 px-1 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                onInput={preventNegativeValues}
                                onChange={(e) => {
                                  if (e.target.value === '') {
                                    handleFieldChange('logVolume', undefined);
                                    return;
                                  }

                                  const parsed = Number(e.target.value);
                                  handleFieldChange(
                                    'logVolume',
                                    Number.isFinite(parsed) && parsed > 0
                                      ? parsed
                                      : undefined
                                  );
                                }}
                                value={logData.logVolume ?? ''}
                              />
                              <span className="text-base-content/70 font-medium">
                                /{logData.volumes ?? '?'}
                              </span>
                            </div>
                          </Field>
                        )}

                        {showPagesInMain && (
                          <Field label={t('create.pagesRead')}>
                            <input
                              type="number"
                              min="0"
                              max="10000"
                              onInput={preventNegativeValues}
                              placeholder={t('create.pagesPlaceholder')}
                              className={`input w-full ${
                                errors.pages
                                  ? 'input-error'
                                  : touched.pages && logData.readPages > 0
                                    ? 'input-success'
                                    : ''
                              }`}
                              onChange={(e) =>
                                handleFieldChange(
                                  'readPages',
                                  Number(e.target.value)
                                )
                              }
                              value={logData.readPages || ''}
                            />
                            {errors.pages && (
                              <label className="label">
                                <span className="text-error flex items-center gap-1">
                                  <CircleX /> {vt(errors.pages)}
                                </span>
                              </label>
                            )}
                          </Field>
                        )}

                      {notesOpen && (
                        <Field
                          label={t('create.customDescription')}
                          aside={
                            <span className="inline-flex items-center gap-1">
                              {t('create.markdownSupported')}
                              <MentionButton
                                className="btn btn-ghost btn-xs btn-square"
                                value={logData.description ?? ''}
                                onChange={(description) =>
                                  handleInputChange('description', description)
                                }
                                textareaRef={descriptionRef}
                              />
                            </span>
                          }
                        >
                          <textarea
                            ref={descriptionRef}
                            className="textarea w-full"
                            placeholder={t('create.notesPlaceholder')}
                            rows={3}
                            onChange={(e) =>
                              handleInputChange('description', e.target.value)
                            }
                            value={logData.description}
                          ></textarea>
                        </Field>
                      )}
                      </div>
                      </div>

                      {hasVideoQueue && activeVideoIndex < videoQueue.length && (
                        <ul className="space-y-2">
                          {videoQueue
                            .slice(activeVideoIndex)
                            .map((entry, index) =>
                              renderSavedVideo(
                                entry,
                                activeVideoIndex + index + 2
                              )
                            )}
                        </ul>
                      )}

                      {isVideoMode && (
                        <button
                          type="button"
                          className="btn btn-primary btn-outline btn-block h-auto flex-col gap-1 border-2 border-dashed py-4"
                          onClick={handleAddVideo}
                          disabled={isBatchLogging}
                        >
                          <span className="flex items-center gap-2">
                            <Plus className="w-5 h-5" />
                            {t('create.addAnotherVideo')}
                          </span>
                          <span className="text-xs font-normal opacity-70">
                            {isCurrentVideoEmpty
                              ? t('create.addAnotherVideoEmptyHint')
                              : t('create.addAnotherVideoHint', {
                                  number: activeVideoIndex + 1,
                                })}
                          </span>
                        </button>
                      )}

                      {hasVideoQueue && (
                        <div className="flex items-center gap-2 text-sm text-base-content/70">
                          <Info className="w-4 h-4 shrink-0" />
                          <span>{t('create.videoQueueSharedHint')}</span>
                        </div>
                      )}

                      {tagsOpen && (
                        <TagSelector
                          selectedTags={selectedTags}
                          onChange={setSelectedTags}
                          label={t('create.tagsLabel')}
                        />
                      )}

                      {(!notesOpen || !tagsOpen) && (
                        <div className="flex flex-wrap gap-2">
                          {!notesOpen && (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => {
                                setShowNotes(true);
                                requestAnimationFrame(() =>
                                  descriptionRef.current?.focus()
                                );
                              }}
                            >
                              <StickyNote className="w-4 h-4" />
                              {t('create.addNotes')}
                            </button>
                          )}
                          {!tagsOpen && (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => setShowTags(true)}
                            >
                              <Tag className="w-4 h-4" />
                              {t('create.addTags')}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="collapse collapse-arrow surface-muted overflow-visible">
                        <input
                          type="checkbox"
                          checked={isAdvancedOptions}
                          onChange={() =>
                            setIsAdvancedOptions(!isAdvancedOptions)
                          }
                        />
                        <div className="collapse-title font-medium">
                          {t('create.advancedOptions')}
                        </div>
                        <div className="collapse-content space-y-4">
                          {isAdvancedOptions && isSeriesType && (
                            <Field label={t('create.episodeDuration')}>
                              <input
                                type="number"
                                min="1"
                                max="300"
                                placeholder={
                                  logData.duration
                                    ? `${logData.duration}`
                                    : t('create.episodeDurationPlaceholder')
                                }
                                className="input"
                                onChange={(e) => {
                                  const customDuration = Number(e.target.value);
                                  handleFieldChange(
                                    'customDuration',
                                    customDuration
                                  );
                                  if (logData.watchedEpisodes > 0) {
                                    const totalMinutes =
                                      logData.watchedEpisodes * customDuration;
                                    const hours = Math.floor(totalMinutes / 60);
                                    const minutes = totalMinutes % 60;
                                    handleFieldChange('hours', hours);
                                    handleFieldChange('minutes', minutes);
                                  }
                                }}
                                value={logData.customDuration || ''}
                              />
                              {logData.duration ? (
                                <p className="label flex flex-col items-start gap-1">
                                  {t('create.defaultDuration', {
                                    minutes: logData.duration,
                                  })}
                                </p>
                              ) : null}
                            </Field>
                          )}
                          {!showEpisodesInMain && (
                            <Field label={t('create.episodesWatchedOptional')}>
                              <input
                                type="number"
                                min="0"
                                onInput={preventNegativeValues}
                                className="input"
                                value={logData.watchedEpisodes || ''}
                                onChange={(e) =>
                                  handleFieldChange(
                                    'watchedEpisodes',
                                    Number(e.target.value)
                                  )
                                }
                              />
                            </Field>
                          )}
                          {!showTimeInMain && (
                            <Field label={t('create.timeSpentOptional')}>
                              <div className="flex gap-2">
                                <input
                                  type="number"
                                  min="0"
                                  className="input w-1/2"
                                  placeholder={t('create.hoursPlaceholder')}
                                  value={logData.hours || ''}
                                  onInput={preventNegativeValues}
                                  onChange={(e) =>
                                    handleFieldChange(
                                      'hours',
                                      Number(e.target.value)
                                    )
                                  }
                                />
                                <input
                                  type="number"
                                  min="0"
                                  max="59"
                                  className="input w-1/2"
                                  placeholder={t('create.minutesPlaceholder')}
                                  value={logData.minutes || ''}
                                  onInput={preventNegativeValues}
                                  onChange={(e) =>
                                    handleFieldChange(
                                      'minutes',
                                      Number(e.target.value)
                                    )
                                  }
                                />
                              </div>
                            </Field>
                          )}
                          {!showCharsInMain && (
                            <Field label={t('create.charsReadOptional')}>
                              <input
                                type="number"
                                min="0"
                                className="input"
                                value={logData.readChars || ''}
                                onInput={preventNegativeValues}
                                onChange={(e) =>
                                  handleFieldChange(
                                    'readChars',
                                    Number(e.target.value)
                                  )
                                }
                              />
                            </Field>
                          )}
                          {!showPagesInMain && (
                            <Field label={t('create.pagesReadOptional')}>
                              <input
                                type="number"
                                min="0"
                                className="input"
                                value={logData.readPages || ''}
                                onInput={preventNegativeValues}
                                onChange={(e) =>
                                  handleFieldChange(
                                    'readPages',
                                    Number(e.target.value)
                                  )
                                }
                              />
                            </Field>
                          )}
                          <LogPrivacyToggle
                            checked={logData.private}
                            onChange={(privateLog) =>
                              handleInputChange('private', privateLog)
                            }
                          />
                          <div>
                            <label className="label cursor-pointer justify-start gap-3">
                              <input
                                type="checkbox"
                                className="checkbox"
                                checked={logData.unknownDate}
                                onChange={(e) => {
                                  const isUnknownDate = e.target.checked;
                                  handleInputChange(
                                    'unknownDate',
                                    isUnknownDate
                                  );
                                  if (isUnknownDate) {
                                    handleInputChange('date', undefined);
                                    setDateInput('');
                                  }
                                }}
                              />
                              <div className="flex flex-col">
                                <span className="font-medium">
                                  {t('create.unknownDate')}
                                </span>
                                <span className="text-base-content/70">
                                  {t('create.excludedFromRanking')}
                                </span>
                              </div>
                            </label>
                          </div>
                          {!logData.unknownDate && (
                            <Field label={t('create.date')}>
                              <DatePickerInput
                                value={dateInput}
                                onChange={(nextValue) => {
                                  setNativeDirty(true);
                                  setDateInput(nextValue);
                                  const parsedDate = parseDateValue(nextValue);
                                  handleInputChange(
                                    'date',
                                    /^\d{4}-\d{2}-\d{2}$/.test(nextValue) &&
                                      parsedDate &&
                                      parsedDate <= new Date()
                                      ? parsedDate
                                      : undefined
                                  );
                                }}
                                max={formatDateValue(new Date())}
                                placeholder={t('create.datePlaceholder')}
                                ariaLabel={t('create.date')}
                                className={isDateInputInvalid ? 'input-error' : ''}
                              />
                              {isDateInputInvalid && (
                                <p className="mt-1 text-sm text-error">
                                  {t('create.invalidDate')}
                                </p>
                              )}
                            </Field>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <aside className="min-w-0 lg:col-start-2 xl:col-start-auto">
                  <div className="card surface xl:sticky xl:top-[calc(var(--site-header-offset)+1rem)] follow-site-header">
                    <div className="card-body gap-4">
                      <h2 className="card-title">{t('create.summary')}</h2>
                      {logData.mediaName ? (
                        <div className="flex items-center gap-3">
                          {logData.img && (
                            <OfflineImage
                              src={logData.img}
                              alt={t('create.selectedMediaAlt')}
                              className={`w-16 shrink-0 rounded-box object-cover ${
                                isVideoMode ? 'aspect-video' : 'aspect-[2/3]'
                              } ${
                                (logData.type === 'vn'
                                  ? (logData.isAdultImage ?? false)
                                  : logData.isAdult) &&
                                user?.settings?.blurAdultContent
                                  ? 'blur-sm'
                                  : ''
                              }`}
                            />
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold leading-snug line-clamp-2">
                              {logData.mediaName}
                            </p>
                            {logData.titleRomaji &&
                              logData.titleRomaji !== logData.mediaName && (
                                <p className="truncate text-xs text-base-content/70">
                                  {logData.titleRomaji}
                                </p>
                              )}
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-base-content/70">
                          {t('create.previewEmpty')}
                        </p>
                      )}

                      <div className="rounded-box bg-primary/10 p-4">
                        <p className="text-xs text-base-content/70">
                          {t('create.summaryXp')}
                        </p>
                        <p className="flex items-center gap-2 text-3xl font-bold text-primary">
                          {t('create.xpGain', {
                            xp: (estimatedXp ?? 0).toLocaleString(
                              i18n.language
                            ),
                          })}
                          {xpQuery.isFetching && (
                            <Spinner size="sm" className="text-primary" />
                          )}
                        </p>
                      </div>

                      <dl className="space-y-2 text-sm">
                        {hasVideoQueue && (
                          <div className="flex justify-between gap-3">
                            <dt className="text-base-content/70">
                              {t('create.summaryVideos')}
                            </dt>
                            <dd className="font-medium">{videoTotalCount}</dd>
                          </div>
                        )}
                        <div className="flex justify-between gap-3">
                          <dt className="text-base-content/70">
                            {t('create.summaryTime')}
                          </dt>
                          <dd className="font-medium">
                            {formatMinutes(summaryMinutes)}
                          </dd>
                        </div>
                        {readingSpeed !== null && (
                          <div className="flex justify-between gap-3">
                            <dt className="text-base-content/70">
                              {t('create.summarySpeed')}
                            </dt>
                            <dd className="font-medium">
                              {t('create.speedValue', {
                                value: readingSpeed.toLocaleString(
                                  i18n.language
                                ),
                              })}
                            </dd>
                          </div>
                        )}
                        <div className="flex justify-between gap-3">
                          <dt className="text-base-content/70">
                            {t('create.summaryDate')}
                          </dt>
                          <dd className="font-medium">{summaryDate}</dd>
                        </div>
                      </dl>

                      {logData.mediaId && (
                        <MediaStats
                          mediaId={logData.mediaId}
                          mediaType={logData.type}
                          mediaName={logData.mediaName}
                        />
                      )}
                    </div>
                  </div>
                </aside>
              </>
            )}
            </div>

            <div className="native-log-submit sticky bottom-4 z-30 surface-raised">
              <div className="flex items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={handleCancel}
                >
                  {tCommon('cancel')}
                </button>
                <span className="hidden min-w-0 flex-1 truncate text-right text-sm text-base-content/70 sm:block">
                  {logData.type &&
                    [
                      selectedTypeOption?.label,
                      summaryMinutes > 0 ? formatMinutes(summaryMinutes) : null,
                      estimatedXp
                        ? t('create.xpGain', {
                            xp: estimatedXp.toLocaleString(i18n.language),
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                </span>
                <button
                  className="btn btn-primary ml-auto sm:ml-0"
                  type="submit"
                  disabled={isLogCreating || isBatchLogging}
                >
                  {isLogCreating || isBatchLogging ? (
                    <Spinner size="sm" />
                  ) : (
                    <CircleCheck className="w-5 h-5" />
                  )}
                  {isLogCreating || isBatchLogging
                    ? t('create.submitting')
                    : hasVideoQueue
                      ? t('create.submitVideos', {
                          count: videoTotalCount,
                        })
                      : t('create.submit')}
                </button>
              </div>
            </div>
          </form>
        </div>

        <UnsavedChangesGuard dirty={hasDraft && !isLogCreating} />

        <PlaylistSelectorModal
          isOpen={playlistModalOpen}
          isFetching={isFetchingPlaylist}
          playlistResult={playlistResult}
          onClose={() => {
            if (!isBatchLogging) {
              setPlaylistModalOpen(false);
              setPlaylistResult(null);
            }
          }}
          onConfirm={handlePlaylistConfirm}
          isSubmitting={isBatchLogging}
        />

        {isBatchLogging && batchProgress && (
          <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[60] surface-raised border border-base-content/20 px-6 py-4 flex items-center gap-4 min-w-72">
            <Spinner size="sm" className="text-primary" />
            <div className="flex-1">
              <p className="text-sm font-semibold">
                {playlistModalOpen
                  ? t('create.loggingPlaylist')
                  : t('create.loggingVideos')}
              </p>
              <progress
                className="progress progress-primary w-full mt-1"
                value={batchProgress.current}
                max={batchProgress.total}
              />
              <p className="text-xs text-base-content/70 mt-0.5">
                {batchProgress.current} / {batchProgress.total}
              </p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export default LogScreen;
