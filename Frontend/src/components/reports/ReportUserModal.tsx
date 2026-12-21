import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { createUserReportFn } from '../../api/reportsApi';
import type { UserReportReason } from '../../types';
import { getApiErrorMessage } from '../../utils/apiError';
import { REPORT_DETAILS_MAX_LENGTH } from '../../utils/mediaReport';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Modal from '../ui/Modal';

const REASONS: UserReportReason[] = [
  'harassment',
  'hate',
  'inappropriate',
  'impersonation',
  'spam',
  'falseLogs',
  'other',
];

interface ReportUserModalProps {
  open: boolean;
  onClose: () => void;
  username: string;
  displayName: string;
}

export default function ReportUserModal({
  open,
  onClose,
  username,
  displayName,
}: ReportUserModalProps) {
  const { t } = useTranslation(['reports', 'common']);
  const [reason, setReason] = useState<UserReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const mutation = useMutation({
    mutationFn: (payload: { reason: UserReportReason; details?: string }) =>
      createUserReportFn(username, payload),
    onSuccess: () => {
      toast.success(t('form.sent'));
      setReason(null);
      setDetails('');
      setSubmitted(false);
      onClose();
    },
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });

  const detailsMissing = reason === 'other' && !details.trim();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!reason || detailsMissing || mutation.isPending) return;
    mutation.mutate({ reason, details: details.trim() || undefined });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('user.title', { name: displayName })}
    >
      <form onSubmit={submit} noValidate>
        <Field
          label={t('form.reason')}
          required
          error={submitted && !reason ? t('form.reasonRequired') : undefined}
        >
          <div className="flex flex-col">
            {REASONS.map((value) => (
              <label
                key={value}
                className="flex min-h-10 cursor-pointer items-center gap-3 text-sm"
              >
                <input
                  type="radio"
                  name="user-report-reason"
                  className="radio radio-primary radio-sm"
                  checked={reason === value}
                  onChange={() => setReason(value)}
                />
                {t(`reasons.${value}`)}
              </label>
            ))}
          </div>
        </Field>
        <Field
          label={t('form.details')}
          required={reason === 'other'}
          aside={`${details.length}/${REPORT_DETAILS_MAX_LENGTH}`}
          hint={t('user.detailsHint')}
          error={
            submitted && detailsMissing ? t('form.detailsRequired') : undefined
          }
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
        <Link to="/guidelines" className="link link-primary text-sm">
          {t('user.guidelines')}
        </Link>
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
