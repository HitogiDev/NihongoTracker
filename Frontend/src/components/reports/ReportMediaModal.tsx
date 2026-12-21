import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { createMediaReportFn } from '../../api/reportsApi';
import type {
  IMediaDocument,
  MediaChangeField,
  MediaReportReason,
} from '../../types';
import { getApiErrorMessage } from '../../utils/apiError';
import {
  currentMediaValue,
  isValidChangeValue,
  MEDIA_CHANGE_RULES,
  mediaChangeFields,
  REPORT_DETAILS_MAX_LENGTH,
} from '../../utils/mediaReport';
import Button from '../ui/Button';
import DropdownSelect from '../ui/DropdownSelect';
import Field from '../ui/Field';
import Modal from '../ui/Modal';

const REASONS: MediaReportReason[] = [
  'incorrectInfo',
  'missingInfo',
  'wrongImage',
  'wrongAdultRating',
  'duplicate',
  'other',
];

interface DraftChange {
  field: MediaChangeField;
  value: string;
}

interface ChangeInputProps {
  id: string;
  field: MediaChangeField;
  value: string;
  onChange: (value: string) => void;
}

function ChangeInput({ id, field, value, onChange }: ChangeInputProps) {
  const { t } = useTranslation('reports');
  const { kind } = MEDIA_CHANGE_RULES[field];

  if (kind === 'boolean') {
    return (
      <DropdownSelect
        id={id}
        className="select w-full"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="true">{t('values.true')}</option>
        <option value="false">{t('values.false')}</option>
      </DropdownSelect>
    );
  }

  if (kind === 'longText' || kind === 'list') {
    return (
      <textarea
        id={id}
        className="textarea focus:textarea-primary w-full"
        rows={4}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <input
      id={id}
      type={kind}
      min={kind === 'number' ? 1 : undefined}
      placeholder={kind === 'url' ? 'https://' : undefined}
      className="input focus:input-primary w-full"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

interface ReportMediaModalProps {
  open: boolean;
  onClose: () => void;
  media: IMediaDocument;
}

export default function ReportMediaModal({
  open,
  onClose,
  media,
}: ReportMediaModalProps) {
  const { t } = useTranslation(['reports', 'common']);
  const [reason, setReason] = useState<MediaReportReason>('incorrectInfo');
  const [details, setDetails] = useState('');
  const [changes, setChanges] = useState<DraftChange[]>([]);
  const [submitted, setSubmitted] = useState(false);

  const mutation = useMutation({
    mutationFn: createMediaReportFn,
    onSuccess: () => {
      toast.success(t('form.sent'));
      setReason('incorrectInfo');
      setDetails('');
      setChanges([]);
      setSubmitted(false);
      onClose();
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  const availableFields = mediaChangeFields(media.type).filter(
    (field) => !changes.some((change) => change.field === field)
  );

  const initialValue = (field: MediaChangeField) => {
    const current = currentMediaValue(media, field);
    // The only possible edit of a yes or no field is the opposite value.
    if (MEDIA_CHANGE_RULES[field].kind !== 'boolean') return current;
    return current === 'true' ? 'false' : 'true';
  };

  const changeError = ({ field, value }: DraftChange) => {
    if (value.trim() && value.trim() === currentMediaValue(media, field).trim()) {
      return t('media.unchanged');
    }
    if (isValidChangeValue(field, value)) return undefined;
    return MEDIA_CHANGE_RULES[field].kind === 'url'
      ? t('media.invalidUrl')
      : t('media.invalidValue');
  };

  const isEmpty = !details.trim() && changes.length === 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (isEmpty || changes.some(changeError) || mutation.isPending) return;
    mutation.mutate({
      mediaId: media.contentId,
      mediaType: media.type,
      reason,
      details: details.trim() || undefined,
      changes,
    });
  };

  return (
    <Modal open={open} onClose={onClose} title={t('media.title')} size="lg">
      <form onSubmit={submit} noValidate>
        <p className="mb-2 break-words text-sm text-base-content/70">
          {media.title.contentTitleNative}
        </p>
        <Field label={t('form.reason')}>
          {(id) => (
            <DropdownSelect
              id={id}
              className="select w-full"
              value={reason}
              onChange={(event) =>
                setReason(event.target.value as MediaReportReason)
              }
            >
              {REASONS.map((value) => (
                <option key={value} value={value}>
                  {t(`reasons.${value}`)}
                </option>
              ))}
            </DropdownSelect>
          )}
        </Field>

        {changes.map((change) => (
          <Field
            key={change.field}
            label={t(`fields.${change.field}`)}
            aside={
              <Button
                type="button"
                appearance="ghost"
                size="xs"
                shape="circle"
                aria-label={t('media.removeEdit', {
                  field: t(`fields.${change.field}`),
                })}
                onClick={() =>
                  setChanges((previous) =>
                    previous.filter((entry) => entry.field !== change.field)
                  )
                }
              >
                <X className="h-4 w-4" />
              </Button>
            }
            hint={
              MEDIA_CHANGE_RULES[change.field].kind === 'list'
                ? t('media.listHint')
                : undefined
            }
            error={submitted ? changeError(change) : undefined}
          >
            {(id) => (
              <ChangeInput
                id={id}
                field={change.field}
                value={change.value}
                onChange={(value) =>
                  setChanges((previous) =>
                    previous.map((entry) =>
                      entry.field === change.field ? { ...entry, value } : entry
                    )
                  )
                }
              />
            )}
          </Field>
        ))}

        {availableFields.length > 0 && (
          <Field label={t('media.suggestEdit')}>
            {(id) => (
              <DropdownSelect
                id={id}
                className="select w-full"
                value=""
                onChange={(event) => {
                  const field = event.target.value as MediaChangeField;
                  if (!field) return;
                  setChanges((previous) => [
                    ...previous,
                    { field, value: initialValue(field) },
                  ]);
                }}
              >
                <option value="">{t('media.chooseField')}</option>
                {availableFields.map((field) => (
                  <option key={field} value={field}>
                    {t(`fields.${field}`)}
                  </option>
                ))}
              </DropdownSelect>
            )}
          </Field>
        )}

        <Field
          label={t('form.details')}
          aside={`${details.length}/${REPORT_DETAILS_MAX_LENGTH}`}
          hint={t('media.detailsHint')}
          error={submitted && isEmpty ? t('media.emptyReport') : undefined}
        >
          {(id) => (
            <textarea
              id={id}
              className="textarea focus:textarea-primary w-full"
              rows={4}
              maxLength={REPORT_DETAILS_MAX_LENGTH}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
            />
          )}
        </Field>
        <div className="modal-action">
          <Button
            type="button"
            appearance="ghost"
            onClick={onClose}
            disabled={mutation.isPending}
          >
            {t('common:cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={mutation.isPending}>
            {t('form.submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
