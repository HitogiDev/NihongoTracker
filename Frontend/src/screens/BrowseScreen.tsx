import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ImageOff, RotateCcw, Search, Star, TrendingUp, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BROWSE_MEDIA_TYPES,
  browseMediaFn,
  getBrowseGenresFn,
  type BrowseMediaType,
  type BrowseParams,
  type BrowseSort,
  type IBrowseItem,
} from '../api/browseApi';
import Button from '../components/ui/Button';
import DropdownSelect from '../components/ui/DropdownSelect';
import InfiniteScrollSentinel from '../components/ui/InfiniteScrollSentinel';
import MultiSelectDropdown from '../components/ui/MultiSelectDropdown';
import PageContainer from '../components/ui/PageContainer';
import QueryError from '../components/ui/QueryError';
import { useUserDataStore } from '../store/userData';

const PAGE_SIZE = 24;
const SECTION_SIZE = 6;
const SEARCH_DEBOUNCE_MS = 350;
const FIRST_YEAR = 1970;

const DIFFICULTIES = {
  beginner: { maxJiten: 2 },
  intermediate: { minJiten: 2, maxJiten: 3 },
  advanced: { minJiten: 3, maxJiten: 4 },
  expert: { minJiten: 4 },
} as const;
type Difficulty = keyof typeof DIFFICULTIES;

const SORTS: BrowseSort[] = [
  'relevance',
  'trending',
  'popular',
  'rated',
  'easiest',
  'hardest',
];

interface Section {
  id: 'trending' | 'popular' | 'rated' | 'beginner';
  sort: BrowseSort;
  difficulty?: Difficulty;
}

const SECTIONS: Section[] = [
  { id: 'trending', sort: 'trending' },
  { id: 'popular', sort: 'popular' },
  { id: 'rated', sort: 'rated' },
  { id: 'beginner', sort: 'popular', difficulty: 'beginner' },
];

const GRID_CLASS =
  'grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6';

function mediaTypeKey(type: BrowseMediaType) {
  return type === 'tv show' ? 'tvShow' : type;
}

function itemTitle(item: IBrowseItem): string {
  return (
    item.title.contentTitleRomaji ||
    item.title.contentTitleEnglish ||
    item.title.contentTitleNative
  );
}

function parseList<T extends string>(value: string | null, allowed?: readonly T[]): T[] {
  if (!value) return [];
  const parts = value.split(',').filter(Boolean) as T[];
  return allowed ? parts.filter((part) => allowed.includes(part)) : parts;
}

function isDifficulty(value: string | null): value is Difficulty {
  return value !== null && value in DIFFICULTIES;
}

