import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Globe, Lock, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { createDuelFn } from '../../api/duelsApi';
import type {
  DuelMetric,
  DuelScope,
  DuelVisibility,
  GoalMediaType,
} from '../../types';
import { getApiErrorMessage } from '../../utils/apiError';
import {
  DUEL_CATEGORY_TYPES,
  DUEL_DURATIONS,
  DUEL_METRICS,
  MAX_DUEL_PARTICIPANTS,
  MAX_DUEL_PERSONAL_MEDIA,
  MAX_DUEL_SHARED_MEDIA,
} from '../../utils/duels';
import { displayNameOf } from '../../utils/displayName';
import UserName from '../UserName';
import { goalMediaTypeKey, goalMediaTypes } from '../../utils/goalMediaTypes';
import Button from '../ui/Button';
import DropdownSelect from '../ui/DropdownSelect';
import Field from '../ui/Field';
import Modal from '../ui/Modal';
import { BTN } from '../ui/buttons';
import UserAvatar from '../UserAvatar';
import { useUserDataStore } from '../../store/userData';
import DuelMediaPicker, { type PickedMedia } from './DuelMediaPicker';
import DuelVersus from './DuelVersus';
import UserPicker, { type PickedUser } from './UserPicker';

// A streak duel with this duration runs until a player breaks the streak.
const OPEN_ENDED = '0';

interface CreateDuelModalProps {
  open: boolean;
  onClose: () => void;
  /** Pre-fills the opponent, such as when opened from a profile. */
  opponent?: PickedUser;
}

const METRIC_LABEL_KEYS = {
  time: 'goals:types.timeMinutes',
  chars: 'goals:types.chars',
  pages: 'goals:types.pages',
  episodes: 'goals:types.episodes',
  streak: 'duels:metrics.streakOption',
} as const;

const SCOPES: DuelScope[] = ['any', 'types', 'media', 'personal'];

const toRef = (media: PickedMedia) => ({
  mediaId: media.mediaId,
  mediaType: media.mediaType,
});

