import { useQuery } from '@tanstack/react-query';
import { BookOpen, Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { getTasteRecommendationsFn } from '../api/mediaSocialApi';
import { useUserDataStore } from '../store/userData';
import { ITasteRecommendationItem } from '../types';
import QueryError from './ui/QueryError';
import Spinner from './ui/Spinner';

function itemTitle(item: ITasteRecommendationItem): string {
  return (
    item.title.contentTitleEnglish ||
    item.title.contentTitleRomaji ||
    item.title.contentTitleNative
  );
}

/** "For you": VNs that match the taste of the VNs the user logged. */
function TasteRecommendations({ limit }: { limit: number }) {
  const { t } = useTranslation('media');
  const { user } = useUserDataStore();
  const blurAdult = user?.settings?.blurAdultContent ?? true;
  const query = useQuery({
    queryKey: ['tasteRecommendations', limit],
    queryFn: () => getTasteRecommendationsFn(limit),
    staleTime: 10 * 60 * 1000,
  });

  if (query.isLoading) {
    return (
      <div className="flex justify-center py-16" aria-busy="true">
        <Spinner size="lg" />
      </div>
    );
  }
  if (query.isError) {
    return <QueryError error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  }
  const data = query.data;
  if (!data || data.items.length === 0) {
    return (
      <div className="surface-muted rounded-box flex flex-col items-center gap-2 px-4 py-10 text-center">
        <BookOpen className="h-8 w-8 text-base-content/40" />
        <p className="font-medium">
          {data?.basedOn ? t('tasteRecommendations.noMatches') : t('tasteRecommendations.noHistory')}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-base-content/70">
        {t('tasteRecommendations.basedOn', { count: data.basedOn })}
      </p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
        {data.items.map((item) => {
          const image = item.contentImage || item.coverImage;
          const shouldBlur = blurAdult && (item.isAdultImage || item.isAdult);
          return (
            <Link
              key={item.contentId}
              to={`/vn/${encodeURIComponent(item.contentId)}`}
              className="group block min-w-0"
            >
              <div className="relative aspect-[2/3] overflow-hidden rounded-field bg-base-300">
                {image ? (
                  <img
                    src={image}
                    alt=""
                    loading="lazy"
                    className={`h-full w-full object-cover transition-transform group-hover:scale-105 ${shouldBlur ? 'blur-sm' : ''}`}
                  />
                ) : null}
                <span className="badge badge-primary badge-sm absolute left-1 top-1">
                  {t('tasteRecommendations.match', { percent: item.match })}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-sm font-medium group-hover:underline">
                {itemTitle(item)}
              </p>
              {item.rating ? (
                <p className="inline-flex items-center gap-1 text-xs text-base-content/70">
                  <Star className="h-3 w-3" />
                  {(item.rating / 10).toFixed(1)}
                </p>
              ) : null}
              <ul className="mt-1 space-y-0.5 text-xs text-base-content/70">
                {item.reasons.map((reason) => (
                  <li key={`${reason.kind}:${reason.name}`} className="truncate" title={reason.name}>
                    {t(`tasteRecommendations.reason.${reason.kind}`, { name: reason.name })}
                  </li>
                ))}
              </ul>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default TasteRecommendations;
