import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

export interface ViewerImage {
  src: string;
  alt: string;
}

interface PostImageViewerProps {
  images: ViewerImage[];
  /** Index of the open image, or null when the viewer is closed. */
  index: number | null;
  onIndexChange: (index: number | null) => void;
}

const SWIPE_DISTANCE = 50;
const MIN_ZOOM = 2;
const MAX_ZOOM = 8;

interface ZoomState {
  scale: number;
  originX: number;
  originY: number;
}

const clampPercent = (value: number) => Math.min(100, Math.max(0, value));

/**
 * Converts a pointer position to a transform origin in percent of the image.
 * Offset values ignore the CSS transform, so the result stays stable while zoomed.
 */
function originFromPoint(img: HTMLImageElement, x: number, y: number) {
  const parent = img.offsetParent?.getBoundingClientRect();
  const left = (parent?.left ?? 0) + img.offsetLeft;
  const top = (parent?.top ?? 0) + img.offsetTop;
  return {
    originX: clampPercent(((x - left) / img.offsetWidth) * 100),
    originY: clampPercent(((y - top) / img.offsetHeight) * 100),
  };
}

export default function PostImageViewer({
  images,
  index,
  onIndexChange,
}: PostImageViewerProps) {
  const { t } = useTranslation('social');
  const { t: tCommon } = useTranslation('common');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const touchStartX = useRef<number | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const [zoom, setZoom] = useState<ZoomState | null>(null);
  const open = index !== null && images.length > 0;
  const current = open ? Math.min(index, images.length - 1) : 0;
  const multiple = images.length > 1;

  const close = () => onIndexChange(null);
  const step = (delta: number) => {
    if (!open || !multiple) return;
    onIndexChange((current + delta + images.length) % images.length);
  };

  useEffect(() => {
    setZoom(null);
  }, [current, open]);

  const toggleZoom = (x: number, y: number) => {
    const img = imageRef.current;
    if (!img) return;
    if (zoom) {
      setZoom(null);
      return;
    }
    // Zoom to the natural resolution, but always enlarge at least MIN_ZOOM times.
    const natural =
      img.offsetWidth > 0 ? img.naturalWidth / img.offsetWidth : MIN_ZOOM;
    const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, natural));
    setZoom({ scale, ...originFromPoint(img, x, y) });
  };

  const pan = (x: number, y: number) => {
    const img = imageRef.current;
    if (!img || !zoom) return;
    const { originX, originY } = originFromPoint(img, x, y);
    setZoom((state) => (state ? { ...state, originX, originY } : state));
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const handleCancel = (event: Event) => {
      event.preventDefault();
      onIndexChange(null);
    };
    // The Android back button can close the dialog directly.
    const handleClose = () => onIndexChange(null);
    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleClose);
    };
  }, [onIndexChange]);

  const image = images[current];

  return createPortal(
    <dialog
      ref={dialogRef}
      className="modal"
      aria-label={t('posts.imageViewer')}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') step(-1);
        if (event.key === 'ArrowRight') step(1);
      }}
    >
      {open && image && (
        <div
          className="relative flex h-dvh w-full items-center justify-center overflow-hidden p-4 sm:p-12"
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
          onMouseMove={(event) => pan(event.clientX, event.clientY)}
          onTouchStart={(event) => {
            touchStartX.current = event.touches[0]?.clientX ?? null;
          }}
          onTouchMove={(event) => {
            const touch = event.touches[0];
            if (zoom && touch) pan(touch.clientX, touch.clientY);
          }}
          onTouchEnd={(event) => {
            if (zoom) {
              touchStartX.current = null;
              return;
            }
            const start = touchStartX.current;
            const end = event.changedTouches[0]?.clientX;
            touchStartX.current = null;
            if (start === null || end === undefined) return;
            if (end - start > SWIPE_DISTANCE) step(-1);
            if (start - end > SWIPE_DISTANCE) step(1);
          }}
        >
          {failed[current] ? (
            <p className="rounded-box bg-base-100 p-4 text-sm">
              {t('posts.imageFailed')}
            </p>
          ) : (
            <img
              ref={imageRef}
              key={image.src}
              src={image.src}
              alt={image.alt}
              draggable={false}
              className={
                zoom
                  ? 'max-h-full max-w-full cursor-zoom-out select-none rounded-box object-contain shadow-lg transition-transform duration-200 motion-reduce:transition-none'
                  : 'max-h-full max-w-full cursor-zoom-in select-none rounded-box object-contain shadow-lg transition-transform duration-200 motion-reduce:transition-none'
              }
              style={
                zoom
                  ? {
                      transform: `scale(${zoom.scale})`,
                      transformOrigin: `${zoom.originX}% ${zoom.originY}%`,
                    }
                  : undefined
              }
              onClick={(event) => toggleZoom(event.clientX, event.clientY)}
              onError={() =>
                setFailed((state) => ({ ...state, [current]: true }))
              }
            />
          )}

          <div className="absolute right-3 top-3 z-10 flex gap-2">
            <a
              href={image.src}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-circle"
              aria-label={t('posts.openImage')}
              title={t('posts.openImage')}
            >
              <ExternalLink className="h-4 w-4" />
            </a>
            <button
              type="button"
              className="btn btn-sm btn-circle"
              aria-label={tCommon('close')}
              title={tCommon('close')}
              onClick={close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {multiple && (
            <>
              <button
                type="button"
                className="btn btn-circle absolute left-3 top-1/2 z-10 -translate-y-1/2"
                aria-label={t('posts.previousImage')}
                title={t('posts.previousImage')}
                onClick={() => step(-1)}
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                className="btn btn-circle absolute right-3 top-1/2 z-10 -translate-y-1/2"
                aria-label={t('posts.nextImage')}
                title={t('posts.nextImage')}
                onClick={() => step(1)}
              >
                <ChevronRight className="h-5 w-5" />
              </button>
              <span className="badge badge-neutral absolute bottom-4 left-1/2 z-10 -translate-x-1/2">
                {current + 1} / {images.length}
              </span>
            </>
          )}
        </div>
      )}
    </dialog>,
    document.body,
  );
}
