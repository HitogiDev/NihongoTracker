import Spinner from '../components/ui/Spinner';
import { confirmDialog } from '../utils/confirmDialog';
import DropdownSelect from '../components/ui/DropdownSelect';
import FeatureFlagsCard from '../components/FeatureFlagsCard';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Field from '../components/ui/Field';
import DatePickerInput from '../components/ui/DatePickerInput';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useUserDataStore } from '../store/userData';
import { numberWithCommas } from '../utils/utils';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import {
  getAdminStatsFn,
  getAdminUsersFn,
  getAdminBannedUsersFn,
  deleteUserFn,
  recalculateStatsFn,
  syncManabeIdsFn,
  forceSyncMeilisearchFn,
  getIgdbDumpSyncStatusFn,
  triggerIgdbDumpSyncFn,
  adminUpdateUserFn,
  adminResetPasswordFn,
  adminSetPatreonStatusFn,
  syncPatreonMembersFn,
  searchAdminLogsFn,
  adminMarkUntrackedToInProgressFn,
  adminUpdateLogFn,
  adminDeleteLogFn,
  getPatronStatsFn,
  getAdminChangelogsFn,
  createChangelogFn,
  updateChangelogFn,
  deleteChangelogFn,
  getVndbDumpSyncStatusFn,
  triggerVndbDumpSyncFn,
  adminBackfillAchievementsFn,
  adminBackfillRankingHistoryFn,
  adminBackfillRankAchievementsFn,
  adminTriggerActivityBackfillFn,
  getActivityBackfillStatusFn,
  adminTriggerJitenDifficultyBackfillFn,
  getJitenDifficultyBackfillStatusFn,
  type IIgdbDumpSyncStatus,
  type IVndbDumpSyncStatus,
  type IJitenBackfillStatus,
  type IActivityBackfillStatus,
  type IAdminBannedUsersResponse,
} from '../api/trackerApi';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Flag,
  Users,
  Play,
  ShieldAlert,
} from 'lucide-react';
import type { IUpdateLogRequest } from '../types';
import MediaRequestQueue from '../components/MediaRequestQueue';
import MediaEditPanel from '../components/MediaEditPanel';
import ReportQueue from '../components/reports/ReportQueue';
import AdminNotificationPanel from '../components/AdminNotificationPanel';
import { getLocale } from '../utils/timezone';
import Button from '../components/ui/Button';

// Format a Date as the local "YYYY-MM-DD" used by the shared date picker.
// `toISOString()` would convert to UTC first, which can shift the calendar
// day for timezones behind UTC.
function toLocalDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// `dateOnly` ("YYYY-MM-DD") from a native date input parses as UTC midnight
// with a bare `new Date()` call, rolling back a day once shown in a timezone
// behind UTC. Build it from components instead so it lands on local midnight,
// and keep `reference`'s time-of-day so only the calendar day changes.
function buildLocalDateWithTime(dateOnly: string, reference: Date): Date {
  const [year, month, day] = dateOnly.split('-').map(Number);
  return new Date(
    year,
    month - 1,
    day,
    reference.getHours(),
    reference.getMinutes(),
    reference.getSeconds(),
    reference.getMilliseconds()
  );
}

type AdminUserRow = {
  _id: string;
  username: string;
  roles: string | string[];
  stats?: { userXp?: number; userHours?: number };
  createdAt: string | Date;
  lastActivity?: string | Date;
};

type AdminLogRow = {
  _id: string;
  user: string;
  username?: string;
  type: string;
  description: string;
  episodes?: number;
  volume?: number;
  pages?: number;
  chars?: number;
  time?: number;
  xp: number;
  date: string;
};

type PatronStatsResponse = {
  success: boolean;
  data: {
    total: number;
    byTier: {
      donator: number;
      enthusiast: number;
      consumer: number;
    };
    users: Array<{
      _id: string;
      username: string;
      patreon: {
        tier: 'donator' | 'enthusiast' | 'consumer' | null;
        memberSince?: string | Date | null;
        lastChecked?: string | Date | null;
        isActive?: boolean;
      };
      stats: { userXp: number };
      createdAt: Date;
    }>;
  };
};

const PATRON_TIER_LABELS = {
  consumer: 'Consumer',
  enthusiast: 'Enthusiast',
  donator: 'Donator',
} as const;

