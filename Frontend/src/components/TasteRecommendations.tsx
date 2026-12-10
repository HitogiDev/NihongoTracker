import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BookOpen, Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { getTasteRecommendationsFn } from '../api/mediaSocialApi';
import { useNativePageState } from '../native/useNativePageState';
import { useUserDataStore } from '../store/userData';
import {
  ITasteRecommendationItem,
  TasteRecommendationFilters,
  TasteRecommendationSort,
  TasteRecommendationType,
} from '../types';
import DropdownSelect from './ui/DropdownSelect';
import MultiSelectDropdown from './ui/MultiSelectDropdown';
import { BTN } from './ui/buttons';
import QueryError from './ui/QueryError';
import Spinner from './ui/Spinner';

function itemTitle(item: ITasteRecommendationItem): string {
  return item.title.contentTitleEnglish || item.title.contentTitleRomaji || item.title.contentTitleNative;
}

const TYPES: TasteRecommendationType[] = ['vn', 'anime', 'manga', 'light-novel'];
const SORTS: TasteRecommendationSort[] = ['match', 'rating', 'popularity'];
const MIN_SCORES = [0, 6, 7, 7.5, 8, 8.5, 9];
const MAX_GENRES = 5;
const EMPTY_FILTERS: TasteRecommendationFilters = {
  genres: [],
  minScore: 0,
  sort: 'match',
  hideListed: false,
};

/** "For you": titles that match the taste of the titles the user logged. */
function TasteRecommendations({ limit }: { limit: number }) {
  const { t } = useTranslation(['media', 'common']);
  const { user } = useUserDataStore();
  const blurAdult = user?.settings?.blurAdultContent ?? true;
  const [type, setType] = useNativePageState<TasteRecommendationType>('recommendations:tasteType', () => 'vn');
  const [filters, setFilters] = useNativePageState<TasteRecommendationFilters>(
    'recommendations:tasteFilters',
    () => EMPTY_FILTERS,
  );
  const query = useQuery({
    queryKey: ['tasteRecommendations', type, filters, limit],
    queryFn: () => getTasteRecommendationsFn(type, filters, limit),
    staleTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
  const isVn = type === 'vn';
  const hasFilters = filters.genres.length > 0 || filters.minScore > 0 || filters.hideListed;
  // Keep the genre list while new results load, but not the genres of another type.
  const genreSource = query.isPlaceholderData ? [] : (query.data?.availableGenres ?? []);
  const genreOptions = [...new Set([...filters.genres, ...genreSource])].map((genre) => ({
    value: genre,
    label: genre,
  }));

  const changeType = (value: TasteRecommendationType) => {
    setType(value);
    // Genres differ between VNDB and AniList, so they reset with the type.
    setFilters((current) => ({ ...current, genres: [] }));
  };

  let content;
  if (query.isLoading) {
    content = (
      <div className="flex justify-center py-16" aria-busy="true">
        <Spinner size="lg" />
      </div>
    );
  } else if (query.isError) {
    content = <QueryError error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  } else if (!query.data || query.data.items.length === 0) {
    content = (
      <div className="surface-muted rounded-box flex flex-col items-center gap-2 px-4 py-10 text-center">
        <BookOpen className="h-8 w-8 text-base-content/40" />
        <p className="font-medium">
          {query.data?.basedOn && hasFilters
            ? t('tasteRecommendations.noFilterMatches')
            : query.data?.basedOn
              ? t('tasteRecommendations.noMatches')
              : isVn
                ? t('tasteRecommendations.noHistory')
                : t('tasteRecommendations.noHistoryAnilist')}
        </p>
      </div>
    );
  } else {
    content = <TasteGrid data={query.data.items} blurAdult={blurAdult} basedOn={query.data.basedOn} isVn={isVn} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="join">
          {TYPES.map((value) => (
            <button
              key={value}
              type="button"
              className={type === value ? BTN.segmentActive : BTN.segment}
              aria-pressed={type === value}
              onClick={() => changeType(value)}
            >
              {t(`common:mediaTypes.${value}`)}
            </button>
          ))}
        </div>
        <MultiSelectDropdown
          size="sm"
          label={
            filters.genres.length === 0
              ? t('tasteRecommendations.filters.allGenres')
              : t('tasteRecommendations.filters.genresCount', {
                  count: filters.genres.length,
                })
          }
          options={genreOptions}
          value={filters.genres}
          onChange={(genres) => setFilters({ ...filters, genres: genres.slice(0, MAX_GENRES) })}
          selectAllLabel={t('levelRecommendations.filters.selectAll')}
          selectNoneLabel={t('levelRecommendations.filters.selectNone')}
        />
        <DropdownSelect
          className="btn-sm w-32"
          aria-label={t('tasteRecommendations.filters.minScore')}
          value={filters.minScore}
          onChange={(event) => setFilters({ ...filters, minScore: Number(event.target.value) })}
        >
          {MIN_SCORES.map((score) => (
            <option key={score} value={score}>
              {score === 0
                ? t('tasteRecommendations.filters.anyScore')
                : t('tasteRecommendations.filters.scoreAtLeast', {
                    score: score.toFixed(1),
                  })}
            </option>
          ))}
        </DropdownSelect>
        <DropdownSelect
          className="btn-sm w-40"
          aria-label={t('tasteRecommendations.filters.sort')}
          value={filters.sort}
          onChange={(event) =>
            setFilters({
              ...filters,
              sort: event.target.value as TasteRecommendationSort,
            })
          }
        >
          {SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(`tasteRecommendations.sorts.${sort}`)}
            </option>
          ))}
        </DropdownSelect>
        <label className="flex h-8 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="checkbox checkbox-primary checkbox-sm"
            checked={filters.hideListed}
            onChange={(event) => setFilters({ ...filters, hideListed: event.target.checked })}
          />
          {t('tasteRecommendations.filters.hideListed')}
        </label>
        {hasFilters && (
          <button
            type="button"
            className={BTN.action}
            onClick={() => setFilters({ ...EMPTY_FILTERS, sort: filters.sort })}
          >
            {t('tasteRecommendations.filters.clear')}
          </button>
        )}
      </div>
      {content}
    </div>
  );
}