function BrowseCard({ item }: { item: IBrowseItem }) {
  const { t } = useTranslation('media');
  const { t: tCommon } = useTranslation('common');
  const blurAdult = useUserDataStore(
    (state) => state.user?.settings?.blurAdultContent ?? true
  );
  const image = item.contentImage || item.coverImage;
  const shouldBlur = blurAdult && (item.isAdultImage || item.isAdult);
  const path = `/${encodeURIComponent(item.type)}/${encodeURIComponent(item.contentId)}`;
  const title = itemTitle(item);
  const meta = [
    tCommon(`mediaTypes.${mediaTypeKey(item.type)}`),
    item.year ? String(item.year) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Link to={path} className="group block min-w-0" title={title}>
      <div className="relative aspect-[2/3] overflow-hidden rounded-box bg-base-300 shadow-sm">
        {image ? (
          <img
            src={image}
            alt=""
            loading="lazy"
            className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 ${shouldBlur ? 'blur-md' : ''}`}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <ImageOff className="h-8 w-8 text-base-content/40" />
          </div>
        )}
        {item.jitenDifficulty !== null && (
          <span className="badge badge-neutral badge-sm absolute left-2 top-2">
            {t('browse.jiten', { value: item.jitenDifficulty.toFixed(1) })}
          </span>
        )}
      </div>
      <p className="mt-2 line-clamp-2 text-sm font-semibold leading-snug group-hover:text-primary">
        {title}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-base-content/70">
        <span>{meta}</span>
        {item.rating !== null && (
          <span
            className="inline-flex items-center gap-0.5"
            title={t('browse.reviews', { count: item.reviewCount })}
          >
            <Star className="h-3 w-3 fill-warning text-warning" />
            {item.rating.toFixed(1)}
          </span>
        )}
        {item.readers > 0 && (
          <span
            className="inline-flex items-center gap-0.5"
            title={t('browse.readers', { count: item.readers })}
          >
            <Users className="h-3 w-3" />
            {item.readers}
          </span>
        )}
      </div>
    </Link>
  );
}

function SkeletonGrid({ count }: { count: number }) {
  return (
    <div className={GRID_CLASS} aria-busy="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index}>
          <div className="skeleton aspect-[2/3] w-full" />
          <div className="skeleton mt-2 h-4 w-3/4" />
        </div>
      ))}
    </div>
  );
}

function BrowseSection({
  section,
  types,
  onViewAll,
}: {
  section: Section;
  types: BrowseMediaType[];
  onViewAll: () => void;
}) {
  const { t } = useTranslation('media');
  const params: BrowseParams = {
    types,
    sort: section.sort,
    limit: SECTION_SIZE,
    ...(section.difficulty ? DIFFICULTIES[section.difficulty] : {}),
  };
  const query = useQuery({
    queryKey: ['browse', 'section', section.id, types],
    queryFn: () => browseMediaFn(params),
    staleTime: 10 * 60 * 1000,
  });

  if (query.isSuccess && query.data.items.length === 0) return null;

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-base font-bold uppercase tracking-wide">
          {t(`browse.sections.${section.id}`)}
        </h2>
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={onViewAll}
        >
          {t('browse.viewAll')}
        </button>
      </div>
      {query.isPending && <SkeletonGrid count={SECTION_SIZE} />}
      {query.isError && (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      )}
      {query.isSuccess && (
        <div className={GRID_CLASS}>
          {query.data.items.map((item) => (
            <BrowseCard key={item.contentId} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}

function BrowseResults({ params }: { params: BrowseParams }) {
  const { t } = useTranslation('media');
  const query = useInfiniteQuery({
    queryKey: ['browse', 'results', params],
    queryFn: ({ pageParam }) =>
      browseMediaFn({ ...params, page: pageParam, limit: PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.page + 1 : undefined,
    staleTime: 5 * 60 * 1000,
  });

  if (query.isPending) return <SkeletonGrid count={12} />;
  if (query.isError) {
    return <QueryError error={query.error} onRetry={() => void query.refetch()} />;
  }
  const items = query.data.pages.flatMap((page) => page.items);
  if (!items.length) {
    return (
      <p className="surface-muted p-6 text-center text-sm text-base-content/70">
        {t('browse.empty')}
      </p>
    );
  }
  return (
    <div className="space-y-6">
      <div className={GRID_CLASS}>
        {items.map((item) => (
          <BrowseCard key={item.contentId} item={item} />
        ))}
      </div>
      <InfiniteScrollSentinel
        hasNextPage={Boolean(query.hasNextPage)}
        isFetchingNextPage={query.isFetchingNextPage}
        onLoadMore={() => void query.fetchNextPage()}
      />
    </div>
  );
}

export default function BrowseScreen() {
  const { t } = useTranslation('media');
  const { t: tCommon } = useTranslation('common');
  const [searchParams, setSearchParams] = useSearchParams();

  const q = searchParams.get('q') ?? '';
  const types = parseList<BrowseMediaType>(searchParams.get('types'), BROWSE_MEDIA_TYPES);
  const genres = parseList<string>(searchParams.get('genres'));
  const yearParam = Number(searchParams.get('year'));
  const year = Number.isInteger(yearParam) && yearParam > 0 ? yearParam : undefined;
  const difficultyParam = searchParams.get('difficulty');
  const difficulty = isDifficulty(difficultyParam) ? difficultyParam : undefined;
  const sortParam = searchParams.get('sort') as BrowseSort | null;
  const sort =
    sortParam && SORTS.includes(sortParam) && (sortParam !== 'relevance' || q)
      ? sortParam
      : undefined;

  const [searchText, setSearchText] = useState(q);
  const lastWrittenQuery = useRef(q);

  const updateParams = (changes: Record<string, string | undefined>) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true }
    );
  };

  // Back and Forward can change the query without typing.
  useEffect(() => {
    if (q !== lastWrittenQuery.current) {
      lastWrittenQuery.current = q;
      setSearchText(q);
    }
  }, [q]);

  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === lastWrittenQuery.current) return undefined;
    const timer = window.setTimeout(() => {
      lastWrittenQuery.current = trimmed;
      updateParams({ q: trimmed || undefined });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
    // updateParams only wraps setSearchParams, which is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);

  const genresQuery = useQuery({
    queryKey: ['browse', 'genres', types],
    queryFn: () => getBrowseGenresFn(types),
    staleTime: 60 * 60 * 1000,
  });

  const isFiltering = Boolean(q || genres.length || year || difficulty || sort);
  const hasAnyFilter = isFiltering || types.length > 0;
  const activeSort: BrowseSort = sort ?? (q ? 'relevance' : 'popular');

  const params: BrowseParams = {
    q: q || undefined,
    types,
    genres,
    year,
    sort,
    ...(difficulty ? DIFFICULTIES[difficulty] : {}),
  };

  const currentYear = new Date().getFullYear();
  const years = Array.from(
    { length: currentYear + 1 - FIRST_YEAR + 1 },
    (_, index) => currentYear + 1 - index
  );

  const typeOptions = BROWSE_MEDIA_TYPES.map((type) => ({
    value: type,
    label: tCommon(`mediaTypes.${mediaTypeKey(type)}`),
  }));
  const genreOptions = [...new Set([...(genresQuery.data ?? []), ...genres])].map(
    (genre) => ({ value: genre, label: genre })
  );

  const resetAll = () => {
    lastWrittenQuery.current = '';
    setSearchText('');
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const labelClass = 'mb-2 block text-sm font-semibold';

  return (
    <PageContainer className="space-y-10">
      <h1 className="sr-only">{t('browse.title')}</h1>
      <div className="grid grid-cols-2 items-end gap-4 md:grid-cols-3 lg:grid-cols-6">
        <div className="col-span-2 md:col-span-3 lg:col-span-1">
          <label htmlFor="browse-search" className={labelClass}>
            {t('browse.filters.search')}
          </label>
          <label className="input w-full focus-within:input-primary">
            <Search className="h-4 w-4 opacity-60" />
            <input
              id="browse-search"
              type="search"
              className="grow"
              value={searchText}
              maxLength={100}
              onChange={(event) => setSearchText(event.target.value)}
            />
          </label>
        </div>
        <div className="*:w-full">
          <span className={labelClass}>{t('browse.filters.type')}</span>
          <MultiSelectDropdown
            label={
              types.length === 0
                ? t('browse.filters.any')
                : types.length === 1
                  ? tCommon(`mediaTypes.${mediaTypeKey(types[0])}`)
                  : t('browse.filters.typesCount', { count: types.length })
            }
            options={typeOptions}
            value={types}
            onChange={(next) =>
              updateParams({
                types: next.length ? next.join(',') : undefined,
                genres: undefined,
              })
            }
            selectAllLabel={t('browse.filters.selectAll')}
            selectNoneLabel={t('browse.filters.selectNone')}
          />
        </div>
        <div className="*:w-full">
          <span className={labelClass}>{t('browse.filters.genres')}</span>
          {genreOptions.length === 0 ? (
            <DropdownSelect
              className="w-full"
              aria-label={t('browse.filters.genres')}
              value=""
              disabled
            >
              <option value="">{t('browse.filters.any')}</option>
            </DropdownSelect>
          ) : (
          <MultiSelectDropdown
            label={
              genres.length === 0
                ? t('browse.filters.any')
                : genres.length === 1
                  ? genres[0]
                  : t('browse.filters.genresCount', { count: genres.length })
            }
            options={genreOptions}
            value={genres}
            onChange={(next) =>
              updateParams({
                genres: next.length ? next.slice(0, 5).join(',') : undefined,
              })
            }
            selectAllLabel={t('browse.filters.selectAll')}
            selectNoneLabel={t('browse.filters.selectNone')}
          />
          )}
        </div>
        <div>
          <span className={labelClass}>{t('browse.filters.year')}</span>
          <DropdownSelect
            className="w-full"
            aria-label={t('browse.filters.year')}
            value={year ? String(year) : ''}
            onChange={(event) => updateParams({ year: event.target.value || undefined })}
          >
            <option value="">{t('browse.filters.any')}</option>
            {years.map((value) => (
              <option key={value} value={String(value)}>
                {value}
              </option>
            ))}
          </DropdownSelect>
        </div>
        <div>
          <span className={labelClass}>{t('browse.filters.difficulty')}</span>
          <DropdownSelect
            className="w-full"
            aria-label={t('browse.filters.difficulty')}
            value={difficulty ?? ''}
            onChange={(event) =>
              updateParams({ difficulty: event.target.value || undefined })
            }
          >
            <option value="">{t('browse.filters.any')}</option>
            {(Object.keys(DIFFICULTIES) as Difficulty[]).map((value) => (
              <option key={value} value={value}>
                {t(`browse.difficulties.${value}`)}
              </option>
            ))}
          </DropdownSelect>
        </div>
        <div>
          <span className={labelClass}>{t('browse.filters.sort')}</span>
          <DropdownSelect
            className="w-full"
            aria-label={t('browse.filters.sort')}
            value={activeSort}
            onChange={(event) => updateParams({ sort: event.target.value })}
          >
            {SORTS.filter((value) => value !== 'relevance' || q).map((value) => (
              <option key={value} value={value}>
                {t(`browse.sorts.${value}`)}
              </option>
            ))}
          </DropdownSelect>
        </div>
      </div>

      {hasAnyFilter && (
        <div className="-mt-6 flex justify-end">
          <Button size="sm" appearance="ghost" onClick={resetAll}>
            <RotateCcw className="h-4 w-4" />
            {t('browse.filters.reset')}
          </Button>
        </div>
      )}

      {isFiltering ? (
        <section className="space-y-4">
          <h2 className="flex items-center gap-2 text-base font-bold uppercase tracking-wide">
            {activeSort === 'trending' && <TrendingUp className="h-4 w-4 text-primary" />}
            {q ? t('browse.resultsFor', { query: q }) : t(`browse.sorts.${activeSort}`)}
          </h2>
          <BrowseResults params={params} />
        </section>
      ) : (
        SECTIONS.map((section) => (
          <BrowseSection
            key={section.id}
            section={section}
            types={types}
            onViewAll={() =>
              updateParams({ sort: section.sort, difficulty: section.difficulty })
            }
          />
        ))
      )}
    </PageContainer>
  );
}