export default function CreateDuelModal({
  open,
  onClose,
  opponent: initialOpponent,
}: CreateDuelModalProps) {
  const { t } = useTranslation(['duels', 'goals', 'common']);
  const queryClient = useQueryClient();
  const [visibility, setVisibility] = useState<DuelVisibility>('private');
  const [opponents, setOpponents] = useState<PickedUser[]>([]);
  const [metric, setMetric] = useState<DuelMetric>('episodes');
  const [target, setTarget] = useState('10');
  const [scope, setScope] = useState<DuelScope>('types');
  const [mediaTypes, setMediaTypes] = useState<GoalMediaType[]>(['anime']);
  const [media, setMedia] = useState<PickedMedia[]>([]);
  const [personalMedia, setPersonalMedia] = useState<PickedMedia[]>([]);
  const [durationDays, setDurationDays] = useState('7');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const viewer = useUserDataStore((state) => state.user);
  const initialUsername = initialOpponent?.username;
  const initialAvatar = initialOpponent?.avatar;

  useEffect(() => {
    if (open) {
      setOpponents(
        initialUsername ? [{ username: initialUsername, avatar: initialAvatar }] : []
      );
      setErrors({});
    }
  }, [open, initialUsername, initialAvatar]);

  const mutation = useMutation({
    mutationFn: createDuelFn,
    onSuccess: () => {
      toast.success(
        t(visibility === 'public' ? 'toasts.roomOpened' : 'toasts.sent')
      );
      queryClient.invalidateQueries({ queryKey: ['duels'] });
      onClose();
    },
    onError: (err) => toast.error(getApiErrorMessage(err)),
  });

  const addOpponent = (user: PickedUser | null) => {
    if (!user) return;
    setOpponents((current) =>
      current.some((item) => item.username === user.username)
        ? current
        : [...current, user]
    );
  };

  const toggleType = (type: GoalMediaType) =>
    setMediaTypes((current) =>
      current.includes(type)
        ? current.filter((item) => item !== type)
        : [...current, type]
    );

  const submit = () => {
    const next: Record<string, string> = {};
    const parsedTarget = Number(target);
    if (visibility === 'private' && opponents.length === 0) {
      next.opponents = t('validation.opponent');
    }
    if (
      metric !== 'streak' &&
      (!Number.isFinite(parsedTarget) || parsedTarget <= 0)
    ) {
      next.target = t('validation.target');
    }
    if (scope === 'types' && mediaTypes.length === 0) {
      next.scope = t('validation.types');
    }
    if (scope === 'media' && media.length === 0) {
      next.scope = t('validation.media');
    }
    if (scope === 'personal' && personalMedia.length === 0) {
      next.scope = t('validation.personalMedia');
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    mutation.mutate({
      opponentUsernames: opponents.map((user) => user.username),
      visibility,
      metric,
      target: metric === 'streak' ? undefined : parsedTarget,
      scope,
      mediaTypes: scope === 'types' ? mediaTypes : undefined,
      media: scope === 'media' ? media.map(toRef) : undefined,
      personalMedia: scope === 'personal' ? personalMedia.map(toRef) : undefined,
      durationDays: Number(durationDays),
    });
  };

  const singleOpponent = opponents.length === 1 ? opponents[0] : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('modal.title')}
      actions={
        <>
          <Button appearance="ghost" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button variant="primary" loading={mutation.isPending} onClick={submit}>
            {t(visibility === 'public' ? 'modal.submitRoom' : 'modal.submit')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {viewer && singleOpponent && metric !== 'streak' && (
          <div className="surface-muted rounded-box px-4 pb-4">
            <DuelVersus
              left={{
                username: viewer.username,
                avatar: viewer.avatar,
                label: t('card.you'),
                current: 0,
              }}
              right={{
                username: singleOpponent.username,
                avatar: singleOpponent.avatar,
                label: displayNameOf(singleOpponent),
                current: 0,
              }}
              target={Math.max(Number(target) || 1, 1)}
              showProgress={false}
              linkNames={false}
            />
          </div>
        )}

        <div className="join w-full" role="radiogroup" aria-label={t('modal.visibility')}>
          {(['private', 'public'] as const).map((value) => {
            const Icon = value === 'private' ? Lock : Globe;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={visibility === value}
                className={`${visibility === value ? BTN.segmentActive : BTN.segment} flex-1`}
                onClick={() => setVisibility(value)}
              >
                <Icon className="h-4 w-4" />
                {t(`modal.visibilityOptions.${value}`)}
              </button>
            );
          })}
        </div>
        {visibility === 'public' && (
          <p className="text-xs text-base-content/70">{t('modal.publicHint')}</p>
        )}

        <Field
          label={t(
            visibility === 'public' ? 'modal.inviteOptional' : 'modal.opponents'
          )}
          required={visibility === 'private'}
          error={errors.opponents}
        >
          {(id) => (
            <div className="flex flex-col gap-2">
              {opponents.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {opponents.map((user) => (
                    <li
                      key={user.username}
                      className="flex items-center gap-2 rounded-full border border-base-300 bg-base-100 py-1 pl-1 pr-2"
                    >
                      <UserAvatar
                        username={user.username}
                        avatar={user.avatar}
                        containerClassName="h-6 w-6 rounded-full"
                      />
                      <span className="max-w-32 truncate text-sm">
                        <UserName user={user} />
                      </span>
                      <button
                        type="button"
                        className={BTN.clear}
                        aria-label={t('modal.removeOpponent', {
                          username: user.username,
                        })}
                        onClick={() =>
                          setOpponents((current) =>
                            current.filter((item) => item.username !== user.username)
                          )
                        }
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {opponents.length < MAX_DUEL_PARTICIPANTS - 1 && (
                <UserPicker
                  id={id}
                  value={null}
                  onChange={addOpponent}
                  exclude={opponents.map((user) => user.username)}
                />
              )}
            </div>
          )}
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field
            label={t('modal.metric')}
            className={metric === 'streak' ? 'col-span-2' : undefined}
          >
            <DropdownSelect
              className="select w-full"
              value={metric}
              onChange={(event) => {
                const next = event.target.value as DuelMetric;
                setMetric(next);
                if (next !== 'streak' && durationDays === OPEN_ENDED) {
                  setDurationDays('7');
                }
              }}
            >
              {DUEL_METRICS.map((option) => (
                <option key={option} value={option}>
                  {t(METRIC_LABEL_KEYS[option])}
                </option>
              ))}
            </DropdownSelect>
          </Field>
          {metric !== 'streak' && (
            <Field label={t('modal.target')} error={errors.target}>
              {(id) => (
                <input
                  id={id}
                  type="number"
                  min={1}
                  className="input w-full focus:input-primary"
                  value={target}
                  onChange={(event) => setTarget(event.target.value)}
                />
              )}
            </Field>
          )}
        </div>
        {metric === 'streak' && (
          <p className="text-xs text-base-content/70">{t('modal.streakHint')}</p>
        )}

        <Field label={t('modal.scope')} error={errors.scope}>
          <DropdownSelect
            className="select w-full"
            value={scope}
            onChange={(event) => setScope(event.target.value as DuelScope)}
          >
            {SCOPES.map((option) => (
              <option key={option} value={option}>
                {t(`modal.scopes.${option}`)}
              </option>
            ))}
          </DropdownSelect>
        </Field>

        {scope === 'types' && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              {(['reading', 'listening'] as const).map((category) => (
                <button
                  key={category}
                  type="button"
                  className={BTN.actionOutline}
                  onClick={() => setMediaTypes(DUEL_CATEGORY_TYPES[category])}
                >
                  {t(`modal.categories.${category}`)}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
              {goalMediaTypes.map((type) => (
                <label key={type} className="label cursor-pointer gap-2">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm checkbox-primary"
                    checked={mediaTypes.includes(type)}
                    onChange={() => toggleType(type)}
                  />
                  <span className="text-sm text-base-content">
                    {t(`common:mediaTypes.${goalMediaTypeKey(type)}`)}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {scope === 'media' && (
          <DuelMediaPicker
            value={media}
            onChange={setMedia}
            max={MAX_DUEL_SHARED_MEDIA}
          />
        )}

        {scope === 'personal' && (
          <Field label={t('modal.yourWorks')} hint={t('modal.personalHint')}>
            {(id) => (
              <DuelMediaPicker
                id={id}
                value={personalMedia}
                onChange={setPersonalMedia}
                max={MAX_DUEL_PERSONAL_MEDIA}
              />
            )}
          </Field>
        )}

        <Field label={t('modal.duration')} hint={t('modal.durationHint')}>
          <DropdownSelect
            className="select w-full"
            value={durationDays}
            onChange={(event) => setDurationDays(event.target.value)}
          >
            {DUEL_DURATIONS.map((days) => (
              <option key={days} value={String(days)}>
                {t('modal.days', { count: days })}
              </option>
            ))}
            {metric === 'streak' && (
              <option value={OPEN_ENDED}>{t('modal.endless')}</option>
            )}
          </DropdownSelect>
        </Field>
      </div>
    </Modal>
  );
}
