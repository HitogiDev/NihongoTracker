import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { Check, ChevronDown, Flag, Trash2, X } from 'lucide-react';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Modal from '../ui/Modal';
import DropdownSelect from '../ui/DropdownSelect';
import { confirmDialog } from '../../utils/confirmDialog';
import { displayNameOf } from '../../utils/displayName';
import { VN_SPOILER_LEVELS, type VnEndingActions } from '../../hooks/useVnRoutes';
import type {
  ICreateVnEndingPayload,
  IVnCharacter,
  IVnEnding,
  IVnEndingGroup,
  IVnEndingProposal,
  VnEndingKind,
} from '../../types';

/** Must match `VN_ROUTE_NAME_MAX_LENGTH` in `Backend/src/services/vnRouteVotes.ts`. */
const ENDING_NAME_MAX_LENGTH = 80;

const KIND_ORDER: VnEndingKind[] = ['main', 'true', 'good', 'normal', 'harem', 'bad', 'other'];

const KIND_BADGE: Record<VnEndingKind, string> = {
  main: 'badge badge-primary badge-soft badge-sm',
  good: 'badge badge-success badge-soft badge-sm',
  true: 'badge badge-secondary badge-soft badge-sm',
  normal: 'badge badge-neutral badge-soft badge-sm',
  bad: 'badge badge-error badge-soft badge-sm',
  harem: 'badge badge-info badge-soft badge-sm',
  other: 'badge badge-soft badge-sm',
};

const KIND_DOT: Record<VnEndingKind, string> = {
  main: 'bg-primary',
  good: 'bg-success',
  true: 'bg-secondary',
  normal: 'bg-neutral',
  bad: 'bg-error',
  harem: 'bg-info',
  other: 'bg-base-content/30',
};

const MAX_DOTS = 8;

/** The ending count with one colored dot for each ending kind. */
export function VnEndingBadges({ counts }: { counts: IVnEndingGroup['counts'] }) {
  const { t } = useTranslation('media');
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const dots = KIND_ORDER.flatMap((kind) => Array.from({ length: counts[kind] }, () => kind));
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-base-content/70">
      <Flag className="w-3 h-3" />
      {t('endings.count', { count: total })}
      {dots.length <= MAX_DOTS && (
        <span className="inline-flex items-center gap-0.5" aria-hidden="true">
          {dots.map((kind, index) => (
            <span
              key={`${kind}-${index}`}
              className={`size-1.5 rounded-full ${KIND_DOT[kind]}`}
              title={t(`endings.kinds.${kind}`)}
            />
          ))}
        </span>
      )}
    </span>
  );
}

