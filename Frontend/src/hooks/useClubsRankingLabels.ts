import { useTranslation } from 'react-i18next';
import {
  CLUBS_RANKING_PERIOD_LABELS,
  type ClubsRankingFilters,
} from '../utils/clubsRanking';

export function useClubsRankingLabels(filters: ClubsRankingFilters) {
  const { t } = useTranslation('ranking');
  return {
    metric: t(`clubs.metrics.${filters.metric}`),
    view: t(`clubs.views.${filters.view}`),
    period: t(CLUBS_RANKING_PERIOD_LABELS[filters.period]),
  };
}
