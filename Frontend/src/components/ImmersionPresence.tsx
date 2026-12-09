import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ParseKeys } from 'i18next';
import { Link } from 'react-router-dom';
import { getImmersionPresenceFn } from '../api/trackerApi';

const POLL_MS = 30_000;
const TICK_MS = 15_000;
/** The server drops a presence 90 seconds after the last update. */
const MAX_DRIFT_SECONDS = 90;
const LINKABLE_TYPES = new Set([
  'anime',
  'manga',
  'light-novel',
  'vn',
  'game',
  'movie',
  'tv show',
]);

type PresenceVerb = 'reading' | 'watching' | 'listening' | 'playing' | 'immersing';

const VERBS: Record<string, PresenceVerb> = {
  vn: 'reading',
  manga: 'reading',
  'light-novel': 'reading',
  reading: 'reading',
  anime: 'watching',
  movie: 'watching',
  'tv show': 'watching',
  video: 'watching',
  audio: 'listening',
  game: 'playing',
};

const VERB_LABELS: Record<PresenceVerb, ParseKeys<'profile'>> = {
  reading: 'presence.verbs.reading',
  watching: 'presence.verbs.watching',
  listening: 'presence.verbs.listening',
  playing: 'presence.verbs.playing',
  immersing: 'presence.verbs.immersing',
};

/** A live pill in the profile header for the current Desktop Companion or extension session. */
export default function ImmersionPresence({ username }: { username: string }) {
  const { t } = useTranslation('profile');
  const { data } = useQuery({
    queryKey: ['immersionPresence', username],
    queryFn: () => getImmersionPresenceFn(username),
    refetchInterval: POLL_MS,
    staleTime: POLL_MS / 2,
    retry: false,
    meta: { persist: false, silentError: true },
  });
  const [now, setNow] = useState(() => Date.now());
  const active = data?.active === true;

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, [active]);

  if (!data?.active) return null;

  // The client adds the time since the last update. The cap limits clock skew.
  const sinceUpdate = Math.min(
    MAX_DRIFT_SECONDS,
    Math.max(0, (now - Date.parse(data.updatedAt)) / 1000)
  );
  const totalMinutes = Math.floor((data.elapsedSeconds + sinceUpdate) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const duration =
    hours > 0
      ? t('presence.hours', { hours, minutes })
      : t('presence.minutes', { minutes });
  const source =
    data.source === 'extension'
      ? t('presence.sourceExtension')
      : t('presence.sourceDesktop');
  const verb = t(VERB_LABELS[VERBS[data.mediaType] ?? 'immersing']);
  const label = data.mediaTitle
    ? t('presence.label', { verb, title: data.mediaTitle, duration, source })
    : t('presence.labelHidden', { verb, duration, source });

  const content = (
    <>
      <span className="inline-grid shrink-0 *:[grid-area:1/1]" aria-hidden="true">
        <span className="status status-success motion-safe:animate-ping" />
        <span className="status status-success" />
      </span>
      <span className="shrink-0 font-semibold whitespace-nowrap">{verb}</span>
      {data.mediaTitle && (
        <span className="min-w-0 truncate">{data.mediaTitle}</span>
      )}
      <span className="shrink-0 whitespace-nowrap text-white/80">
        · {duration}
      </span>
    </>
  );
  const className =
    'mt-2 inline-flex max-w-full items-center gap-2 rounded-full bg-black/40 px-3 py-1 text-sm text-white backdrop-blur-sm';

  if (data.mediaId && LINKABLE_TYPES.has(data.mediaType)) {
    return (
      <Link
        to={`/${data.mediaType}/${encodeURIComponent(data.mediaId)}`}
        className={`${className} hover:bg-black/55`}
        title={label}
        aria-label={label}
      >
        {content}
      </Link>
    );
  }

  return (
    <div className={className} title={label} role="status" aria-label={label}>
      {content}
    </div>
  );
}
