import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { multiSearchMediaFn } from '../../api/trackerApi';
import { useDebounce } from '../../hooks/useDebounce';
import { useUserDataStore } from '../../store/userData';
import type { GoalMediaType, IDuelMedia } from '../../types';
import { goalMediaTypeKey, goalMediaTypes } from '../../utils/goalMediaTypes';
import { getMediaDisplayTitle } from '../../utils/mediaTitle';
import { duelMediaTitle } from '../../utils/duels';
import RowButton from '../ui/RowButton';
import Spinner from '../ui/Spinner';
import { BTN } from '../ui/buttons';

export type PickedMedia = Pick<
  IDuelMedia,
  'mediaId' | 'mediaType' | 'title' | 'image' | 'isAdult'
>;

const isDuelMediaType = (type: string): type is GoalMediaType =>
  goalMediaTypes.includes(type as GoalMediaType);

export function DuelMediaThumb({ media }: { media: PickedMedia }) {
  const blurAdult = useUserDataStore(
    (state) => state.user?.settings?.blurAdultContent ?? true
  );
  if (!media.image) {
    return <span className="h-10 w-7 shrink-0 rounded-field bg-base-300" />;
  }
  return (
    <img
      src={media.image}
      alt=""
      loading="lazy"
      className={`h-10 w-7 shrink-0 rounded-field object-cover ${
        media.isAdult && blurAdult ? 'blur-sm' : ''
      }`}
    />
  );
}

/** Searches works and keeps a list of chosen ones. */
export default function DuelMediaPicker({
  value,
  onChange,
  max,
  id,
}: {
  value: PickedMedia[];
  onChange: (media: PickedMedia[]) => void;
  max: number;
  id?: string;
}) {
  const { t } = useTranslation(['duels', 'common']);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query.trim(), 300);
  const full = value.length >= max;
  const searchQuery = useQuery({
    queryKey: ['duelMediaSearch', debouncedQuery],
    queryFn: () => multiSearchMediaFn({ search: debouncedQuery, perPage: 10 }),
    enabled: debouncedQuery.length >= 2 && !full,
    staleTime: 60_000,
    meta: { persist: false },
  });
  const chosen = new Set(value.map((item) => `${item.mediaType}:${item.mediaId}`));
  const results = (searchQuery.data ?? []).filter(
    (media) =>
      isDuelMediaType(media.type) && !chosen.has(`${media.type}:${media.contentId}`)
  );

  const add = (media: PickedMedia) => {
    onChange([...value, media]);
    setQuery('');
  };

  let listContent;
  if (searchQuery.isFetching) {
    listContent = (
      <div className="flex justify-center py-3">
        <Spinner size="sm" />
      </div>
    );
  } else if (results.length === 0) {
    listContent = (
      <p className="px-3 py-2 text-sm text-base-content/70">
        {t('modal.noMediaResults')}
      </p>
    );
  } else {
    listContent = results.map((media) => {
      const picked: PickedMedia = {
        mediaId: media.contentId,
        mediaType: media.type as GoalMediaType,
        title: media.title,
        image: media.contentImage ?? null,
        isAdult:
          media.type === 'vn' ? (media.isAdultImage ?? false) : media.isAdult,
      };
      return (
        <RowButton
          key={`${media.type}-${media.contentId}`}
          className="px-2 py-2"
          onClick={() => add(picked)}
        >
          <DuelMediaThumb media={picked} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">
              {getMediaDisplayTitle(media)}
            </span>
            <span className="text-xs text-base-content/70">
              {t(`common:mediaTypes.${goalMediaTypeKey(picked.mediaType)}`)}
            </span>
          </span>
        </RowButton>
      );
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul className="flex flex-col gap-1">
          {value.map((media) => (
            <li
              key={`${media.mediaType}:${media.mediaId}`}
              className="flex items-center gap-3 rounded-box border border-base-300 bg-base-100 p-2"
            >
              <DuelMediaThumb media={media} />
              <span className="min-w-0 flex-1 truncate font-medium">
                {duelMediaTitle(media)}
              </span>
              <button
                type="button"
                className={BTN.clear}
                aria-label={t('modal.removeMedia', {
                  title: duelMediaTitle(media),
                })}
                onClick={() =>
                  onChange(
                    value.filter(
                      (item) =>
                        item.mediaId !== media.mediaId ||
                        item.mediaType !== media.mediaType
                    )
                  )
                }
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!full && (
        <label className="input w-full focus-within:input-primary">
          <Search className="h-4 w-4 opacity-50" />
          <input
            id={id}
            type="search"
            className="grow"
            value={query}
            placeholder={t('modal.searchMedia')}
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      {!full && debouncedQuery.length >= 2 && (
        <div className="max-h-60 overflow-y-auto rounded-box border border-base-300 bg-base-100 p-1">
          {listContent}
        </div>
      )}
    </div>
  );
}
