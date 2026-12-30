import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import { getActivityFn } from '../api/activitiesApi';
import ActivityCard from '../components/social/ActivityCard';
import PageContainer from '../components/ui/PageContainer';
import QueryError from '../components/ui/QueryError';
import { hasStatus } from '../utils/apiError';

function ActivityScreen() {
  const { activityId = '' } = useParams<{ activityId: string }>();
  const [searchParams] = useSearchParams();
  const focusedCommentId = searchParams.get('comment') ?? undefined;
  const { data, error, isLoading, isFetching, refetch } = useQuery({
    // This key refreshes with the feeds after a reaction, comment, or edit.
    queryKey: ['socialActivities', 'detail', activityId],
    queryFn: () => getActivityFn(activityId),
    retry: (failureCount, queryError) =>
      !hasStatus(queryError, 404) && failureCount < 2,
    meta: { silentError: true },
  });
  // A deleted activity keeps its cached data, so check the error first.
  const notFound = hasStatus(error, 404);

  return (
    <PageContainer width="md">
      {isLoading ? (
        <div className="skeleton h-32 w-full" />
      ) : data && !notFound ? (
        <ActivityCard
          key={activityId}
          activity={data.activity}
          surface="default"
          defaultCommentsOpen
          showFullPost
          focusedCommentId={focusedCommentId}
        />
      ) : (
        <QueryError
          error={error}
          onRetry={notFound ? undefined : () => void refetch()}
          retrying={isFetching}
        />
      )}
    </PageContainer>
  );
}

export default ActivityScreen;