/** Ending names stay behind the click-to-reveal spoiler style until spoilers are on. */
export function VnEndingList({
  endings,
  showSpoilers,
  onDelete,
}: {
  endings: IVnEnding[];
  showSpoilers: boolean;
  /** Set for moderators */
  onDelete?: (ending: IVnEnding) => void;
}) {
  const { t, i18n } = useTranslation('media');
  return (
    <ul className="flex flex-col gap-2">
      {endings.map((ending) => (
        <li key={ending._id} className="flex flex-wrap items-center gap-2 text-sm">
          <span className={`${KIND_BADGE[ending.kind]} w-16 shrink-0 justify-center`}>
            {t(`endings.kinds.${ending.kind}`)}
          </span>
          <span
            className={showSpoilers || ending.spoiler === 0 ? 'spoiler revealed' : 'spoiler'}
          >
            {ending.name}
          </span>
          {ending.charStats && (
            <span className="text-xs text-base-content/70">
              {t('routes.charStats', {
                chars: ending.charStats.median.toLocaleString(i18n.language),
                count: ending.charStats.readers,
              })}
            </span>
          )}
          {ending.myChars > 0 && (
            <span className="text-xs text-base-content/70">
              {t('routes.myChars', { chars: ending.myChars.toLocaleString(i18n.language) })}
            </span>
          )}
          {onDelete && (
            <Button
              size="xs"
              appearance="ghost"
              shape="square"
              className="ml-auto"
              aria-label={t('endings.delete')}
              title={t('endings.delete')}
              onClick={() => onDelete(ending)}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** A heading with the ending badges that opens the list of names. */
export function VnEndingsSection({
  group,
  title,
  showSpoilers,
  defaultOpen = false,
  heading = 'h4',
  onDelete,
}: {
  group: IVnEndingGroup;
  title: string;
  showSpoilers: boolean;
  defaultOpen?: boolean;
  /** h2 on the page, h4 inside the character modal */
  heading?: 'h2' | 'h4';
  onDelete?: (ending: IVnEnding) => void;
}) {
  const { t } = useTranslation('media');
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {heading === 'h2' ? (
            <h2 className="text-lg font-semibold">{title}</h2>
          ) : (
            <h4 className="font-semibold">{title}</h4>
          )}
          <VnEndingBadges counts={group.counts} />
        </div>
        <Button
          size="sm"
          appearance="ghost"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          {open ? t('endings.hide') : t('endings.show')}
        </Button>
      </div>
      {open && (
        <VnEndingList endings={group.endings} showSpoilers={showSpoilers} onDelete={onDelete} />
      )}
    </div>
  );
}

/**
 * Form to add an ending. Moderators add it at once.
 * Other users send a proposal that a moderator reviews.
 */
export function VnEndingFormModal({
  open,
  onClose,
  characters,
  defaultCharacterId,
  canModerate,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  characters: IVnCharacter[];
  defaultCharacterId: string | null;
  canModerate: boolean;
  actions: VnEndingActions;
}) {
  const { t } = useTranslation('media');
  const [draft, setDraft] = useState<ICreateVnEndingPayload>({
    name: '',
    kind: 'good',
    characterId: defaultCharacterId,
    spoiler: 2,
  });
  const [nameError, setNameError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      setNameError(t('endings.nameRequired'));
      return;
    }
    setNameError(null);
    actions.create.mutate(
      { ...draft, name },
      {
        onSuccess: () => {
          if (!canModerate) toast.success(t('endings.proposalSent'));
          onClose();
        },
      }
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={canModerate ? t('endings.addTitle') : t('endings.proposeTitle')}
      actions={
        <>
          <Button appearance="ghost" onClick={onClose}>
            {t('routes.cancel')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="vn-ending-form"
            loading={actions.create.isPending}
          >
            {canModerate ? t('endings.add') : t('endings.propose')}
          </Button>
        </>
      }
    >
      <form id="vn-ending-form" className="flex flex-col gap-3" onSubmit={submit} noValidate>
        {!canModerate && (
          <p className="text-sm text-base-content/70">{t('endings.reviewNotice')}</p>
        )}
        <Field label={t('endings.name')} error={nameError} required>
          {(id) => (
            <input
              id={id}
              className="input w-full focus:input-primary"
              maxLength={ENDING_NAME_MAX_LENGTH}
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          )}
        </Field>
        <Field label={t('endings.kind')}>
          <DropdownSelect
            className="select w-full"
            value={draft.kind}
            onChange={(event) =>
              setDraft({ ...draft, kind: event.target.value as VnEndingKind })
            }
          >
            {KIND_ORDER.map((kind) => (
              <option key={kind} value={kind}>
                {t(`endings.kinds.${kind}`)}
              </option>
            ))}
          </DropdownSelect>
        </Field>
        <Field label={t('endings.character')}>
          <DropdownSelect
            className="select w-full"
            value={draft.characterId ?? ''}
            onChange={(event) =>
              setDraft({ ...draft, characterId: event.target.value || null })
            }
          >
            <option value="">{t('endings.noCharacter')}</option>
            {characters.map((character) => (
              <option key={character.characterId} value={character.characterId}>
                {character.name}
              </option>
            ))}
          </DropdownSelect>
        </Field>
        <Field label={t('routes.spoiler')}>
          <DropdownSelect
            className="select w-full"
            value={draft.spoiler}
            onChange={(event) => setDraft({ ...draft, spoiler: Number(event.target.value) })}
          >
            {VN_SPOILER_LEVELS.map((level) => (
              <option key={level} value={level}>
                {t(`routes.spoilerLevels.${level}`)}
              </option>
            ))}
          </DropdownSelect>
        </Field>
      </form>
    </Modal>
  );
}

/** Pending proposals. Moderators approve or reject them. Authors can withdraw their own. */
export function VnEndingProposals({
  proposals,
  characters,
  canModerate,
  showSpoilers,
  actions,
}: {
  proposals: IVnEndingProposal[];
  characters: IVnCharacter[];
  canModerate: boolean;
  showSpoilers: boolean;
  actions: VnEndingActions;
}) {
  const { t } = useTranslation('media');
  const characterName = (characterId: string | null) =>
    characters.find((character) => character.characterId === characterId)?.name ??
    t('endings.noCharacter');
  const busy = actions.approve.isPending || actions.remove.isPending;

  const reject = async (proposal: IVnEndingProposal) => {
    const confirmed = await confirmDialog(
      t(proposal.mine && !canModerate ? 'endings.withdrawConfirm' : 'endings.rejectConfirm', {
        name: proposal.name,
      }),
      {
        destructive: true,
        confirmLabel: proposal.mine && !canModerate ? t('endings.withdraw') : t('endings.reject'),
      }
    );
    if (confirmed) actions.remove.mutate(proposal._id);
  };

  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-semibold">
        {canModerate ? t('endings.pendingReview') : t('endings.myProposals')}
      </h3>
      <ul className="flex flex-col divide-y divide-base-300">
        {proposals.map((proposal) => (
          <li key={proposal._id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className={`${KIND_BADGE[proposal.kind]} w-16 shrink-0 justify-center`}>
              {t(`endings.kinds.${proposal.kind}`)}
            </span>
            <span
              className={
                showSpoilers || proposal.spoiler === 0 || proposal.mine
                  ? 'spoiler revealed'
                  : 'spoiler'
              }
            >
              {proposal.name}
            </span>
            <span className="text-xs text-base-content/70">
              {characterName(proposal.characterId)}
              {canModerate &&
                proposal.proposedBy &&
                ` · ${t('endings.proposedBy', { name: displayNameOf(proposal.proposedBy) })}`}
            </span>
            <span className="badge badge-warning badge-soft badge-sm">
              {t('endings.pending')}
            </span>
            <div className="ml-auto flex gap-1">
              {canModerate && (
                <Button
                  size="xs"
                  variant="success"
                  appearance="soft"
                  disabled={busy}
                  onClick={() => actions.approve.mutate(proposal._id)}
                >
                  <Check className="w-3.5 h-3.5" />
                  {t('endings.approve')}
                </Button>
              )}
              <Button size="xs" appearance="ghost" disabled={busy} onClick={() => reject(proposal)}>
                <X className="w-3.5 h-3.5" />
                {canModerate ? t('endings.reject') : t('endings.withdraw')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
