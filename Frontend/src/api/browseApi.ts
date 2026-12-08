import api from './axiosConfig';
import { IMediaDocument } from '../types';

export type BrowseMediaType = Exclude<IMediaDocument['type'], 'video'>;

export const BROWSE_MEDIA_TYPES: BrowseMediaType[] = [
  'anime',
  'manga',
  'light-novel',
  'vn',
  'game',
  'movie',
  'tv show',
  'book',
];

export type BrowseSort =
  | 'relevance'
  | 'trending'
  | 'popular'
  | 'rated'
  | 'easiest'
  | 'hardest';

export interface BrowseParams {
  q?: string;
  types?: BrowseMediaType[];
  genres?: string[];
  year?: number;
  minJiten?: number;
  maxJiten?: number;
  sort?: BrowseSort;
  page?: number;
  limit?: number;
}

export interface IBrowseItem {
  contentId: string;
  type: BrowseMediaType;
  title: IMediaDocument['title'];
  contentImage: string | null;
  coverImage: string | null;
  isAdult: boolean;
  isAdultImage: boolean;
  jitenDifficulty: number | null;
  genres: string[];
  year: number | null;
  readers: number;
  trendingReaders: number;
  rating: number | null;
  reviewCount: number;
}

export interface IBrowseResponse {
  items: IBrowseItem[];
  page: number;
  hasMore: boolean;
}

export async function browseMediaFn(
  params: BrowseParams
): Promise<IBrowseResponse> {
  const { data } = await api.get<IBrowseResponse>('/media/browse', {
    params: {
      q: params.q || undefined,
      types: params.types?.length ? params.types.join(',') : undefined,
      genres: params.genres?.length ? params.genres.join(',') : undefined,
      year: params.year,
      minJiten: params.minJiten,
      maxJiten: params.maxJiten,
      sort: params.sort,
      page: params.page,
      limit: params.limit,
    },
  });
  return data;
}

export async function getBrowseGenresFn(
  types: BrowseMediaType[]
): Promise<string[]> {
  const { data } = await api.get<{ genres: string[] }>('/media/browse/genres', {
    params: { types: types.length ? types.join(',') : undefined },
  });
  return data.genres;
}
