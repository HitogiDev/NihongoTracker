import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Flag } from 'lucide-react';
import Button from '../ui/Button';
import type { IVnEnding, IVnEndingGroup, VnEndingKind } from '../../types';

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
}: {
  endings: IVnEnding[];
  showSpoilers: boolean;
}) {
  const { t } = useTranslation('media');
  return (
    <ul className="flex flex-col gap-2">
      {endings.map((ending) => (
        <li key={ending._id} className="flex items-center gap-2 text-sm">
          <span className={`${KIND_BADGE[ending.kind]} w-16 shrink-0 justify-center`}>
            {t(`endings.kinds.${ending.kind}`)}
          </span>
          <span
            className={showSpoilers || ending.spoiler === 0 ? 'spoiler revealed' : 'spoiler'}
          >
            {ending.name}
          </span>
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
}: {
  group: IVnEndingGroup;
  title: string;
  showSpoilers: boolean;
  defaultOpen?: boolean;
  /** h2 on the page, h4 inside the character modal */
  heading?: 'h2' | 'h4';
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
      {open && <VnEndingList endings={group.endings} showSpoilers={showSpoilers} />}
    </div>
  );
}
