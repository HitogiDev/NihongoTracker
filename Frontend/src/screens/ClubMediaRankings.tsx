import Spinner from '../components/ui/Spinner';
import { useOutletContext, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { TrendingUp, Calendar, History } from 'lucide-react';
import QueryError from '../components/ui/QueryError';
import { getClubMediaRankingsFn } from '../api/clubApi';
import { OutletClubMediaContextType } from '../types';
import { useState } from 'react';
import UserAvatar from '../components/UserAvatar';
import SupporterBadge from '../components/SupporterBadge';
import { useTranslation } from 'react-i18next';
import { displayNameOf } from '../utils/displayName';

export default function ClubMediaRankings() {
  const { t } = useTranslation('clubs');
  const { clubId, mediaId } = useParams<{ clubId: string; mediaId: string }>();
  const { clubMedia } = useOutletContext<OutletClubMediaContextType>();
  const [period, setPeriod] = useState<'consumption' | 'alltime'>(
    'consumption'
  );

  // Fetch club member rankings for this media
  const {
    data: clubRankingsData,
    isLoading: rankingsLoading,
    error: rankingsError,
    refetch: refetchRankings,
    isFetching: rankingsFetching,
  } = useQuery({
    queryKey: ['clubMediaRankings', clubId, mediaId, period],
    queryFn: () => getClubMediaRankingsFn(clubId!, mediaId!, period),
    enabled: !!clubId && !!mediaId && !!clubMedia,
  });

  if (!clubMedia) {
    return (
      <div className="container mx-auto px-4 py-6 max-w-6xl">
        <div className="text-center py-12 text-base-content/70">
          <h3 className="text-lg font-semibold mb-2">{t('common.loading')}</h3>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-6 max-w-6xl">
      <div className="space-y-6">
        <div className="card surface">
          <div className="card-body p-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:justify-between lg:items-center">
              <div>
                <h3 className="card-title text-lg">
                  {t('media.rankingsTitle')}
                </h3>
                <p className="text-sm text-base-content/70">
                  {t('media.rankingsSubtitle')}
                </p>
              </div>
              <div className="join">
                <button
                  className={`join-item btn btn-sm ${
                    period === 'consumption' ? 'btn-primary' : 'btn-outline'
                  }`}
                  onClick={() => setPeriod('consumption')}
                >
                  <Calendar className="w-4 h-4 mr-1" />
                  <span className="hidden sm:inline">
                    {t('media.consumptionPeriod')}
                  </span>
                  <span className="sm:hidden">{t('media.period')}</span>
                </button>
                <button
                  className={`join-item btn btn-sm ${
                    period === 'alltime' ? 'btn-primary' : 'btn-outline'
                  }`}
                  onClick={() => setPeriod('alltime')}
                >
                  <History className="w-4 h-4 mr-1" />
                  <span className="hidden sm:inline">{t('media.allTime')}</span>
                  <span className="sm:hidden">{t('media.allTime')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="card surface">
          <div className="card-body">
            <div className="mb-4">
              <p className="text-base-content/70">
                {period === 'consumption' ? (
                  <>
                    Since{' '}
                    {clubMedia?.startDate
                      ? new Date(clubMedia.startDate).toLocaleDateString()
                      : 'the start date'}
                  </>
                ) : (
                  'All time activity for this media'
                )}
              </p>
            </div>

            {rankingsLoading ? (
              <div className="flex justify-center py-8">
                <Spinner size="lg" />
              </div>
            ) : rankingsError ? (
              <QueryError
                error={rankingsError}
                onRetry={() => void refetchRankings()}
                retrying={rankingsFetching}
              />
            ) : clubRankingsData?.rankings &&
              clubRankingsData.rankings.length > 0 ? (
              <div className="space-y-3">
                {clubRankingsData.rankings.map((ranking, index) => (
                  <div
                    key={ranking.user._id}
                    className={`flex items-center justify-between p-4 rounded-lg ${
                      index < 3
                        ? 'bg-gradient-to-r from-primary/10 to-secondary/10 border border-primary/20'
                        : 'bg-base-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`badge ${
                          index === 0
                            ? 'badge-warning'
                            : index === 1
                              ? 'badge-info'
                              : index === 2
                                ? 'badge-accent'
                                : 'badge-neutral'
                        } badge-lg font-bold`}
                      >
                        {ranking.rank}
                      </div>
                      <div className="avatar">
                        <UserAvatar
                          username={ranking.user.username}
                          avatar={ranking.user.avatar}
                          containerClassName="w-10 h-10 rounded-full"
                          imageClassName="w-full h-full rounded-full object-cover"
                          fallbackClassName="w-full h-full rounded-full bg-primary/10 flex items-center justify-center"
                          textClassName="text-primary font-semibold text-sm"
                        />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-semibold">
                            {displayNameOf(ranking.user)}
                          </h4>
                          <SupporterBadge username={ranking.user.username} />
                        </div>
                        <div className="flex gap-4 text-xs text-base-content/70">
                          <span>{ranking.totalLogs} logs</span>
                          {ranking.totalEpisodes > 0 && (
                            <span>{ranking.totalEpisodes} episodes</span>
                          )}
                          {ranking.totalPages > 0 && (
                            <span>{ranking.totalPages} pages</span>
                          )}
                          {ranking.totalTime > 0 && (
                            <span>{ranking.totalTime} min</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-bold text-primary">
                        {ranking.totalXp.toLocaleString()} XP
                      </div>
                      {ranking.firstLog && (
                        <div className="text-xs text-base-content/70">
                          Since{' '}
                          {new Date(ranking.firstLog).toLocaleDateString()}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 text-base-content/70">
                <TrendingUp className="mx-auto text-4xl mb-4 opacity-50" />
                <h3 className="text-lg font-semibold mb-2">
                  {t('media.rankingsEmpty')}
                </h3>
                <p>{t('media.noLogsSincePeriod')}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
