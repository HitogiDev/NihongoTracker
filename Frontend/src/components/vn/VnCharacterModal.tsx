import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import DropdownSelect from '../ui/DropdownSelect';
import VnRouteControls from './VnRouteControls';
import { VnEndingsSection } from './VnEndings';
import { vnRouteLabel } from '../../utils/vnRoutes';
import { VN_ROUTE_TYPES, type VnRouteActions } from '../../hooks/useVnRoutes';
import type {
  IVnCharacter,
  IVnEnding,
  IVnEndingGroup,
  IVnRoute,
  VnRouteType,
} from '../../types';

const SPOILER_PATTERN = /\[spoiler\]([\s\S]*?)\[\/spoiler\]/gi;

/** Render VNDB text. Spoiler parts use the shared click-to-reveal `.spoiler` style. */
export function VndbText({ text, revealed }: { text: string; revealed: boolean }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(SPOILER_PATTERN)) {
    const index = match.index ?? 0;
    parts.push(text.slice(last, index));
    parts.push(
      <span key={index} className={revealed ? 'spoiler revealed' : 'spoiler'}>
        {match[1]}
      </span>
    );
    last = index + match[0].length;
  }
  parts.push(text.slice(last));
  return <p className="whitespace-pre-line text-sm leading-relaxed">{parts}</p>;
}

interface VnCharacterModalProps {
  character: IVnCharacter | null;
  routes: IVnRoute[];
  endings?: IVnEndingGroup;
  /** Open the ending list at once, when the user chose the ending badges */
  endingsOpen?: boolean;
  /** Open the ending form for this character. Set for signed-in users. */
  onAddEnding?: (characterId: string) => void;
  addEndingLabel?: string;
  /** Set for moderators */
  onDeleteEnding?: (ending: IVnEnding) => void;
  actions: VnRouteActions;
  loggedIn: boolean;
  showSpoilers: boolean;
  blurAdult: boolean;
  onClose: () => void;
}

export default function VnCharacterModal({
  character,
  routes,
  endings,
  endingsOpen = false,
  onAddEnding,
  addEndingLabel,
  onDeleteEnding,
  actions,
  loggedIn,
  showSpoilers,
  blurAdult,
  onClose,
}: VnCharacterModalProps) {
  const { t, i18n } = useTranslation('media');
  const [newType, setNewType] = useState<VnRouteType>('main');

  const facts: Array<[string, string]> = [];
  if (character?.age) facts.push([t('characters.age'), String(character.age)]);
  if (character?.height) facts.push([t('characters.height'), `${character.height} cm`]);
  if (character?.birthMonth && character.birthDay) {
    facts.push([
      t('characters.birthday'),
      new Date(2000, character.birthMonth - 1, character.birthDay).toLocaleDateString(
        i18n.language,
        { month: 'long', day: 'numeric' }
      ),
    ]);
  }
  if (character?.bloodType) facts.push([t('characters.bloodType'), character.bloodType]);

  return (
    <Modal open={character !== null} onClose={onClose} size="lg" title={character?.name}>
      {character && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 sm:flex-row">
            {character.image && (
              <img
                src={character.image}
                alt=""
                className={`w-32 self-center rounded-box object-cover sm:self-start ${
                  blurAdult && character.isAdultImage ? 'blur-md' : ''
                }`}
              />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              {character.original && (
                <p className="text-base-content/70">{character.original}</p>
              )}
              <span className="badge badge-outline badge-sm">
                {t(`characters.roles.${character.role}`)}
              </span>
              {facts.length > 0 && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  {facts.map(([label, value]) => (
                    <div key={label} className="contents">
                      <dt className="text-base-content/70">{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </div>

          {character.description && (
            <VndbText text={character.description} revealed={showSpoilers} />
          )}

          <div className="divider my-0" />
          <div className="flex flex-col gap-3">
            <h4 className="font-semibold">{t('routes.title')}</h4>
            {routes.map((route) => (
              <div key={route._id} className="flex flex-col gap-1">
                {routes.length > 1 && <p className="text-sm font-medium">{vnRouteLabel(route, t)}</p>}
                <VnRouteControls route={route} actions={actions} loggedIn={loggedIn} />
              </div>
            ))}
            {routes.length === 0 && (
              <p className="text-sm text-base-content/70">{t('routes.none')}</p>
            )}
            {routes.length === 0 && loggedIn && (
              <div className="flex flex-wrap items-center gap-2">
                <DropdownSelect
                  className="select select-sm w-40"
                  aria-label={t('routes.type')}
                  value={newType}
                  onChange={(event) => setNewType(event.target.value as VnRouteType)}
                >
                  {VN_ROUTE_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {t(`routes.types.${value}`)}
                    </option>
                  ))}
                </DropdownSelect>
                <Button
                  size="sm"
                  variant="primary"
                  loading={actions.create.isPending}
                  onClick={() =>
                    actions.create.mutate({
                      name: character.name,
                      characterId: character.characterId,
                      type: newType,
                      spoiler: character.spoiler,
                    })
                  }
                >
                  <Plus className="w-4 h-4" />
                  {t('routes.hasRoute')}
                </Button>
              </div>
            )}
          </div>

          {(endings || onAddEnding) && (
            <>
              <div className="divider my-0" />
              {endings ? (
                <VnEndingsSection
                  group={endings}
                  title={t('endings.title')}
                  showSpoilers={showSpoilers}
                  defaultOpen={endingsOpen}
                  onDelete={onDeleteEnding}
                />
              ) : (
                <h4 className="font-semibold">{t('endings.title')}</h4>
              )}
              {onAddEnding && (
                <Button
                  size="sm"
                  appearance="outline"
                  className="self-start"
                  onClick={() => onAddEnding(character.characterId)}
                >
                  <Plus className="w-4 h-4" />
                  {addEndingLabel}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