function TasteGrid({
  data,
  basedOn,
  blurAdult,
  isVn,
}: {
  data: ITasteRecommendationItem[];
  basedOn: number;
  blurAdult: boolean;
  isVn: boolean;
}) {
  const { t } = useTranslation('media');
  return (
    <div className="space-y-4">
      <p className="text-sm text-base-content/70">
        {isVn
          ? t('tasteRecommendations.basedOn', { count: basedOn })
          : t('tasteRecommendations.basedOnAnilist', { count: basedOn })}
      </p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
        {data.map((item) => {
          const image = item.contentImage || item.coverImage;
          const shouldBlur =
            blurAdult && (item.type === 'vn' ? item.isAdultImage : item.isAdult);
          return (
            <Link
              key={item.contentId}
              to={`/${item.type}/${encodeURIComponent(item.contentId)}`}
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
              <p className="mt-1 line-clamp-2 text-sm font-medium group-hover:underline">{itemTitle(item)}</p>
              {item.rating ? (
                <p className="inline-flex items-center gap-1 text-xs text-base-content/70">
                  <Star className="h-3 w-3" />
                  {(item.rating / 10).toFixed(1)}
                </p>
              ) : null}
              <ul className="mt-1 space-y-0.5 text-xs text-base-content/70">
                {item.reasons.map((reason) => (
                  <li key={`${reason.kind}:${reason.name}`} className="truncate" title={reason.name}>
                    {t(`tasteRecommendations.reason.${reason.kind}`, {
                      name: reason.name,
                    })}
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
