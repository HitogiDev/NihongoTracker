import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { IDuelMediaRef } from '../../types';
import { MAX_DUEL_PERSONAL_MEDIA } from '../../utils/duels';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Modal from '../ui/Modal';
import DuelMediaPicker, { type PickedMedia } from './DuelMediaPicker';

/** Asks for the player's own works before they join a duel with the personal scope. */
export default function JoinDuelModal({
  open,
  onClose,
  onConfirm,
  pending,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (media: IDuelMediaRef[]) => void;
  pending: boolean;
}) {
  const { t } = useTranslation(['duels', 'common']);
  const [media, setMedia] = useState<PickedMedia[]>([]);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    if (open) {
      setMedia([]);
      setError(undefined);
    }
  }, [open]);

  const submit = () => {
    if (media.length === 0) {
      setError(t('validation.personalMedia'));
      return;
    }
    onConfirm(
      media.map((item) => ({ mediaId: item.mediaId, mediaType: item.mediaType }))
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('join.title')}
      actions={
        <>
          <Button appearance="ghost" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button variant="primary" loading={pending} onClick={submit}>
            {t('join.submit')}
          </Button>
        </>
      }
    >
      <Field label={t('modal.yourWorks')} hint={t('modal.personalHint')} error={error}>
        {(id) => (
          <DuelMediaPicker
            id={id}
            value={media}
            onChange={setMedia}
            max={MAX_DUEL_PERSONAL_MEDIA}
          />
        )}
      </Field>
    </Modal>
  );
}
