import { FormEvent, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import {
  applyVndbImportFn,
  previewVndbImportFn,
  type VndbImportPreview,
  type VndbImportPreviewItem,
  type VndbImportStatus,
} from '../api/trackerApi';
import { getApiErrorMessage } from '../utils/apiError';
import { useUserDataStore } from '../store/userData';
import Modal from './ui/Modal';
import Field from './ui/Field';
import Spinner from './ui/Spinner';

const STATUS_KEYS = {
  completed: 'list.status.completed',
  dropped: 'list.status.dropped',
  paused: 'list.status.paused',
  in_progress: 'list.status.inProgress',
  planning: 'list.status.planning',
} as const satisfies Record<VndbImportStatus, string>;

const STATE_BADGES = {
  new: 'badge badge-success badge-soft badge-sm',
  same: 'badge badge-ghost badge-sm',
  conflict: 'badge badge-warning badge-soft badge-sm',
} as const;

function titleOf(item: VndbImportPreviewItem) {
  return (
    item.title.contentTitleEnglish ||
    item.title.contentTitleRomaji ||
    item.title.contentTitleNative
  );
}

/** Imports the public statuses of a VNDB user list into the immersion list. */
function VndbImportModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('media');
  const queryClient = useQueryClient();
  const blurAdult = useUserDataStore(
    (state) => state.user?.settings?.blurAdultContent ?? true
  );
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<VndbImportPreview | null>(null);
  const [overwrite, setOverwrite] = useState(false);

  const previewMutation = useMutation({
    mutationFn: previewVndbImportFn,
    onSuccess: setPreview,
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  const counts = useMemo(() => {
    const result = { new: 0, same: 0, conflict: 0 };
    for (const item of preview?.items ?? []) result[item.state] += 1;
    return result;
  }, [preview]);

  const toWrite = useMemo(
    () =>
      (preview?.items ?? []).filter(
        (item) =>
          item.state === 'new' || (overwrite && item.state === 'conflict')
      ),
    [preview, overwrite]
  );

  const close = () => {
    setPreview(null);
    setOverwrite(false);
    previewMutation.reset();
    onClose();
  };

  const applyMutation = useMutation({
    mutationFn: () =>
      applyVndbImportFn({
        overwrite,
        items: toWrite.map(({ mediaId, status, finished }) => ({
          mediaId,
          status,
          finished,
        })),
      }),
    onSuccess: (result) => {
      toast.success(t('list.vndbImport.done', { count: result.imported }));
      void queryClient.invalidateQueries({ queryKey: ['ImmersionList'] });
      close();
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim() || previewMutation.isPending) return;
    setPreview(null);
    previewMutation.mutate(query.trim());
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={t('list.vndbImport.title')}
      actions={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t('list.vndbImport.cancel')}
          </button>
          {preview && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={toWrite.length === 0 || applyMutation.isPending}
              onClick={() => applyMutation.mutate()}
            >
              {applyMutation.isPending && <Spinner size="sm" />}
              {t('list.vndbImport.apply', { count: toWrite.length })}
            </button>
          )}
        </>
      }
    >
      <form className="flex items-end gap-2" onSubmit={submit}>
        <Field label={t('list.vndbImport.user')} className="flex-1">
          {(id) => (
            <input
              id={id}
              className="input w-full focus:input-primary"
              value={query}
              placeholder="u12345"
              autoComplete="off"
              onChange={(event) => setQuery(event.target.value)}
            />
          )}
        </Field>
        <button
          type="submit"
          className="btn btn-outline"
          disabled={previewMutation.isPending}
        >
          {previewMutation.isPending && <Spinner size="sm" />}
          {t('list.vndbImport.load')}
        </button>
      </form>

      {preview && (
        <div className="mt-4 space-y-3">
          <p className="text-sm">
            {t('list.vndbImport.summary', {
              username: preview.vndbUser.username,
              count: preview.items.length,
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            <span className={STATE_BADGES.new}>
              {t('list.vndbImport.states.new', { count: counts.new })}
            </span>
            <span className={STATE_BADGES.conflict}>
              {t('list.vndbImport.states.conflict', {
                count: counts.conflict,
              })}
            </span>
            <span className={STATE_BADGES.same}>
              {t('list.vndbImport.states.same', { count: counts.same })}
            </span>
          </div>
          {preview.unmatched > 0 && (
            <p className="text-xs text-base-content/70">
              {t('list.vndbImport.unmatched', { count: preview.unmatched })}
            </p>
          )}
          {preview.truncated && (
            <div role="alert" className="alert alert-warning alert-soft">
              {t('list.vndbImport.truncated')}
            </div>
          )}
          {counts.conflict > 0 && (
            <label className="label cursor-pointer gap-2">
              <input
                type="checkbox"
                className="toggle toggle-sm toggle-primary"
                checked={overwrite}
                onChange={(event) => setOverwrite(event.target.checked)}
              />
              <span className="text-sm text-base-content">
                {t('list.vndbImport.overwrite')}
              </span>
            </label>
          )}

          {preview.items.length === 0 ? (
            <p className="text-sm text-base-content/70">
              {t('list.vndbImport.empty')}
            </p>
          ) : (
            <ul className="surface-muted max-h-80 divide-y divide-base-300 overflow-y-auto">
              {preview.items.map((item) => (
                <li
                  key={item.mediaId}
                  className="flex items-center gap-3 px-3 py-2"
                >
                  {item.contentImage ? (
                    <img
                      src={item.contentImage}
                      alt=""
                      loading="lazy"
                      className={`h-12 w-9 shrink-0 rounded object-cover ${
                        item.isAdult && blurAdult ? 'blur-sm' : ''
                      }`}
                    />
                  ) : (
                    <div className="h-12 w-9 shrink-0 rounded bg-base-300" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {titleOf(item)}
                    </p>
                    <p className="text-xs text-base-content/70">
                      {t(STATUS_KEYS[item.status])}
                      {item.state === 'conflict' &&
                        item.current &&
                        item.current in STATUS_KEYS &&
                        ` · ${t('list.vndbImport.currently', {
                          status: t(
                            STATUS_KEYS[item.current as VndbImportStatus]
                          ),
                        })}`}
                    </p>
                  </div>
                  <span className={STATE_BADGES[item.state]}>
                    {t(`list.vndbImport.stateLabels.${item.state}`)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}

export default VndbImportModal;
