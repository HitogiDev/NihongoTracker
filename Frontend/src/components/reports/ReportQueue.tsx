import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ShieldAlert, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { getReportsFn, reviewReportFn } from '../../api/reportsApi';
import { useDateFormatting } from '../../hooks/useDateFormatting';
import { useUserDataStore } from '../../store/userData';
import type {
  IReport,
  MediaChangeField,
  ReportStatus,
  ReportTargetType,
} from '../../types';
import { getApiErrorMessage } from '../../utils/apiError';
import { displayNameOf } from '../../utils/displayName';
import { goalMediaTypeKey } from '../../utils/goalMediaTypes';
import {
  MEDIA_CHANGE_RULES,
  REPORT_DETAILS_MAX_LENGTH,
} from '../../utils/mediaReport';
import Button from '../ui/Button';
import { BTN, buttonClass } from '../ui/buttons';
import Field from '../ui/Field';
import LinkifiedText from '../ui/LinkifiedText';
import QueryError from '../ui/QueryError';
import Spinner from '../ui/Spinner';

const STATUSES: ReportStatus[] = ['open', 'resolved', 'dismissed'];
const TARGETS = ['all', 'user', 'media'] as const;
const STATUS_BADGES: Record<ReportStatus, string> = {
  open: 'badge badge-warning',
  resolved: 'badge badge-success',
  dismissed: 'badge badge-neutral',
};

function ChangeValue({
  field,
  value,
}: {
  field: MediaChangeField;
  value: string;
}) {
  const { t } = useTranslation('reports');
  const { kind } = MEDIA_CHANGE_RULES[field];

  if (!value) {
    return <span className="text-base-content/70">{t('queue.noValue')}</span>;
  }
  if (kind === 'boolean') {
    return <>{value === 'true' ? t('values.true') : t('values.false')}</>;
  }
  // Show image URLs as links, so the queue does not load images from unknown hosts.
  if (kind === 'url') return <LinkifiedText text={value} />;
  return <>{value}</>;
}