function formatAdminDate(value?: string | Date | null): string {
  if (!value) return 'Unknown';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleDateString(getLocale(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const value = bytes / 1024 ** exponent;
  return `${value.toFixed(exponent === 0 ? 0 : 2)} ${units[exponent]}`;
}

function AdminScreen() {
  const { t } = useTranslation(['admin', 'reports']);
  const { user } = useUserDataStore();
  const isAdmin = Array.isArray(user?.roles)
    ? (user?.roles as string[]).includes('admin')
    : user?.roles === 'admin';
  const queryClient = useQueryClient();

  // Tabs and filters
  const [selectedTab, setSelectedTab] = useState<
    | 'overview'
    | 'users'
    | 'bans'
    | 'logs'
    | 'requests'
    | 'reports'
    | 'media'
    | 'changelogs'
    | 'notifications'
    | 'system'
  >('overview');
  const [searchTerm, setSearchTerm] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [bannedUsersPage, setBannedUsersPage] = useState(1);
  const [bannedUsersType, setBannedUsersType] = useState<
    'all' | 'ranking' | 'site'
  >('all');

  // User edit modal state
  const [editUserOpen, setEditUserOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<null | {
    _id: string;
    username: string;
    roles: string | string[];
  }>(null);
  const [editRoles, setEditRoles] = useState<{ admin: boolean; mod: boolean }>({
    admin: false,
    mod: false,
  });
  const [newPassword, setNewPassword] = useState('');
  const [grantTier, setGrantTier] = useState<
    'donator' | 'enthusiast' | 'consumer' | ''
  >('');
  const [grantDays, setGrantDays] = useState('');
  const [selectedPatronTier, setSelectedPatronTier] = useState<
    'consumer' | 'enthusiast' | 'donator' | null
  >(null);

  // Logs tab state
  const [logPage, setLogPage] = useState(1);
  const [logSearch, setLogSearch] = useState('');
  const [logType, setLogType] = useState('');
  const [logUsername, setLogUsername] = useState('');
  const [logStart, setLogStart] = useState('');
  const [logEnd, setLogEnd] = useState('');
  const [editLogOpen, setEditLogOpen] = useState(false);
  const [selectedLog, setSelectedLog] = useState<AdminLogRow | null>(null);

  // Changelog tab state
  const [changelogModalOpen, setChangelogModalOpen] = useState(false);
  const [selectedChangelog, setSelectedChangelog] = useState<{
    _id?: string;
    version: string;
    title: string;
    description: string;
    changes: Array<{
      type: 'feature' | 'improvement' | 'bugfix' | 'breaking';
      description: string;
    }>;
    date: string;
    published: boolean;
  } | null>(null);

  // Queries
  const { data: adminStats, isLoading: statsLoading } = useQuery({
    queryKey: ['adminStats'],
    queryFn: getAdminStatsFn,
    enabled: isAdmin,
    staleTime: 30_000,
  });

  const { data: users, isLoading: usersLoading } = useQuery({
    queryKey: ['adminUsers', userPage, searchTerm],
    queryFn: () => getAdminUsersFn({ page: userPage, search: searchTerm }),
    enabled: isAdmin && selectedTab === 'users',
    staleTime: 30_000,
  });

  const { data: adminLogs, isLoading: logsLoading } = useQuery({
    queryKey: [
      'adminLogs',
      logPage,
      logSearch,
      logType,
      logUsername,
      logStart,
      logEnd,
    ],
    queryFn: () =>
      searchAdminLogsFn({
        page: logPage,
        limit: 20,
        search: logSearch || undefined,
        type: logType || undefined,
        username: logUsername || undefined,
        start: logStart || undefined,
        end: logEnd || undefined,
      }),
    enabled: isAdmin && selectedTab === 'logs',
    staleTime: 10_000,
  });

  const { data: patronStats } = useQuery({
    queryKey: ['patronStats'],
    queryFn: getPatronStatsFn,
    enabled: isAdmin,
    staleTime: 30_000,
  }) as { data: PatronStatsResponse | undefined };

  const selectedPatronUsers =
    patronStats?.data?.users?.filter(
      (member) => member.patreon?.tier === selectedPatronTier
    ) ?? [];

  const { data: changelogs, isLoading: changelogsLoading } = useQuery({
    queryKey: ['adminChangelogs'],
    queryFn: getAdminChangelogsFn,
    enabled: isAdmin && selectedTab === 'changelogs',
    staleTime: 30_000,
  });

  const { data: igdbDumpStatus, isLoading: igdbDumpStatusLoading } = useQuery({
    queryKey: ['adminIgdbDumpStatus'],
    queryFn: getIgdbDumpSyncStatusFn,
    enabled: isAdmin && selectedTab === 'system',
    staleTime: 5_000,
    refetchInterval: (query) => {
      const status = query.state.data as IIgdbDumpSyncStatus | undefined;
      return status?.isRunning ? 5_000 : 30_000;
    },
  });

  const { data: vndbDumpStatus, isLoading: vndbDumpStatusLoading } = useQuery({
    queryKey: ['adminVndbDumpStatus'],
    queryFn: getVndbDumpSyncStatusFn,
    enabled: isAdmin && selectedTab === 'system',
    staleTime: 5_000,
    refetchInterval: (query) => {
      const status = query.state.data as IVndbDumpSyncStatus | undefined;
      return status?.isRunning ? 5_000 : 30_000;
    },
  });

  const { data: jitenBackfillStatus } = useQuery({
    queryKey: ['adminJitenBackfillStatus'],
    queryFn: getJitenDifficultyBackfillStatusFn,
    enabled: isAdmin && selectedTab === 'system',
    staleTime: 2_000,
    refetchInterval: (query) => {
      const status = query.state.data as IJitenBackfillStatus | undefined;
      return status?.running ? 2_000 : false;
    },
  });

  const { data: bannedUsers, isLoading: bannedUsersLoading } = useQuery({
    queryKey: ['adminBannedUsers', bannedUsersPage, bannedUsersType],
    queryFn: () =>
      getAdminBannedUsersFn({
        page: bannedUsersPage,
        limit: 50,
        type: bannedUsersType,
      }),
    enabled: isAdmin && selectedTab === 'bans',
    staleTime: 10_000,
  }) as { data: IAdminBannedUsersResponse | undefined; isLoading: boolean };

  const { data: activityBackfillStatus } = useQuery({
    queryKey: ['adminActivityBackfillStatus'],
    queryFn: getActivityBackfillStatusFn,
    enabled: isAdmin && selectedTab === 'system',
    staleTime: 2_000,
    refetchInterval: (query) => {
      const status = query.state.data as IActivityBackfillStatus | undefined;
      return status?.running ? 2_000 : false;
    },
  });

  // Mutations
  const recalcMutation = useMutation({
    mutationFn: recalculateStatsFn,
    onSuccess: (data, request) => {
      if (request.type === 'xp' && request.dryRun) {
        toast.success(
          `XP v3 preview: ${data.results.updatedLogs} logs, XP delta ${data.results.xpDelta}`
        );
      } else {
        toast.success(
          `${request.type === 'streaks' ? 'Streaks' : 'XP v3'} recalculated`
        );
      }
      queryClient.invalidateQueries({ queryKey: ['adminStats'] });
    },
    onError: () => toast.error('Recalculation failed'),
  });

  const syncManabeIdsMutation = useMutation({
    mutationFn: syncManabeIdsFn,
    onSuccess: (data) => {
      toast.success(data.message || 'Manabe IDs synced successfully');
      queryClient.invalidateQueries({ queryKey: ['adminLogs'] });
    },
    onError: () => toast.error('Failed to sync Manabe IDs'),
  });

  const markUntrackedMutation = useMutation({
    mutationFn: () => adminMarkUntrackedToInProgressFn(),
    onSuccess: (data) => {
      toast.success(
        `Created ${data.created}, updated ${data.updated}, ${data.completed} completed, ${data.inProgress} in progress`
      );
      queryClient.invalidateQueries({ queryKey: ['adminLogs'] });
      queryClient.invalidateQueries({ queryKey: ['adminStats'] });
    },
    onError: () => toast.error('Failed to mark untracked logs'),
  });

  const syncMeilisearchMutation = useMutation({
    mutationFn: () => forceSyncMeilisearchFn(true),
    onSuccess: () => {
      toast.success('Meilisearch indexes synced successfully');
    },
    onError: () => toast.error('Failed to sync Meilisearch indexes'),
  });

  const triggerIgdbDumpSyncMutation = useMutation({
    mutationFn: ({ force = false }: { force?: boolean } = {}) =>
      triggerIgdbDumpSyncFn(force),
    onSuccess: (data) => {
      toast.success(data.message);
      queryClient.invalidateQueries({ queryKey: ['adminIgdbDumpStatus'] });
    },
    onError: () => toast.error('Failed to start IGDB dump sync'),
  });

  const triggerVndbDumpSyncMutation = useMutation({
    mutationFn: ({ force = false }: { force?: boolean } = {}) =>
      triggerVndbDumpSyncFn(force),
    onSuccess: (data) => {
      toast.success(data.message);
      queryClient.invalidateQueries({ queryKey: ['adminVndbDumpStatus'] });
    },
    onError: () => toast.error('Failed to start VNDB dump sync'),
  });

  const deleteUserMutation = useMutation({
    mutationFn: deleteUserFn,
    onSuccess: () => {
      toast.success('User deleted');
      queryClient.invalidateQueries({ queryKey: ['adminUsers'] });
      queryClient.invalidateQueries({ queryKey: ['adminStats'] });
    },
    onError: () => toast.error('Failed to delete user'),
  });

  const updateUserMutation = useMutation({
    mutationFn: ({ userId, roles }: { userId: string; roles: string[] }) =>
      adminUpdateUserFn(userId, { roles }),
    onSuccess: () => {
      toast.success('User updated');
      setEditUserOpen(false);
      setSelectedUser(null);
      queryClient.invalidateQueries({ queryKey: ['adminUsers'] });
      queryClient.invalidateQueries({ queryKey: ['adminStats'] });
    },
    onError: () => toast.error('Failed to update user'),
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({ userId, password }: { userId: string; password: string }) =>
      adminResetPasswordFn(userId, password),
    onSuccess: () => {
      toast.success('Password reset');
      setNewPassword('');
    },
    onError: () => toast.error('Failed to reset password'),
  });

  const setPatreonMutation = useMutation({
    mutationFn: ({
      userId,
      tier,
      days,
    }: {
      userId: string;
      tier: 'donator' | 'enthusiast' | 'consumer' | null;
      days?: number;
    }) => adminSetPatreonStatusFn(userId, { tier, days }),
    onSuccess: (data) => {
      toast.success(data.message || 'Patreon status updated');
      setGrantTier('');
      setGrantDays('');
      queryClient.invalidateQueries({ queryKey: ['patronStats'] });
    },
    onError: () => toast.error('Failed to update patreon status'),
  });

  const syncPatreonMutation = useMutation({
    mutationFn: syncPatreonMembersFn,
    onSuccess: (data) => {
      toast.success(data.message);
      queryClient.invalidateQueries({ queryKey: ['patronStats'] });
    },
    onError: () => toast.error('Failed to sync Patreon members'),
  });

  const updateLogMutation = useMutation({
    mutationFn: ({
      logId,
      payload,
    }: {
      logId: string;
      payload: Partial<IUpdateLogRequest>;
    }) => adminUpdateLogFn(logId, payload),
    onSuccess: () => {
      toast.success('Log updated');
      setEditLogOpen(false);
      setSelectedLog(null);
      queryClient.invalidateQueries({ queryKey: ['adminLogs'] });
    },
    onError: () => toast.error('Failed to update log'),
  });

  const deleteLogMutation = useMutation({
    mutationFn: (logId: string) => adminDeleteLogFn(logId),
    onSuccess: () => {
      toast.success('Log deleted');
      queryClient.invalidateQueries({ queryKey: ['adminLogs'] });
      queryClient.invalidateQueries({ queryKey: ['adminStats'] });
    },
    onError: () => toast.error('Failed to delete log'),
  });

  const createChangelogMutation = useMutation({
    mutationFn: createChangelogFn,
    onSuccess: () => {
      toast.success('Changelog created');
      setChangelogModalOpen(false);
      setSelectedChangelog(null);
      queryClient.invalidateQueries({ queryKey: ['adminChangelogs'] });
      queryClient.invalidateQueries({ queryKey: ['changelogs'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: () => toast.error('Failed to create changelog'),
  });

  const updateChangelogMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Parameters<typeof updateChangelogFn>[1];
    }) => updateChangelogFn(id, payload),
    onSuccess: () => {
      toast.success('Changelog updated');
      setChangelogModalOpen(false);
      setSelectedChangelog(null);
      queryClient.invalidateQueries({ queryKey: ['adminChangelogs'] });
      queryClient.invalidateQueries({ queryKey: ['changelogs'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: () => toast.error('Failed to update changelog'),
  });

  const deleteChangelogMutation = useMutation({
    mutationFn: (id: string) => deleteChangelogFn(id),
    onSuccess: () => {
      toast.success('Changelog deleted');
      queryClient.invalidateQueries({ queryKey: ['adminChangelogs'] });
      queryClient.invalidateQueries({ queryKey: ['changelogs'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: () => toast.error('Failed to delete changelog'),
  });

  const backfillAchievementsMutation = useMutation({
    mutationFn: adminBackfillAchievementsFn,
    onSuccess: (data) => {
      toast.success(data.message);
    },
    onError: () => toast.error('Failed to backfill achievements'),
  });

  const backfillRankingHistoryMutation = useMutation({
    mutationFn: adminBackfillRankingHistoryFn,
    onSuccess: (data) => {
      toast.success(data.message);
    },
    onError: () => toast.error('Failed to backfill ranking history'),
  });

  const backfillRankAchievementsMutation = useMutation({
    mutationFn: adminBackfillRankAchievementsFn,
    onSuccess: (data) => {
      toast.success(data.message);
    },
    onError: () => toast.error('Failed to backfill rank achievements'),
  });

  const backfillActivityMutation = useMutation({
    mutationFn: adminTriggerActivityBackfillFn,
    onSuccess: (data) => {
      toast.success(data.message);
      queryClient.invalidateQueries({
        queryKey: ['adminActivityBackfillStatus'],
      });
    },
    onError: () => toast.error('Failed to start activity feed backfill'),
  });

  const backfillJitenDifficultyMutation = useMutation({
    mutationFn: (force: boolean) =>
      adminTriggerJitenDifficultyBackfillFn(force),
    onSuccess: (data) => {
      toast.success(data.message);
      queryClient.invalidateQueries({ queryKey: ['adminJitenBackfillStatus'] });
    },
    onError: () => toast.error('Failed to start Jiten difficulty backfill'),
  });

  const formatUptime = (days: number) => {
    const d = Math.floor(days);
    const h = Math.floor((days - d) * 24);
    return `${d}d ${h}h`;
  };

  const formatDateTime = (value?: string | Date | null) => {
    if (!value) return 'Never';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Unknown';
    return date.toLocaleString();
  };

  const formatUnixTimestamp = (value: number | null) => {
    if (!value) return 'N/A';
    const millis = value > 10_000_000_000 ? value : value * 1000;
    const date = new Date(millis);
    if (Number.isNaN(date.getTime())) return 'Unknown';
    return date.toLocaleString();
  };

  const moveChangelogChange = (index: number, direction: -1 | 1) => {
    if (!selectedChangelog) return;

    const targetIndex = index + direction;
    if (
      targetIndex < 0 ||
      targetIndex >= selectedChangelog.changes.length
    ) {
      return;
    }

    const changes = [...selectedChangelog.changes];
    [changes[index], changes[targetIndex]] = [
      changes[targetIndex],
      changes[index],
    ];
    setSelectedChangelog({ ...selectedChangelog, changes });
  };

  // Gate
  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-4xl font-bold text-error mb-4">Access Denied</h1>
          <p className="text-base-content/70">
            You don't have permission to access this page.
          </p>
        </div>
      </div>
    );
  }

  if (statsLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <Spinner size="lg" className="text-primary" />
          <p className="mt-4 text-base-content/70">
            Loading admin dashboard...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-base-200 pt-20">
      <div className="container mx-auto px-4 py-8 max-w-7xl">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-base-content mb-2">
            Admin Dashboard
          </h1>
          <p className="text-base-content/70">
            Manage users, monitor system health, and analyze platform metrics
          </p>
        </div>

        <div role="tablist" className="tabs tabs-border mb-8">
          <button
            className={`tab ${selectedTab === 'overview' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('overview')}
          >
            <svg
              className="w-5 h-5 mr-2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
              />
            </svg>
            Overview
          </button>
          <button
            className={`tab ${selectedTab === 'users' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('users')}
          >
            <Users className="w-5 h-5 mr-2" />
            Users
          </button>
          <button
            className={`tab ${selectedTab === 'bans' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('bans')}
          >
            <ShieldAlert className="w-5 h-5 mr-2" />
            {t('bans.tab')}
          </button>
          <button
            className={`tab ${selectedTab === 'logs' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('logs')}
          >
            <svg
              className="w-5 h-5 mr-2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            Logs
          </button>
          <button
            className={`tab ${selectedTab === 'requests' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('requests')}
          >
            <svg
              className="w-5 h-5 mr-2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 4v16m8-8H4"
              />
            </svg>
            Requests
          </button>
          <button
            className={`tab ${selectedTab === 'reports' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('reports')}
          >
            <Flag className="w-5 h-5 mr-2" />
            {t('reports:queue.title')}
          </button>
          <button
            className={`tab ${selectedTab === 'media' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('media')}
          >
            <svg
              className="w-5 h-5 mr-2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
              />
            </svg>
            Media
          </button>
          <button
            className={`tab ${selectedTab === 'changelogs' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('changelogs')}
          >
            <svg
              className="w-5 h-5 mr-2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"
              />
            </svg>
            Changelogs
          </button>
          <button
            className={`tab ${selectedTab === 'notifications' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('notifications')}
          >
            <Bell className="w-5 h-5 mr-2" />
            {t('notifications.tab')}
          </button>
          <button
            className={`tab ${selectedTab === 'system' ? 'tab-active' : ''}`}
            onClick={() => setSelectedTab('system')}
          >
            <svg
              className="w-5 h-5 mr-2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
            System
          </button>
        </div>

        {selectedTab === 'requests' && <MediaRequestQueue />}

        {selectedTab === 'reports' && <ReportQueue />}

        {selectedTab === 'media' && <MediaEditPanel />}

        {selectedTab === 'notifications' && <AdminNotificationPanel />}

        {selectedTab === 'bans' && (
          <section className="card surface">
            <div className="card-body gap-5">
              <div>
                <h2 className="card-title">{t('bans.title')}</h2>
                <p className="mt-1 text-sm text-base-content/70">
                  {t('bans.description')}
                </p>
              </div>

              <div className="join">
                {(['all', 'ranking', 'site'] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`join-item btn btn-sm ${bannedUsersType === type ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => {
                      setBannedUsersType(type);
                      setBannedUsersPage(1);
                    }}
                  >
                    {t(`bans.filters.${type}`)}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('bans.username')}</th>
                      <th>{t('bans.banType')}</th>
                      <th>{t('moderation.banReason')}</th>
                      <th>{t('bans.updatedAt')}</th>
                      <th>{t('bans.action')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bannedUsersLoading ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center">
                          <Spinner size="md" />
                        </td>
                      </tr>
                    ) : bannedUsers?.users.length ? (
                      bannedUsers.users.map((row) => (
                        <tr key={row._id}>
                          <td className="font-medium">{row.username}</td>
                          <td>
                            <div className="flex flex-wrap gap-2">
                              {row.rankingBanned && (
                                <span className="badge badge-warning">
                                  {t('bans.filters.ranking')}
                                </span>
                              )}
                              {row.banned && (
                                <span className="badge badge-error">
                                  {t('bans.filters.site')}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="max-w-sm truncate" title={row.banReason}>
                            {row.banReason || '-'}
                          </td>
                          <td>
                            {row.updatedAt
                              ? formatAdminDate(row.updatedAt)
                              : '-'}
                          </td>
                          <td>
                            <Link
                              className="btn btn-ghost btn-sm"
                              to={`/user/${encodeURIComponent(row.username)}/moderation`}
                            >
                              {t('bans.openModeration')}
                            </Link>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-base-content/70">
                          {t('bans.empty')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {(bannedUsers?.totalPages ?? 0) > 1 && (
                <div className="flex justify-center">
                  <div className="join">
                    <button
                      type="button"
                      className="join-item btn btn-sm"
                      disabled={bannedUsersPage <= 1}
                      onClick={() => setBannedUsersPage((page) => page - 1)}
                    >
                      «
                    </button>
                    <span className="join-item btn btn-sm btn-ghost">
                      {t('bans.page', {
                        page: bannedUsersPage,
                        totalPages: bannedUsers?.totalPages ?? 1,
                      })}
                    </span>
                    <button
                      type="button"
                      className="join-item btn btn-sm"
                      disabled={bannedUsersPage >= (bannedUsers?.totalPages ?? 1)}
                      onClick={() => setBannedUsersPage((page) => page + 1)}
                    >
                      »
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {selectedTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="card surface">
                <div className="card-body">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center">
                      <svg
                        className="w-6 h-6 text-primary"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                        />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-sm font-medium text-base-content/70">
                        {selectedPatronTier ? (
                          <dialog className="modal modal-bottom sm:modal-middle modal-open">
                            <div className="modal-box max-w-6xl">
                              <div className="flex items-start justify-between gap-4 mb-4">
                                <div>
                                  <h3 className="text-xl font-bold">
                                    {PATRON_TIER_LABELS[selectedPatronTier]}{' '}
                                    Members
                                  </h3>
                                  <p className="text-sm text-base-content/70">
                                    {numberWithCommas(
                                      selectedPatronUsers.length
                                    )}{' '}
                                    active supporter
                                    {selectedPatronUsers.length === 1
                                      ? ''
                                      : 's'}
                                  </p>
                                </div>
                                <button
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => setSelectedPatronTier(null)}
                                >
                                  Close
                                </button>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="table table-zebra">
                                  <thead>
                                    <tr>
                                      <th>User</th>
                                      <th>Member Since</th>
                                      <th>Account Created</th>
                                      <th>XP</th>
                                      <th>Status</th>
                                      <th>Last Checked</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {selectedPatronUsers.length > 0 ? (
                                      selectedPatronUsers.map((member) => (
                                        <tr key={member._id}>
                                          <td className="font-medium">
                                            <Link
                                              to={`/user/${member.username}`}
                                              className="link link-primary"
                                            >
                                              {member.username}
                                            </Link>
                                          </td>
                                          <td>
                                            {formatAdminDate(
                                              member.patreon?.memberSince ??
                                                null
                                            )}
                                          </td>
                                          <td>
                                            {formatAdminDate(member.createdAt)}
                                          </td>
                                          <td>
                                            {numberWithCommas(
                                              member.stats?.userXp ?? 0
                                            )}
                                          </td>
                                          <td>
                                            <span
                                              className={`badge ${member.patreon?.isActive ? 'badge-success' : 'badge-ghost'}`}
                                            >
                                              {member.patreon?.isActive
                                                ? 'Active'
                                                : 'Inactive'}
                                            </span>
                                          </td>
                                          <td>
                                            {formatAdminDate(
                                              member.patreon?.lastChecked ??
                                                null
                                            )}
                                          </td>
                                        </tr>
                                      ))
                                    ) : (
                                      <tr>
                                        <td
                                          colSpan={6}
                                          className="text-center py-8 text-base-content/70"
                                        >
                                          No members found in this tier.
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                            <form method="dialog" className="modal-backdrop">
                              <button
                                onClick={() => setSelectedPatronTier(null)}
                              >
                                close
                              </button>
                            </form>
                          </dialog>
                        ) : null}
                        Total Users
                      </h3>
                      <p className="text-2xl font-bold">
                        {numberWithCommas(adminStats?.totalUsers || 0)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="card surface">
                <div className="card-body">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-success/10 rounded-lg flex items-center justify-center">
                      <svg
                        className="w-6 h-6 text-success"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-sm font-medium text-base-content/70">
                        Active Users
                      </h3>
                      <p className="text-2xl font-bold">
                        {numberWithCommas(adminStats?.activeUsers || 0)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="card surface">
                <div className="card-body">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-info/10 rounded-lg flex items-center justify-center">
                      <svg
                        className="w-6 h-6 text-info"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                        />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-sm font-medium text-base-content/70">
                        Total Logs
                      </h3>
                      <p className="text-2xl font-bold">
                        {numberWithCommas(adminStats?.totalLogs || 0)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="card surface">
                <div className="card-body">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-warning/10 rounded-lg flex items-center justify-center">
                      <svg
                        className="w-6 h-6 text-warning"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-sm font-medium text-base-content/70">
                        Total Hours
                      </h3>
                      <p className="text-2xl font-bold">
                        {numberWithCommas(
                          Math.round(adminStats?.totalHours || 0)
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="card surface">
                <div className="card-body">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center">
                      <svg
                        className="w-6 h-6 text-primary"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-sm font-medium text-base-content/70">
                        Paid Users
                      </h3>
                      <p className="text-2xl font-bold">
                        {numberWithCommas(patronStats?.data?.total || 0)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="card surface">
                <div className="card-body">
                  <h3 className="card-title mb-4">Top Users</h3>
                  <div className="space-y-3">
                    {adminStats?.topUsers?.map(
                      (
                        u: {
                          username: string;
                          totalXp?: number;
                          totalHours?: number;
                        },
                        index: number
                      ) => (
                        <div
                          key={u.username}
                          className="flex items-center justify-between p-3 surface-muted"
                        >
                          <div className="flex items-center gap-3">
                            <div
                              // Gold/silver/bronze are the medal colours, not
                              // brand colours: they must stay the same on
                              // every theme, so raw palette values are correct
                              // here.
                              className={`w-8 h-8 rounded-full flex items-center justify-center text-white font-bold ${index === 0 ? 'bg-yellow-500' : index === 1 ? 'bg-gray-400' : 'bg-orange-500'}`}
                            >
                              {index + 1}
                            </div>
                            <span className="font-medium">{u.username}</span>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-bold">
                              {numberWithCommas(u.totalXp ?? 0)} XP
                            </p>
                            <p className="text-xs text-base-content/70">
                              {(u.totalHours ?? 0).toFixed(1)} hours
                            </p>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                </div>
              </div>
              <div className="card surface">
                <div className="card-body">
                  <h3 className="card-title mb-4">Paid Users Breakdown</h3>
                  <div className="space-y-3">
                    <div className="flex justify-end">
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => syncPatreonMutation.mutate()}
                        disabled={syncPatreonMutation.isPending}
                      >
                        {syncPatreonMutation.isPending ? (
                          <Spinner size="xs" />
                        ) : null}
                        Sync Patreon Members
                      </button>
                    </div>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between p-3 surface-muted text-left transition hover:bg-base-300 cursor-pointer"
                      onClick={() => setSelectedPatronTier('consumer')}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center bg-secondary text-secondary-content font-bold">
                          C
                        </div>
                        <span className="font-medium">Consumer</span>
                      </div>
                      <span className="text-lg font-bold">
                        {numberWithCommas(
                          patronStats?.data?.byTier?.consumer || 0
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between p-3 surface-muted text-left transition hover:bg-base-300 cursor-pointer"
                      onClick={() => setSelectedPatronTier('enthusiast')}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center bg-info text-info-content font-bold">
                          E
                        </div>
                        <span className="font-medium">Enthusiast</span>
                      </div>
                      <span className="text-lg font-bold">
                        {numberWithCommas(
                          patronStats?.data?.byTier?.enthusiast || 0
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between p-3 surface-muted text-left transition hover:bg-base-300 cursor-pointer"
                      onClick={() => setSelectedPatronTier('donator')}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center bg-success text-success-content font-bold">
                          D
                        </div>
                        <span className="font-medium">Donator</span>
                      </div>
                      <span className="text-lg font-bold">
                        {numberWithCommas(
                          patronStats?.data?.byTier?.donator || 0
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
              <div className="card surface">
                <div className="card-body">
                  <h3 className="card-title mb-4">System Health</h3>
                  <div className="space-y-4">
                    {(() => {
                      const mem = adminStats?.systemStats?.memoryUsage ?? 0;
                      const databaseTotal =
                        adminStats?.systemStats?.databaseSizeBytes ??
                        adminStats?.systemStats?.diskUsage ??
                        0;
                      const databaseData =
                        adminStats?.systemStats?.databaseDataSizeBytes ?? 0;
                      const databaseStorage =
                        adminStats?.systemStats?.databaseStorageSizeBytes ?? 0;
                      const databaseIndex =
                        adminStats?.systemStats?.databaseIndexSizeBytes ?? 0;
                      const uptime = adminStats?.systemStats?.uptime ?? 0;
                      return (
                        <>
                          <div>
                            <div className="flex justify-between text-sm mb-1">
                              <span>Memory Usage</span>
                              <span>{mem.toFixed(1)}%</span>
                            </div>
                            <progress
                              className="progress progress-primary w-full"
                              value={mem}
                              max={100}
                            ></progress>
                          </div>
                          <div className="surface-muted p-3 space-y-2">
                            <div className="flex justify-between">
                              <span>Database Size</span>
                              <span className="font-mono">
                                {formatBytes(databaseTotal)}
                              </span>
                            </div>
                            <div className="flex justify-between text-xs opacity-80">
                              <span>Data</span>
                              <span className="font-mono">
                                {formatBytes(databaseData)}
                              </span>
                            </div>
                            <div className="flex justify-between text-xs opacity-80">
                              <span>Storage</span>
                              <span className="font-mono">
                                {formatBytes(databaseStorage)}
                              </span>
                            </div>
                            <div className="flex justify-between text-xs opacity-80">
                              <span>Indexes</span>
                              <span className="font-mono">
                                {formatBytes(databaseIndex)}
                              </span>
                            </div>
                          </div>
                          <div className="surface-muted p-3">
                            <div className="flex justify-between">
                              <span>Uptime</span>
                              <span className="font-mono">
                                {formatUptime(uptime)}
                              </span>
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {selectedTab === 'users' && (
          <>
            <div className="space-y-6">
              <div className="card surface">
                <div className="card-body">
                  <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
                    <div className="w-full max-w-md">
                      <input
                        type="text"
                        placeholder="Search users..."
                        className="input w-full"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        className="btn btn-warning btn-sm"
                        onClick={() =>
                          recalcMutation.mutate({ type: 'streaks' })
                        }
                        disabled={recalcMutation.isPending}
                      >
                        {recalcMutation.isPending ? (
                          <Spinner size="sm" />
                        ) : (
                          'Recalc Streaks'
                        )}
                      </button>
                      <button
                        className="btn btn-info btn-sm"
                        onClick={() =>
                          recalcMutation.mutate({ type: 'xp', dryRun: true })
                        }
                        disabled={recalcMutation.isPending}
                      >
                        {recalcMutation.isPending ? (
                          <Spinner size="sm" />
                        ) : (
                          'Preview XP v3'
                        )}
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => syncManabeIdsMutation.mutate()}
                        disabled={syncManabeIdsMutation.isPending}
                      >
                        {syncManabeIdsMutation.isPending ? (
                          <Spinner size="sm" />
                        ) : (
                          'Sync Manabe IDs'
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="card surface">
                <div className="card-body">
                  <div className="overflow-x-auto">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Username</th>
                          <th>Role</th>
                          <th>XP</th>
                          <th>Hours</th>
                          <th>Created</th>
                          <th>Last Activity</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {usersLoading ? (
                          <tr>
                            <td colSpan={7} className="text-center py-8">
                              <Spinner size="md" />
                            </td>
                          </tr>
                        ) : (
                          users?.users?.map((row: AdminUserRow) => {
                            const role = Array.isArray(row.roles)
                              ? row.roles.includes('admin')
                                ? 'admin'
                                : row.roles.includes('mod')
                                  ? 'mod'
                                  : 'user'
                              : row.roles;
                            return (
                              <tr key={row._id}>
                                <td>
                                  <div className="font-medium">
                                    {row.username}
                                  </div>
                                </td>
                                <td>
                                  <div
                                    className={`badge ${role === 'admin' ? 'badge-error' : role === 'mod' ? 'badge-warning' : 'badge-ghost'}`}
                                  >
                                    {role}
                                  </div>
                                </td>
                                <td>
                                  {numberWithCommas(row.stats?.userXp ?? 0)}
                                </td>
                                <td>
                                  {numberWithCommas(row.stats?.userHours ?? 0)}
                                </td>
                                <td>
                                  {new Date(row.createdAt).toLocaleDateString()}
                                </td>
                                <td>
                                  {row.lastActivity
                                    ? new Date(
                                        row.lastActivity
                                      ).toLocaleDateString()
                                    : 'Never'}
                                </td>
                                <td>
                                  <div className="flex gap-2">
                                    <button
                                      className="btn btn-ghost btn-xs"
                                      onClick={() => {
                                        setSelectedUser({
                                          _id: row._id,
                                          username: row.username,
                                          roles: row.roles,
                                        });
                                        const arr = Array.isArray(row.roles)
                                          ? row.roles
                                          : [row.roles];
                                        setEditRoles({
                                          admin: arr.includes('admin'),
                                          mod: arr.includes('mod'),
                                        });
                                        setEditUserOpen(true);
                                      }}
                                    >
                                      Edit
                                    </button>
                                    {role !== 'admin' && (
                                      <button
                                        className="btn btn-error btn-xs"
                                        onClick={async () => {
                                          if (
                                            await confirmDialog(`Delete ${row.username}?`, { destructive: true })
                                          )
                                            deleteUserMutation.mutate(row._id);
                                        }}
                                        disabled={deleteUserMutation.isPending}
                                      >
                                        Delete
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-center mt-6">
                    <div className="join">
                      <button
                        className="join-item btn btn-sm"
                        disabled={userPage === 1}
                        onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                      >
                        «
                      </button>
                      <button className="join-item btn btn-sm">
                        Page {userPage}
                      </button>
                      <button
                        className="join-item btn btn-sm"
                        onClick={() => setUserPage((p) => p + 1)}
                      >
                        »
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {editUserOpen && selectedUser && (
              <dialog className="modal modal-bottom sm:modal-middle" open>
                <div className="modal-box max-w-xl">
                  <h3 className="font-bold text-xl">Edit User</h3>
                  <div className="mt-1 mb-4 text-sm">
                    <span className="badge badge-ghost">
                      {selectedUser.username}
                    </span>
                  </div>

                  <div className="space-y-6">
                    <fieldset className="fieldset">
                      <legend className="fieldset-legend">Roles</legend>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="label cursor-pointer justify-between gap-3 surface-muted p-3">
                          <span>Moderator</span>
                          <input
                            type="checkbox"
                            className="toggle toggle-info toggle-sm"
                            checked={editRoles.mod}
                            onChange={(e) =>
                              setEditRoles((r) => ({
                                ...r,
                                mod: e.target.checked,
                              }))
                            }
                          />
                        </label>
                        <label className="label cursor-pointer justify-between gap-3 surface-muted p-3">
                          <span>Admin</span>
                          <input
                            type="checkbox"
                            className="toggle toggle-error toggle-sm"
                            checked={editRoles.admin}
                            onChange={(e) =>
                              setEditRoles((r) => ({
                                ...r,
                                admin: e.target.checked,
                              }))
                            }
                          />
                        </label>
                      </div>
                      <div className="mt-3 flex justify-end">
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            const roles: string[] = ['user'];
                            if (editRoles.mod) roles.push('mod');
                            if (editRoles.admin) roles.push('admin');
                            updateUserMutation.mutate({
                              userId: selectedUser._id,
                              roles,
                            });
                          }}
                          disabled={updateUserMutation.isPending}
                        >
                          {updateUserMutation.isPending ? (
                            <Spinner size="sm" />
                          ) : (
                            <span className="inline-flex items-center gap-2">
                              <svg
                                className="w-4 h-4"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth="2"
                                  d="M5 13l4 4L19 7"
                                />
                              </svg>
                              Save roles
                            </span>
                          )}
                        </button>
                      </div>
                    </fieldset>

                    <div className="divider">Password</div>

                    <fieldset className="fieldset">
                      <legend className="fieldset-legend">
                        Reset Password
                      </legend>
                      <div className="join w-full">
                        <label className="floating-label join-item flex-1">
                          <input
                            type="password"
                            className="input w-full"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder=" "
                          />
                          <span>New password</span>
                        </label>
                        <button
                          className="join-item btn btn-warning btn-sm"
                          onClick={() => {
                            if (newPassword.length < 6) {
                              toast.error(
                                'Password must be at least 6 characters'
                              );
                              return;
                            }
                            resetPasswordMutation.mutate({
                              userId: selectedUser._id,
                              password: newPassword,
                            });
                          }}
                          disabled={resetPasswordMutation.isPending}
                        >
                          {resetPasswordMutation.isPending ? (
                            <Spinner size="sm" />
                          ) : (
                            <span className="inline-flex items-center gap-2">
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="h-5 w-5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                                />
                              </svg>
                              Reset
                            </span>
                          )}
                        </button>
                      </div>
                      <p className="text-xs text-base-content/70 mt-1">
                        Min 6 characters.
                      </p>
                    </fieldset>

                    <div className="divider">Patreon</div>

                    <fieldset className="fieldset">
                      <legend className="fieldset-legend">
                        Patreon Status
                      </legend>
                      <div className="space-y-3">
                        <Field label={'Tier'}>
                          <DropdownSelect
                            className="select w-full"
                            value={grantTier}
                            onChange={(e) =>
                              setGrantTier(
                                e.target.value as
                                  | 'donator'
                                  | 'enthusiast'
                                  | 'consumer'
                                  | ''
                              )
                            }
                          >
                            <option value="">Remove / None</option>
                            <option value="donator">Donator</option>
                            <option value="enthusiast">Enthusiast</option>
                            <option value="consumer">Consumer</option>
                          </DropdownSelect>
                        </Field>
                        {grantTier && (
                          <Field
                            label={'Duration (days)'}
                            aside={'Leave empty for indefinite'}
                          >
                            <input
                              type="number"
                              min="1"
                              className="input w-full"
                              placeholder="e.g. 30"
                              value={grantDays}
                              onChange={(e) => setGrantDays(e.target.value)}
                            />
                          </Field>
                        )}
                        <div className="flex justify-end">
                          <button
                            className={`btn btn-sm ${
                              grantTier ? 'btn-warning' : 'btn-error'
                            }`}
                            type="button"
                            onClick={() => {
                              if (!selectedUser) return;
                              setPatreonMutation.mutate({
                                userId: selectedUser._id,
                                tier: grantTier || null,
                                days: grantDays ? Number(grantDays) : undefined,
                              });
                            }}
                            disabled={setPatreonMutation.isPending}
                          >
                            {setPatreonMutation.isPending ? (
                              <Spinner size="sm" />
                            ) : grantTier ? (
                              'Grant Tier'
                            ) : (
                              'Remove Status'
                            )}
                          </button>
                        </div>
                      </div>
                    </fieldset>

                    <div className="modal-action">
                      <button
                        className="btn"
                        onClick={() => {
                          setEditUserOpen(false);
                          setSelectedUser(null);
                          setNewPassword('');
                          setGrantTier('');
                          setGrantDays('');
                        }}
                      >
                        Close
                      </button>
                    </div>
                  </div>
                </div>
                <form method="dialog" className="modal-backdrop">
                  <button onClick={() => setEditUserOpen(false)}>close</button>
                </form>
              </dialog>
            )}
          </>
        )}

        {selectedTab === 'logs' && (
          <div className="space-y-6">
            <div className="card surface">
              <div className="card-body">
                <h3 className="card-title mb-4">Log Management</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
                  <input
                    type="text"
                    className="input"
                    placeholder="Search text..."
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                  />
                  <input
                    type="text"
                    className="input"
                    placeholder="Username"
                    value={logUsername}
                    onChange={(e) => setLogUsername(e.target.value)}
                  />
                  <DropdownSelect
                    className="select"
                    value={logType}
                    onChange={(e) => setLogType(e.target.value)}
                  >
                    <option value="">All types</option>
                    <option>anime</option>
                    <option>manga</option>
                    <option>reading</option>
                    <option>vn</option>
                    <option>video</option>
                    <option>movie</option>
                    <option>tv show</option>
                    <option>audio</option>
                  </DropdownSelect>
                  <DatePickerInput
                    value={logStart}
                    onChange={setLogStart}
                  />
                  <DatePickerInput
                    value={logEnd}
                    onChange={setLogEnd}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="btn btn-primary btn-sm sm:btn-md"
                      onClick={() => setLogPage(1)}
                    >
                      Search
                    </button>
                    <button
                      className="btn btn-ghost btn-sm sm:btn-md"
                      onClick={() => {
                        setLogSearch('');
                        setLogUsername('');
                        setLogType('');
                        setLogStart('');
                        setLogEnd('');
                        setLogPage(1);
                      }}
                    >
                      Reset
                    </button>
                    <button
                      className="btn btn-warning btn-sm whitespace-nowrap"
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            'Convert logs with media to in_progress or completed based on totals?'
                          )
                        ) {
                          markUntrackedMutation.mutate();
                        }
                      }}
                    >
                      <Play className="h-4 w-4" />
                      <span className="hidden sm:inline">Mark Progress</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="card surface">
              <div className="card-body">
                <div className="overflow-x-auto">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>User</th>
                        <th>Type</th>
                        <th>Description</th>
                        <th>Min</th>
                        <th>Ep</th>
                        <th>Pages</th>
                        <th>Chars</th>
                        <th>XP</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logsLoading ? (
                        <tr>
                          <td colSpan={10} className="text-center py-8">
                            <Spinner size="md" />
                          </td>
                        </tr>
                      ) : (
                        <>
                          {adminLogs?.logs?.map((log: AdminLogRow) => (
                            <tr key={log._id}>
                              <td>{new Date(log.date).toLocaleDateString()}</td>
                              <td>{log.username ?? log.user}</td>
                              <td>
                                <div className="badge badge-ghost">
                                  {log.type}
                                </div>
                              </td>
                              <td
                                className="max-w-[24rem] truncate"
                                title={log.description}
                              >
                                {log.description}
                              </td>
                              <td>{log.time ?? 0}</td>
                              <td>{log.episodes ?? 0}</td>
                              <td>{log.pages ?? 0}</td>
                              <td>{log.chars ?? 0}</td>
                              <td>{log.xp ?? 0}</td>
                              <td>
                                <div className="flex gap-2">
                                  <button
                                    className="btn btn-ghost btn-xs"
                                    onClick={() => {
                                      setSelectedLog(log);
                                      setEditLogOpen(true);
                                    }}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    className="btn btn-error btn-xs"
                                    onClick={async () => {
                                      if (await confirmDialog('Delete this log?', { destructive: true }))
                                        deleteLogMutation.mutate(log._id);
                                    }}
                                    disabled={deleteLogMutation.isPending}
                                  >
                                    Delete
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="flex justify-center mt-6">
                  <div className="join">
                    <button
                      className="join-item btn btn-sm"
                      disabled={logPage === 1}
                      onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                    >
                      «
                    </button>
                    <button className="join-item btn btn-sm">
                      Page {adminLogs?.page ?? logPage} /{' '}
                      {adminLogs?.totalPages ?? 1}
                    </button>
                    <button
                      className="join-item btn btn-sm"
                      disabled={
                        adminLogs && adminLogs.page >= adminLogs.totalPages
                      }
                      onClick={() => setLogPage((p) => p + 1)}
                    >
                      »
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {editLogOpen && selectedLog && (
              <dialog className="modal modal-bottom sm:modal-middle" open>
                <div className="modal-box">
                  <h3 className="font-bold text-lg mb-2">Edit Log</h3>
                  <p className="text-sm text-base-content/70 mb-4">
                    {selectedLog.username ?? selectedLog.user} ·{' '}
                    {selectedLog.type}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <Field label={'Description'}>
                      <input
                        type="text"
                        className="input"
                        defaultValue={selectedLog.description}
                        onChange={(e) =>
                          setSelectedLog((l) =>
                            l ? { ...l, description: e.target.value } : l
                          )
                        }
                      />
                    </Field>
                    <Field label={'Date'}>
                      <DatePickerInput
                        value={
                          selectedLog.date
                            ? toLocalDateInputValue(new Date(selectedLog.date))
                            : ''
                        }
                        required
                        onChange={(dateOnly) =>
                          setSelectedLog((l) => {
                            if (!l) return l;
                            const reference = l.date
                              ? new Date(l.date)
                              : new Date();
                            return {
                              ...l,
                              date: buildLocalDateWithTime(
                                dateOnly,
                                reference
                              ).toISOString(),
                            };
                          })
                        }
                      />
                    </Field>
                    <Field label={'Minutes'}>
                      <input
                        type="number"
                        className="input"
                        value={selectedLog.time || ''}
                        onChange={(e) =>
                          setSelectedLog((l) =>
                            l ? { ...l, time: Number(e.target.value) } : l
                          )
                        }
                      />
                    </Field>
                    <Field label={'Episodes'}>
                      <input
                        type="number"
                        className="input"
                        value={selectedLog.episodes || ''}
                        onChange={(e) =>
                          setSelectedLog((l) =>
                            l ? { ...l, episodes: Number(e.target.value) } : l
                          )
                        }
                      />
                    </Field>
                    {(selectedLog.type === 'manga' ||
                      selectedLog.type === 'light-novel') && (
                      <Field label={'Volume'}>
                        <input
                          type="number"
                          className="input"
                          value={selectedLog.volume || ''}
                          onChange={(e) =>
                            setSelectedLog((l) =>
                              l ? { ...l, volume: Number(e.target.value) } : l
                            )
                          }
                        />
                      </Field>
                    )}
                    <Field label={'Pages'}>
                      <input
                        type="number"
                        className="input"
                        value={selectedLog.pages || ''}
                        onChange={(e) =>
                          setSelectedLog((l) =>
                            l ? { ...l, pages: Number(e.target.value) } : l
                          )
                        }
                      />
                    </Field>
                    <Field label={'Characters'}>
                      <input
                        type="number"
                        className="input"
                        value={selectedLog.chars || ''}
                        onChange={(e) =>
                          setSelectedLog((l) =>
                            l ? { ...l, chars: Number(e.target.value) } : l
                          )
                        }
                      />
                    </Field>
                  </div>
                  <div className="modal-action">
                    <button
                      className="btn btn-primary"
                      onClick={() => {
                        if (!selectedLog) return;
                        const payload: Partial<IUpdateLogRequest> = {
                          description: selectedLog.description,
                          time: selectedLog.time,
                          episodes: selectedLog.episodes,
                          volume: selectedLog.volume,
                          pages: selectedLog.pages,
                          chars: selectedLog.chars,
                          date: selectedLog.date
                            ? new Date(selectedLog.date)
                            : undefined,
                        };
                        updateLogMutation.mutate({
                          logId: selectedLog._id,
                          payload,
                        });
                      }}
                      disabled={updateLogMutation.isPending}
                    >
                      {updateLogMutation.isPending ? (
                        <Spinner size="sm" />
                      ) : (
                        'Save'
                      )}
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        setEditLogOpen(false);
                        setSelectedLog(null);
                      }}
                    >
                      Close
                    </button>
                  </div>
                </div>
                <form method="dialog" className="modal-backdrop">
                  <button onClick={() => setEditLogOpen(false)}>close</button>
                </form>
              </dialog>
            )}
          </div>
        )}

        {selectedTab === 'changelogs' && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-bold">Changelog Management</h2>
              <button
                className="btn btn-primary"
                onClick={() => {
                  setSelectedChangelog({
                    version: '',
                    title: '',
                    description: '',
                    changes: [{ type: 'feature', description: '' }],
                    date: (() => {
                      const d = new Date();
                      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                    })(),
                    published: false,
                  });
                  setChangelogModalOpen(true);
                }}
              >
                <svg
                  className="w-5 h-5 mr-2"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M12 4v16m8-8H4"
                  />
                </svg>
                New Changelog
              </button>
            </div>

            <div className="card surface">
              <div className="card-body">
                {changelogsLoading ? (
                  <div className="text-center py-8">
                    <Spinner size="md" />
                  </div>
                ) : changelogs && changelogs.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Version</th>
                          <th>Title</th>
                          <th>Date</th>
                          <th>Changes</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {changelogs.map(
                          (changelog: {
                            _id: string;
                            version: string;
                            title: string;
                            description?: string;
                            changes: Array<{
                              type:
                                | 'feature'
                                | 'improvement'
                                | 'bugfix'
                                | 'breaking';
                              description: string;
                            }>;
                            date: Date;
                            published: boolean;
                          }) => (
                            <tr key={changelog._id}>
                              <td>
                                <span className="badge badge-neutral">
                                  {changelog.version}
                                </span>
                              </td>
                              <td className="max-w-xs truncate">
                                {changelog.title}
                              </td>
                              <td>
                                {new Date(changelog.date).toLocaleDateString(
                                  undefined,
                                  { timeZone: 'UTC' }
                                )}
                              </td>
                              <td>
                                <span className="text-sm text-base-content/70">
                                  {changelog.changes.length} change
                                  {changelog.changes.length !== 1 ? 's' : ''}
                                </span>
                              </td>
                              <td>
                                {changelog.published ? (
                                  <span className="badge badge-success">
                                    Published
                                  </span>
                                ) : (
                                  <span className="badge badge-ghost">
                                    Draft
                                  </span>
                                )}
                              </td>
                              <td>
                                <div className="flex gap-2">
                                  <button
                                    className="btn btn-ghost btn-xs"
                                    onClick={() => {
                                      setSelectedChangelog({
                                        _id: changelog._id,
                                        version: changelog.version,
                                        title: changelog.title,
                                        description:
                                          changelog.description || '',
                                        changes: changelog.changes,
                                        date: new Date(changelog.date)
                                          .toISOString()
                                          .split('T')[0],
                                        published: changelog.published,
                                      });
                                      setChangelogModalOpen(true);
                                    }}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    className="btn btn-ghost btn-xs"
                                    onClick={() => {
                                      if (changelog._id) {
                                        updateChangelogMutation.mutate({
                                          id: changelog._id,
                                          payload: {
                                            published: !changelog.published,
                                          },
                                        });
                                      }
                                    }}
                                    disabled={updateChangelogMutation.isPending}
                                  >
                                    {changelog.published
                                      ? 'Unpublish'
                                      : 'Publish'}
                                  </button>
                                  <button
                                    className="btn btn-error btn-xs"
                                    onClick={async () => {
                                      if (
                                        await confirmDialog(
                                          `Delete changelog ${changelog.version}?`
                                        , { destructive: true })
                                      ) {
                                        deleteChangelogMutation.mutate(
                                          changelog._id
                                        );
                                      }
                                    }}
                                    disabled={deleteChangelogMutation.isPending}
                                  >
                                    Delete
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="text-center py-8 text-base-content/70">
                    <p>No changelogs yet. Create your first one!</p>
                  </div>
                )}
              </div>
            </div>

            {changelogModalOpen && selectedChangelog && (
              <dialog className="modal modal-bottom sm:modal-middle" open>
                <div className="modal-box max-w-3xl">
                  <h3 className="font-bold text-lg mb-4">
                    {selectedChangelog._id ? 'Edit Changelog' : 'New Changelog'}
                  </h3>
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <Field label={'Version *'}>
                        <input
                          type="text"
                          className="input"
                          placeholder="v1.0.0"
                          value={selectedChangelog.version}
                          onChange={(e) =>
                            setSelectedChangelog({
                              ...selectedChangelog,
                              version: e.target.value,
                            })
                          }
                        />
                      </Field>
                      <Field label={'Date *'}>
                        <DatePickerInput
                          value={
                            selectedChangelog.date &&
                            selectedChangelog.date.length === 10
                              ? selectedChangelog.date
                              : new Date(selectedChangelog.date)
                                  .toISOString()
                                  .split('T')[0]
                          }
                          required
                          onChange={(date) =>
                            setSelectedChangelog({
                              ...selectedChangelog,
                              date,
                            })
                          }
                        />
                      </Field>
                    </div>

                    <Field label={'Title *'} className="w-full">
                      <input
                        type="text"
                        className="input w-full"
                        placeholder="New Features and Improvements"
                        value={selectedChangelog.title}
                        onChange={(e) =>
                          setSelectedChangelog({
                            ...selectedChangelog,
                            title: e.target.value,
                          })
                        }
                      />
                    </Field>

                    <Field label={'Description (optional)'} className="w-full">
                      <textarea
                        className="textarea h-20 w-full"
                        placeholder="Brief summary of this release..."
                        value={selectedChangelog.description}
                        onChange={(e) =>
                          setSelectedChangelog({
                            ...selectedChangelog,
                            description: e.target.value,
                          })
                        }
                      />
                    </Field>

                    <div>
                      <div className="flex justify-between items-center mb-2">
                        <span className="font-medium">Changes *</span>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setSelectedChangelog({
                              ...selectedChangelog,
                              changes: [
                                ...selectedChangelog.changes,
                                { type: 'feature', description: '' },
                              ],
                            })
                          }
                        >
                          + Add Change
                        </button>
                      </div>
                      <p className="text-sm text-base-content/70 mb-2">
                        Use the arrow buttons to set the display order.
                      </p>
                      <div className="space-y-2 max-h-80 overflow-y-auto">
                        {selectedChangelog.changes.map((change, index) => (
                          <div key={index} className="flex gap-2 items-start">
                            <DropdownSelect
                              className="select select-sm"
                              value={change.type}
                              onChange={(e) => {
                                const newChanges = [
                                  ...selectedChangelog.changes,
                                ];
                                newChanges[index].type = e.target.value as
                                  | 'feature'
                                  | 'improvement'
                                  | 'bugfix'
                                  | 'breaking';
                                setSelectedChangelog({
                                  ...selectedChangelog,
                                  changes: newChanges,
                                });
                              }}
                            >
                              <option value="feature">Feature</option>
                              <option value="improvement">Improvement</option>
                              <option value="bugfix">Bug Fix</option>
                              <option value="breaking">Breaking</option>
                            </DropdownSelect>
                            <div className="flex flex-col gap-1">
                              <Button
                                appearance="ghost"
                                size="xs"
                                shape="square"
                                aria-label={`Move change ${index + 1} up`}
                                title="Move change up"
                                disabled={index === 0}
                                onClick={() => moveChangelogChange(index, -1)}
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                appearance="ghost"
                                size="xs"
                                shape="square"
                                aria-label={`Move change ${index + 1} down`}
                                title="Move change down"
                                disabled={
                                  index === selectedChangelog.changes.length - 1
                                }
                                onClick={() => moveChangelogChange(index, 1)}
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                            <input
                              type="text"
                              className="input input-sm flex-1"
                              placeholder="Description of change..."
                              value={change.description}
                              onChange={(e) => {
                                const newChanges = [
                                  ...selectedChangelog.changes,
                                ];
                                newChanges[index].description = e.target.value;
                                setSelectedChangelog({
                                  ...selectedChangelog,
                                  changes: newChanges,
                                });
                              }}
                            />
                            {selectedChangelog.changes.length > 1 && (
                              <button
                                className="btn btn-ghost btn-sm btn-square"
                                onClick={() => {
                                  const newChanges =
                                    selectedChangelog.changes.filter(
                                      (_, i) => i !== index
                                    );
                                  setSelectedChangelog({
                                    ...selectedChangelog,
                                    changes: newChanges,
                                  });
                                }}
                              >
                                ×
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <label className="label cursor-pointer justify-start gap-3">
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={selectedChangelog.published}
                        onChange={(e) =>
                          setSelectedChangelog({
                            ...selectedChangelog,
                            published: e.target.checked,
                          })
                        }
                      />
                      <span>Publish immediately</span>
                    </label>
                  </div>

                  <div className="modal-action">
                    <button
                      className="btn"
                      onClick={() => {
                        setChangelogModalOpen(false);
                        setSelectedChangelog(null);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      className="btn btn-primary"
                      onClick={() => {
                        if (
                          !selectedChangelog.version ||
                          !selectedChangelog.title
                        ) {
                          toast.error('Version and title are required');
                          return;
                        }
                        if (
                          selectedChangelog.changes.some((c) => !c.description)
                        ) {
                          toast.error('All changes must have descriptions');
                          return;
                        }
                        if (selectedChangelog._id) {
                          updateChangelogMutation.mutate({
                            id: selectedChangelog._id,
                            payload: {
                              version: selectedChangelog.version,
                              title: selectedChangelog.title,
                              description:
                                selectedChangelog.description || undefined,
                              changes: selectedChangelog.changes,
                              date: new Date(selectedChangelog.date),
                              published: selectedChangelog.published,
                            },
                          });
                        } else {
                          createChangelogMutation.mutate({
                            version: selectedChangelog.version,
                            title: selectedChangelog.title,
                            description:
                              selectedChangelog.description || undefined,
                            changes: selectedChangelog.changes,
                            date: new Date(selectedChangelog.date),
                            published: selectedChangelog.published,
                          });
                        }
                      }}
                      disabled={
                        createChangelogMutation.isPending ||
                        updateChangelogMutation.isPending
                      }
                    >
                      {selectedChangelog._id ? 'Update' : 'Create'}
                    </button>
                  </div>
                </div>
                <form method="dialog" className="modal-backdrop">
                  <button
                    onClick={() => {
                      setChangelogModalOpen(false);
                      setSelectedChangelog(null);
                    }}
                  >
                    close
                  </button>
                </form>
              </dialog>
            )}
          </div>
        )}

        {selectedTab === 'system' && (
          <div className="space-y-6">
            <FeatureFlagsCard />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="card surface">
                <div className="card-body">
                  <h3 className="card-title mb-4">System Actions</h3>
                  <div className="space-y-3">
                    <button
                      className="btn btn-warning w-full"
                      onClick={() => recalcMutation.mutate({ type: 'streaks' })}
                      disabled={recalcMutation.isPending}
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                        />
                      </svg>
                      Recalculate All Streaks
                    </button>
                    <button
                      className="btn btn-info w-full"
                      onClick={() =>
                        recalcMutation.mutate({ type: 'xp', dryRun: true })
                      }
                      disabled={recalcMutation.isPending}
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M13 10V3L4 14h7v7l9-11h-7z"
                        />
                      </svg>
                      Preview XP v3 Recalculation
                    </button>
                    <button
                      className="btn btn-info w-full"
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            'This rewrites every log and user total with XP v3. Run the preview and database backup first. Continue?'
                          )
                        ) {
                          recalcMutation.mutate({ type: 'xp' });
                        }
                      }}
                      disabled={recalcMutation.isPending}
                    >
                      Apply XP v3 Recalculation
                    </button>
                    <button
                      className="btn btn-success w-full"
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            'This grants newly eligible achievements without revoking existing ones. This may take a while. Continue?'
                          )
                        ) {
                          backfillAchievementsMutation.mutate();
                        }
                      }}
                      disabled={backfillAchievementsMutation.isPending}
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      {backfillAchievementsMutation.isPending
                        ? 'Backfilling Achievements...'
                        : 'Backfill All Achievements'}
                    </button>
                    <button
                      className="btn btn-info w-full"
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            'This reconstructs weekly global + monthly ranking snapshots from all historical logs. Run this once to seed the ranking-over-time graph. This may take a while. Continue?'
                          )
                        ) {
                          backfillRankingHistoryMutation.mutate();
                        }
                      }}
                      disabled={backfillRankingHistoryMutation.isPending}
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z"
                        />
                      </svg>
                      {backfillRankingHistoryMutation.isPending
                        ? 'Backfilling Ranking History...'
                        : 'Backfill Ranking History'}
                    </button>
                    <button
                      className="btn btn-info w-full"
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            'This replays every completed Sunday-to-Saturday week and awards Top 10 / Podium / King / Consistent to the users who earned them. Run this once to repair the weeks the cron scored with the wrong window. Nothing already granted is duplicated or revoked. This may take a while. Continue?'
                          )
                        ) {
                          backfillRankAchievementsMutation.mutate();
                        }
                      }}
                      disabled={backfillRankAchievementsMutation.isPending}
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z"
                        />
                      </svg>
                      {backfillRankAchievementsMutation.isPending
                        ? 'Backfilling Rank Achievements...'
                        : 'Backfill Rank Achievements'}
                    </button>
                    <button
                      className="btn btn-info w-full"
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            'This creates activity feed entries for all historical logs with known dates. It preserves each log date and privacy setting, and can be run again without creating duplicates. This runs in the background. Continue?'
                          )
                        ) {
                          backfillActivityMutation.mutate();
                        }
                      }}
                      disabled={
                        backfillActivityMutation.isPending ||
                        activityBackfillStatus?.running
                      }
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      {activityBackfillStatus?.running
                        ? `Backfilling Activity... ${activityBackfillStatus.processed}/${activityBackfillStatus.total}`
                        : 'Backfill Activity Feed'}
                    </button>
                    {activityBackfillStatus &&
                      !activityBackfillStatus.running &&
                      activityBackfillStatus.finishedAt && (
                        <p className="text-xs text-base-content/70 -mt-2">
                          Last activity backfill:{' '}
                          {activityBackfillStatus.created} created,{' '}
                          {activityBackfillStatus.existing} already present,{' '}
                          {activityBackfillStatus.skipped} skipped
                          {activityBackfillStatus.error
                            ? `: error: ${activityBackfillStatus.error}`
                            : ''}
                        </p>
                      )}
                    <button
                      className="btn btn-info w-full"
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            "Downloads Jiten's full deck catalogue and re-tags the cached difficulty on every linkable media, so the difficulty XP bonus and the consumed-difficulty (comfort) signal work across all history. Runs in the background and takes well under a minute. Continue?"
                          )
                        ) {
                          backfillJitenDifficultyMutation.mutate(true);
                        }
                      }}
                      disabled={
                        backfillJitenDifficultyMutation.isPending ||
                        jitenBackfillStatus?.running
                      }
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M13 10V3L4 14h7v7l9-11h-7z"
                        />
                      </svg>
                      {jitenBackfillStatus?.running
                        ? `Backfilling Difficulty... ${jitenBackfillStatus.processed}/${jitenBackfillStatus.total} (${jitenBackfillStatus.matched} matched)`
                        : 'Backfill Jiten Difficulty'}
                    </button>
                    {jitenBackfillStatus &&
                      !jitenBackfillStatus.running &&
                      jitenBackfillStatus.finishedAt && (
                        <p className="text-xs text-base-content/70 -mt-2">
                          Last difficulty backfill:{' '}
                          {jitenBackfillStatus.matched} matched /{' '}
                          {jitenBackfillStatus.processed} processed
                          {jitenBackfillStatus.error
                            ? `: error: ${jitenBackfillStatus.error}`
                            : ''}
                        </p>
                      )}
                    <button className="btn btn-secondary w-full">
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                        />
                      </svg>
                      Export User Data
                    </button>
                    <button
                      className="btn btn-accent w-full"
                      onClick={() => syncMeilisearchMutation.mutate()}
                      disabled={syncMeilisearchMutation.isPending}
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                        />
                      </svg>
                      {syncMeilisearchMutation.isPending
                        ? 'Syncing...'
                        : 'Force Sync Meilisearch'}
                    </button>
                    <button
                      className="btn btn-primary w-full"
                      onClick={() =>
                        triggerIgdbDumpSyncMutation.mutate({ force: false })
                      }
                      disabled={
                        triggerIgdbDumpSyncMutation.isPending ||
                        Boolean(igdbDumpStatus?.isRunning)
                      }
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                        />
                      </svg>
                      {triggerIgdbDumpSyncMutation.isPending
                        ? 'Starting IGDB Sync...'
                        : igdbDumpStatus?.isRunning
                          ? 'IGDB Sync Running...'
                          : 'Run IGDB Dump Sync'}
                    </button>
                    <button
                      className="btn btn-warning w-full"
                      onClick={() =>
                        triggerIgdbDumpSyncMutation.mutate({ force: true })
                      }
                      disabled={
                        triggerIgdbDumpSyncMutation.isPending ||
                        Boolean(igdbDumpStatus?.isRunning)
                      }
                    >
                      <svg
                        className="w-5 h-5 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M12 6v12m-6-6h12"
                        />
                      </svg>
                      {triggerIgdbDumpSyncMutation.isPending
                        ? 'Starting Force Sync...'
                        : igdbDumpStatus?.isRunning
                          ? 'IGDB Sync Running...'
                          : 'Force IGDB Full Resync'}
                    </button>
                  </div>
                </div>
              </div>
              <div className="card surface">
                <div className="card-body">
                  <h3 className="card-title mb-4">Database Stats</h3>
                  <div className="stats stats-vertical shadow-sm w-full">
                    <div className="stat">
                      <div className="stat-title">Database Size</div>
                      <div className="stat-value text-lg">2.4 GB</div>
                    </div>
                    <div className="stat">
                      <div className="stat-title">Collections</div>
                      <div className="stat-value text-lg">5</div>
                    </div>
                    <div className="stat">
                      <div className="stat-title">Indexes</div>
                      <div className="stat-value text-lg">12</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="card surface lg:col-span-2">
                <div className="card-body">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="card-title">IGDB Dump Sync Status</h3>
                    {igdbDumpStatusLoading ? (
                      <Spinner size="sm" />
                    ) : igdbDumpStatus?.isRunning ? (
                      <span className="badge badge-warning">Running</span>
                    ) : igdbDumpStatus?.lastError ? (
                      <span className="badge badge-error">Last Run Failed</span>
                    ) : (
                      <span className="badge badge-success">Idle</span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 text-sm">
                      <p>
                        <span className="font-semibold">Message: </span>
                        {igdbDumpStatus?.currentMessage ||
                          'No status available'}
                      </p>
                      <p>
                        <span className="font-semibold">Current phase: </span>
                        {igdbDumpStatus?.currentPhase || 'idle'}
                      </p>
                      <p>
                        <span className="font-semibold">Last trigger: </span>
                        {igdbDumpStatus?.lastTrigger || 'unknown'}
                      </p>
                      <p>
                        <span className="font-semibold">Last started: </span>
                        {formatDateTime(igdbDumpStatus?.lastStartedAt)}
                      </p>
                      <p>
                        <span className="font-semibold">Last finished: </span>
                        {formatDateTime(igdbDumpStatus?.lastFinishedAt)}
                      </p>
                      <p>
                        <span className="font-semibold">Last successful: </span>
                        {formatDateTime(igdbDumpStatus?.lastSuccessfulAt)}
                      </p>
                      {igdbDumpStatus?.lastError ? (
                        <p className="text-error">
                          <span className="font-semibold">Last error: </span>
                          {igdbDumpStatus.lastError}
                        </p>
                      ) : null}
                    </div>

                    <div className="stats stats-vertical shadow-sm w-full">
                      <div className="stat">
                        <div className="stat-title">Rows Scanned</div>
                        <div className="stat-value text-lg">
                          {igdbDumpStatus?.counters?.scanned || 0}
                        </div>
                      </div>
                      <div className="stat">
                        <div className="stat-title">Rows Upserted</div>
                        <div className="stat-value text-lg text-success">
                          {igdbDumpStatus?.counters?.upserted || 0}
                        </div>
                      </div>
                      <div className="stat">
                        <div className="stat-title">Rows Skipped</div>
                        <div className="stat-value text-lg text-info">
                          {igdbDumpStatus?.counters?.skipped || 0}
                        </div>
                      </div>
                      <div className="stat">
                        <div className="stat-title">Rows Failed</div>
                        <div className="stat-value text-lg text-error">
                          {igdbDumpStatus?.counters?.failed || 0}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto mt-4">
                    <table className="table table-sm">
                      <thead>
                        <tr>
                          <th>Endpoint</th>
                          <th>File</th>
                          <th>Updated At</th>
                          <th>Schema Version</th>
                          <th>Processed At</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(['games', 'genres', 'platforms'] as const).map(
                          (endpoint) => {
                            const endpointStatus =
                              igdbDumpStatus?.dumps?.[endpoint];
                            return (
                              <tr key={endpoint}>
                                <td className="font-medium capitalize">
                                  {endpoint}
                                </td>
                                <td>{endpointStatus?.fileName || 'N/A'}</td>
                                <td>
                                  {formatUnixTimestamp(
                                    endpointStatus?.updatedAt ?? null
                                  )}
                                </td>
                                <td>
                                  {endpointStatus?.schemaVersion || 'N/A'}
                                </td>
                                <td>
                                  {formatDateTime(
                                    endpointStatus?.processedAt || null
                                  )}
                                </td>
                              </tr>
                            );
                          }
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="card surface lg:col-span-2">
                <div className="card-body">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="card-title">VNDB Dump Sync Status</h3>
                    {vndbDumpStatusLoading ? (
                      <Spinner size="sm" />
                    ) : vndbDumpStatus?.isRunning ? (
                      <span className="badge badge-warning">Running</span>
                    ) : vndbDumpStatus?.lastError ? (
                      <span className="badge badge-error">Last Run Failed</span>
                    ) : (
                      <span className="badge badge-success">Idle</span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-3 mb-4">
                    <button
                      className="btn btn-primary"
                      onClick={() =>
                        triggerVndbDumpSyncMutation.mutate({ force: false })
                      }
                      disabled={
                        triggerVndbDumpSyncMutation.isPending ||
                        Boolean(vndbDumpStatus?.isRunning)
                      }
                    >
                      <svg
                        className="w-4 h-4 mr-1"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                        />
                      </svg>
                      {triggerVndbDumpSyncMutation.isPending
                        ? 'Starting...'
                        : vndbDumpStatus?.isRunning
                          ? 'Running...'
                          : 'Run VNDB Dump Sync'}
                    </button>
                    <button
                      className="btn btn-warning"
                      onClick={() =>
                        triggerVndbDumpSyncMutation.mutate({ force: true })
                      }
                      disabled={
                        triggerVndbDumpSyncMutation.isPending ||
                        Boolean(vndbDumpStatus?.isRunning)
                      }
                    >
                      <svg
                        className="w-4 h-4 mr-1"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M12 6v12m-6-6h12"
                        />
                      </svg>
                      {triggerVndbDumpSyncMutation.isPending
                        ? 'Starting Force Sync...'
                        : vndbDumpStatus?.isRunning
                          ? 'Running...'
                          : 'Force VNDB Full Resync'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 text-sm">
                      <p>
                        <span className="font-semibold">Message: </span>
                        {vndbDumpStatus?.currentMessage ||
                          'No status available'}
                      </p>
                      <p>
                        <span className="font-semibold">Current phase: </span>
                        {vndbDumpStatus?.currentPhase || 'idle'}
                      </p>
                      <p>
                        <span className="font-semibold">Last trigger: </span>
                        {vndbDumpStatus?.lastTrigger || 'unknown'}
                      </p>
                      <p>
                        <span className="font-semibold">Last dump file: </span>
                        {vndbDumpStatus?.lastDumpFileName || 'None'}
                      </p>
                      <p>
                        <span className="font-semibold">Last started: </span>
                        {formatDateTime(vndbDumpStatus?.lastStartedAt)}
                      </p>
                      <p>
                        <span className="font-semibold">Last finished: </span>
                        {formatDateTime(vndbDumpStatus?.lastFinishedAt)}
                      </p>
                      <p>
                        <span className="font-semibold">Last successful: </span>
                        {formatDateTime(vndbDumpStatus?.lastSuccessfulAt)}
                      </p>
                      {vndbDumpStatus?.lastError ? (
                        <p className="text-error">
                          <span className="font-semibold">Last error: </span>
                          {vndbDumpStatus.lastError}
                        </p>
                      ) : null}
                    </div>

                    <div className="stats stats-vertical shadow-sm w-full">
                      <div className="stat">
                        <div className="stat-title">Rows Scanned</div>
                        <div className="stat-value text-lg">
                          {vndbDumpStatus?.counters?.scanned || 0}
                        </div>
                      </div>
                      <div className="stat">
                        <div className="stat-title">Rows Upserted</div>
                        <div className="stat-value text-lg text-success">
                          {vndbDumpStatus?.counters?.upserted || 0}
                        </div>
                      </div>
                      <div className="stat">
                        <div className="stat-title">Rows Skipped</div>
                        <div className="stat-value text-lg text-info">
                          {vndbDumpStatus?.counters?.skipped || 0}
                        </div>
                      </div>
                      <div className="stat">
                        <div className="stat-title">Rows Failed</div>
                        <div className="stat-value text-lg text-error">
                          {vndbDumpStatus?.counters?.failed || 0}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default AdminScreen;
