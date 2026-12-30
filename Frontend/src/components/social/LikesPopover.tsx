import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  getLikesFn,
  likesQueryKey,
  type LikeTarget,
} from '../../api/likesApi';
import { haptic } from '../../native/haptics';
import Spinner from '../ui/Spinner';
import LikesModal from './LikesModal';
import LikeUserLink from './LikeUserLink';

const PREVIEW_SIZE = 5;
const OPEN_DELAY_MS = 250;
const CLOSE_DELAY_MS = 200;
const HOLD_MS = 450;
const MOVE_TOLERANCE_PX = 10;
const POPOVER_WIDTH = 224;
const POPOVER_MAX_HEIGHT = 290;
const VIEWPORT_PADDING = 8;
const GAP = 4;

interface LikesPopoverProps {
  target: LikeTarget;
  /** Null when the target does not exist yet, so nobody liked it. */
  targetId: string | null;
  count: number;
  /**
   * The count is inside a link. A link cannot contain the keyboard button, and
   * holding a link already has a meaning on touch screens.
   */
  insideLink?: boolean;
  /** The like button or count. */
  children: ReactNode;
}

function positionFor(anchor: Element): CSSProperties {
  const rect = anchor.getBoundingClientRect();
  // `innerWidth` includes the scrollbar, which would cover the popover.
  const viewportWidth = document.documentElement.clientWidth;
  const left = Math.max(
    VIEWPORT_PADDING,
    Math.min(rect.left, viewportWidth - POPOVER_WIDTH - VIEWPORT_PADDING)
  );
  const spaceBelow = window.innerHeight - rect.bottom;
  const openAbove = spaceBelow < POPOVER_MAX_HEIGHT && rect.top > spaceBelow;
  return {
    position: 'fixed',
    left,
    width: POPOVER_WIDTH,
    ...(openAbove
      ? { bottom: window.innerHeight - rect.top + GAP }
      : { top: rect.bottom + GAP }),
  };
}

/** An open dialog covers the page, so its popover must render inside it. */
function portalRootFor(anchor: Element): Element {
  return anchor.closest('dialog[open]') ?? document.body;
}

/** Show who liked something: a short list on hover, and all users in a modal. */
export default function LikesPopover({
  target,
  targetId,
  count,
  insideLink = false,
  children,
}: LikesPopoverProps) {
  const { t } = useTranslation(['social', 'common']);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const holdStart = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  const [popover, setPopover] = useState<{
    style: CSSProperties;
    root: Element;
  } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  // Feeds have many like buttons, so the dialog mounts on its first use.
  const [modalRoot, setModalRoot] = useState<Element | null>(null);

  const hasLikes = Boolean(targetId) && count > 0;
  const open = hasLikes && popover !== null;

  const preview = useQuery({
    queryKey: [...likesQueryKey(target, targetId ?? ''), 'preview'],
    queryFn: () => getLikesFn(target, targetId!, 1, PREVIEW_SIZE),
    enabled: open,
    staleTime: 30 * 1000,
    meta: { persist: false },
  });

  const close = useCallback(() => {
    clearTimeout(hoverTimer.current);
    setPopover(null);
  }, []);

  const openModal = () => {
    close();
    if (!anchorRef.current) return;
    setModalRoot(portalRootFor(anchorRef.current));
    setModalOpen(true);
  };

  useEffect(
    () => () => {
      clearTimeout(hoverTimer.current);
      clearTimeout(holdTimer.current);
    },
    []
  );

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close]);

  // The popover is a React child of the anchor, so entering it also runs this handler.
  const handleEnter = (event: ReactPointerEvent) => {
    if (event.pointerType === 'touch' || !hasLikes) return;
    clearTimeout(hoverTimer.current);
    if (open) return;
    hoverTimer.current = setTimeout(() => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      setPopover({ style: positionFor(anchor), root: portalRootFor(anchor) });
    }, OPEN_DELAY_MS);
  };

  const handleLeave = (event: ReactPointerEvent) => {
    if (event.pointerType === 'touch') return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(close, CLOSE_DELAY_MS);
  };

  const cancelHold = () => {
    clearTimeout(holdTimer.current);
    holdTimer.current = undefined;
  };

  const startHold = (event: ReactPointerEvent) => {
    cancelHold();
    held.current = false;
    if (event.pointerType !== 'touch' || !hasLikes || insideLink) return;
    holdStart.current = { x: event.clientX, y: event.clientY };
    holdTimer.current = setTimeout(() => {
      holdTimer.current = undefined;
      held.current = true;
      haptic('light');
      openModal();
    }, HOLD_MS);
  };

  const moveHold = (event: ReactPointerEvent) => {
    const { x, y } = holdStart.current;
    if (Math.hypot(event.clientX - x, event.clientY - y) > MOVE_TOLERANCE_PX) {
      cancelHold();
    }
  };

  return (
    <>
      <span
        ref={anchorRef}
        className="relative inline-flex shrink-0"
        onPointerEnter={handleEnter}
        onPointerLeave={handleLeave}
      >
        <span
          className="inline-flex select-none"
          onPointerDownCapture={startHold}
          onPointerMoveCapture={moveHold}
          onPointerUpCapture={cancelHold}
          onPointerCancelCapture={cancelHold}
          onContextMenu={(event) => {
            if (held.current || holdTimer.current) event.preventDefault();
          }}
          onClickCapture={(event) => {
            // The hold opens the list only. It must not also toggle the like.
            if (!held.current) return;
            held.current = false;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          {children}
        </span>
        {hasLikes && !insideLink && (
          <button
            type="button"
            className="btn btn-xs sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-full focus-visible:right-0 focus-visible:z-10 focus-visible:whitespace-nowrap"
            onClick={openModal}
          >
            {t('reactions.showLikes')}
          </button>
        )}
        {open &&
          createPortal(
            // React events cross portals. Keep clicks away from the card or link around the anchor.
            <div
              className="surface-raised z-[1000] p-2 text-base-content"
              style={popover.style}
              onClick={(event) => event.stopPropagation()}
            >
              <p className="px-2 pb-1 text-xs font-semibold text-base-content/70">
                {t('reactions.likedBy')}
              </p>
              {preview.isPending && (
                <div className="flex justify-center py-3" role="status">
                  <Spinner size="sm" />
                </div>
              )}
              {preview.isError && !preview.data && (
                <p className="px-2 py-1 text-sm">{t('common:errors.loadFailed')}</p>
              )}
              <ul>
                {preview.data?.users.map((user) => (
                  <li key={user._id}>
                    <LikeUserLink user={user} size="sm" onNavigate={close} />
                  </li>
                ))}
              </ul>
              {preview.data?.hasMore && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm mt-1 w-full"
                  onClick={openModal}
                >
                  {t('reactions.viewAll', { count: preview.data.total })}
                </button>
              )}
            </div>,
            popover.root
          )}
      </span>
      {/* The modal stays outside the anchor, so moving over it does not open the popover. */}
      {modalRoot &&
        targetId &&
        createPortal(
          <div
            className="contents"
            onClick={(event) => event.stopPropagation()}
          >
            <LikesModal
              target={target}
              targetId={targetId}
              open={modalOpen}
              onClose={() => setModalOpen(false)}
            />
          </div>,
          modalRoot
        )}
    </>
  );
}
