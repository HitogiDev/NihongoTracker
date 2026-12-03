import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import OfflineImage from '../OfflineImage';

const FEED_CARD_SURFACE_CLASSES = {
  muted: 'surface-muted',
  default: 'surface',
} as const;

export interface FeedCardCover {
  src: string;
  href: string;
  alt: string;
  blur?: boolean;
}

interface FeedCardProps {
  id?: string;
  surface?: keyof typeof FEED_CARD_SURFACE_CLASSES;
  highlighted?: boolean;
  /** The media cover in a left column. It floats beside the text when `expanded` is true. */
  cover?: FeedCardCover | null;
  expanded?: boolean;
  frameStyle?: CSSProperties | null;
  backgroundStyle?: CSSProperties | null;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}

function CoverImage({
  cover,
  className,
}: {
  cover: FeedCardCover;
  className: string;
}) {
  return (
    <Link to={cover.href} className={className} aria-label={cover.alt}>
      <OfflineImage
        src={cover.src}
        alt={cover.alt}
        loading="lazy"
        className={cover.blur ? 'h-full w-full object-cover blur-md' : 'h-full w-full object-cover'}
      />
    </Link>
  );
}

/** The shared card layout of the activity feed, profile logs, and posts. */
export default function FeedCard({
  id,
  surface = 'muted',
  highlighted = false,
  cover,
  expanded = false,
  frameStyle,
  backgroundStyle,
  ariaLabel,
  className = '',
  children,
}: FeedCardProps) {
  const floatCover = Boolean(cover && expanded);

  return (
    <div
      className={frameStyle ? 'rounded-box' : 'contents'}
      style={frameStyle ?? undefined}
    >
      <article
        id={id}
        aria-label={ariaLabel}
        className={`card card-sm ${FEED_CARD_SURFACE_CLASSES[surface]} relative shadow-sm overflow-visible transition-shadow duration-300 hover:shadow-lg ${highlighted ? 'ring-2 ring-primary' : ''} ${className}`}
      >
        {backgroundStyle && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-box"
            style={backgroundStyle}
          />
        )}
        <div
          className={
            floatCover
              ? 'relative flow-root'
              : cover
                ? 'relative grid min-h-36 grid-cols-[5.75rem_minmax(0,1fr)] sm:grid-cols-[6.5rem_minmax(0,1fr)]'
                : 'relative'
          }
        >
          {cover && !floatCover && (
            <CoverImage
              cover={cover}
              className="relative min-h-36 overflow-hidden rounded-l-box bg-base-300"
            />
          )}
          <div
            className={
              floatCover
                ? 'flow-root min-w-0 p-3 sm:p-4'
                : 'card-body min-w-0 gap-0 p-3 sm:p-4'
            }
          >
            {cover && floatCover && (
              <CoverImage
                cover={cover}
                className="float-left mb-3 mr-4 h-56 w-28 overflow-hidden rounded-box bg-base-300 ring-1 ring-base-content/10 sm:h-64 sm:w-36"
              />
            )}
            {children}
          </div>
        </div>
      </article>
    </div>
  );
}
