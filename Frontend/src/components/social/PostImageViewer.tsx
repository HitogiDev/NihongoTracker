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

export default function PostImageViewer({
  images,
  index,
  onIndexChange,
}: PostImageViewerProps) {
  const { t } = useTranslation('social');
  const { t: tCommon } = useTranslation('common');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const touchStartX = useRef<number | null>(null);
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const open = index !== null && images.length > 0;
  const current = open ? Math.min(index, images.length - 1) : 0;
  const multiple = images.length > 1;

  const close = () => onIndexChange(null);
  const step = (delta: number) => {
    if (!open || !multiple) return;
    onIndexChange((current + delta + images.length) % images.length);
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
          className="relative flex h-full w-full items-center justify-center p-4 sm:p-12"
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
          onTouchStart={(event) => {
            touchStartX.current = event.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(event) => {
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
              key={image.src}
              src={image.src}
              alt={image.alt}
              className="max-h-full max-w-full rounded-box object-contain shadow-lg"
              onError={() =>
                setFailed((state) => ({ ...state, [current]: true }))
              }
            />
          )}

          <div className="absolute right-3 top-3 flex gap-2">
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
                className="btn btn-circle absolute left-3 top-1/2 -translate-y-1/2"
                aria-label={t('posts.previousImage')}
                title={t('posts.previousImage')}
                onClick={() => step(-1)}
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                className="btn btn-circle absolute right-3 top-1/2 -translate-y-1/2"
                aria-label={t('posts.nextImage')}
                title={t('posts.nextImage')}
                onClick={() => step(1)}
              >
                <ChevronRight className="h-5 w-5" />
              </button>
              <span className="badge badge-neutral absolute bottom-4 left-1/2 -translate-x-1/2">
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