function ReportCard({ report }: { report: IReport }) {
  const { t } = useTranslation(['reports', 'common']);
  const { formatDate } = useDateFormatting();
  const queryClient = useQueryClient();
  const isAdmin = useUserDataStore((state) =>
    state.user?.roles?.includes('admin')
  );
  const isOpen = report.status === 'open';
  const [note, setNote] = useState('');
  const [selected, setSelected] = useState<MediaChangeField[]>(() =>
    report.changes.map((change) => change.field)
  );

  const mutation = useMutation({
    mutationFn: (action: 'resolve' | 'dismiss') =>
      reviewReportFn(report._id, {
        action,
        reviewNote: note.trim() || undefined,
        applyFields: action === 'resolve' ? selected : undefined,
      }),
    onSuccess: (_data, action) => {
      toast.success(
        action === 'resolve' ? t('queue.resolved') : t('queue.dismissed')
      );
      void queryClient.invalidateQueries({ queryKey: ['media'] });
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['reports'] }),
  });

  const { media, reportedUser, reporter } = report;

  return (
    <li className="surface-muted flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {media ? (
          <Link
            to={`/${encodeURIComponent(media.type)}/${encodeURIComponent(media.contentId)}`}
            className="link link-hover min-w-0 break-words font-bold"
          >
            {media.title}
          </Link>
        ) : reportedUser ? (
          <Link
            to={`/user/${encodeURIComponent(reportedUser.username)}`}
            className="link link-hover min-w-0 break-words font-bold"
          >
            {displayNameOf(reportedUser)}{' '}
            <span className="font-normal text-base-content/70">
              @{reportedUser.username}
            </span>
          </Link>
        ) : (
          <span className="font-bold">{t('queue.deletedUser')}</span>
        )}
        <span className="badge badge-outline">
          {media
            ? t(`common:mediaTypes.${goalMediaTypeKey(media.type)}`)
            : t('queue.userTarget')}
        </span>
        <span className="badge badge-outline">
          {t(`reasons.${report.reason}`)}
        </span>
        {!isOpen && (
          <span className={STATUS_BADGES[report.status]}>
            {t(`queue.statuses.${report.status}`)}
          </span>
        )}
      </div>

      <p className="text-xs text-base-content/70">
        {t('queue.reportedBy', {
          name: reporter ? `@${reporter.username}` : t('queue.deletedUser'),
          date: formatDate(report.createdAt),
        })}
      </p>

      {report.details && (
        <p className="whitespace-pre-wrap break-words text-sm">
          <LinkifiedText text={report.details} />
        </p>
      )}

      {report.changes.length > 0 && (
        <ul className="flex flex-col gap-2">
          {report.changes.map((change) => {
            const label = t(`fields.${change.field}`);
            return (
              <li
                key={change.field}
                className="surface flex items-start gap-3 p-3"
              >
                {isOpen && (
                  <input
                    type="checkbox"
                    className="checkbox checkbox-primary checkbox-sm"
                    aria-label={t('queue.applyEdit', { field: label })}
                    checked={selected.includes(change.field)}
                    onChange={(event) => {
                      const { checked } = event.target;
                      setSelected((previous) =>
                        checked
                          ? [...previous, change.field]
                          : previous.filter((field) => field !== change.field)
                      );
                    }}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    {label}
                    {change.applied && (
                      <span className="badge badge-success badge-sm">
                        {t('queue.applied')}
                      </span>
                    )}
                  </p>
                  <dl className="mt-1 grid gap-2 text-sm sm:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="text-xs text-base-content/70">
                        {t('queue.before')}
                      </dt>
                      <dd className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words">
                        <ChangeValue
                          field={change.field}
                          value={change.current}
                        />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs text-base-content/70">
                        {t('queue.suggested')}
                      </dt>
                      <dd className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words">
                        <ChangeValue field={change.field} value={change.value} />
                      </dd>
                    </div>
                  </dl>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {isOpen ? (
        <>
          <Field
            label={media ? t('queue.noteToReporter') : t('queue.internalNote')}
          >
            {(id) => (
              <textarea
                id={id}
                className="textarea focus:textarea-primary w-full"
                rows={2}
                maxLength={REPORT_DETAILS_MAX_LENGTH}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            {isAdmin && reportedUser && (
              <Link
                to={`/user/${encodeURIComponent(reportedUser.username)}/moderation`}
                className={buttonClass({ appearance: 'outline', size: 'sm' })}
              >
                <ShieldAlert className="h-4 w-4" />
                {t('queue.moderateUser')}
              </Link>
            )}
            <Button
              size="sm"
              appearance="ghost"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate('dismiss')}
            >
              <X className="h-4 w-4" />
              {t('queue.dismiss')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={mutation.isPending}
              onClick={() => mutation.mutate('resolve')}
            >
              <Check className="h-4 w-4" />
              {selected.length > 0
                ? t('queue.applyAndResolve', { count: selected.length })
                : t('queue.resolve')}
            </Button>
          </div>
        </>
      ) : (
        <div className="text-sm text-base-content/70">
          {report.reviewedBy && report.reviewedAt && (
            <p>
              {t('queue.reviewedBy', {
                name: `@${report.reviewedBy.username}`,
                date: formatDate(report.reviewedAt),
              })}
            </p>
          )}
          {report.reviewNote && (
            <p className="whitespace-pre-wrap break-words">
              {report.reviewNote}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/** Review queue for admins and mods. The admin panel and the /reports page share it. */
export default function ReportQueue() {
  const { t } = useTranslation('reports');
  const [status, setStatus] = useState<ReportStatus>('open');
  const [target, setTarget] = useState<'all' | ReportTargetType>('all');
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['reports', status, target, page],
    queryFn: () =>
      getReportsFn({
        status,
        targetType: target === 'all' ? undefined : target,
        page,
      }),
    meta: { persist: false },
  });

  return (
    <section className="card surface">
      <div className="card-body gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="card-title">
            {t('queue.title')}
            {data && data.openCount > 0 && (
              <span className="badge badge-warning">{data.openCount}</span>
            )}
          </h2>
          <div className="join">
            {TARGETS.map((value) => (
              <button
                key={value}
                type="button"
                className={target === value ? BTN.segmentActive : BTN.segment}
                aria-pressed={target === value}
                onClick={() => {
                  setTarget(value);
                  setPage(1);
                }}
              >
                {t(`queue.targets.${value}`)}
              </button>
            ))}
          </div>
        </div>
        <div role="tablist" className="tabs tabs-border">
          {STATUSES.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={status === value}
              className={`tab ${status === value ? 'tab-active' : ''}`}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
            >
              {t(`queue.statuses.${value}`)}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="py-12 text-center">
            <Spinner size="md" />
          </div>
        ) : error ? (
          <QueryError
            error={error}
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        ) : !data?.reports.length ? (
          <p className="py-12 text-center text-base-content/70">
            {t('queue.empty')}
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {data.reports.map((report) => (
              <ReportCard key={report._id} report={report} />
            ))}
          </ul>
        )}

        {data && data.totalPages > 1 && (
          <div className="join justify-center">
            <button
              type="button"
              className={BTN.joinItem}
              aria-label={t('queue.previousPage')}
              disabled={page <= 1}
              onClick={() => setPage((value) => value - 1)}
            >
              «
            </button>
            <span className={BTN.joinItem}>
              {data.page} / {data.totalPages}
            </span>
            <button
              type="button"
              className={BTN.joinItem}
              aria-label={t('queue.nextPage')}
              disabled={page >= data.totalPages}
              onClick={() => setPage((value) => value + 1)}
            >
              »
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
