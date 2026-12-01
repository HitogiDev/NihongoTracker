import { EyeOff, ImageOff } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { postImageSrc } from '../../api/postsApi';
import type { IPostImage } from '../../types';
import PostImageViewer from './PostImageViewer';

/** `previewSrc` shows an image that is not saved yet, such as a local file. */
export type PostImageItem = IPostImage & { previewSrc?: string };

interface PostImagesProps {
  images: PostImageItem[];
  username: string;
  sensitive: boolean;
}

const GRID_CLASSES: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2',
  4: 'grid-cols-2',
};

function PostImage({
  image,
  src,
  alt,
  revealed,
  single,
  wide,
  onReveal,
  onOpen,
}: {
  image: PostImageItem;
  src: string;
  alt: string;
  revealed: boolean;
  single: boolean;
  wide: boolean;
  onReveal: () => void;
  onOpen: () => void;
}) {
  const { t } = useTranslation('social');
  const [failed, setFailed] = useState(false);
  const ratio =
    single && image.width && image.height
      ? Math.min(Math.max(image.width / image.height, 0.6), 2.4)
      : undefined;

  const frameClass = `relative overflow-hidden rounded-box bg-base-300 ${
    wide ? 'col-span-2' : ''
  } ${single ? (ratio ? 'max-h-[32rem]' : 'aspect-video') : wide ? 'aspect-video' : 'aspect-square'}`;

  if (failed) {
    return (
      <div
        className={`${frameClass} flex items-center justify-center gap-2 text-sm text-base-content/70`}
      >
        <ImageOff className="h-4 w-4" />
        {t('posts.imageFailed')}
      </div>
    );
  }

  return (
    <div
      className={frameClass}
      style={ratio ? { aspectRatio: String(ratio) } : undefined}
    >
      <button
        type="button"
        aria-label={t('posts.openImage')}
        tabIndex={revealed ? 0 : -1}
        className="block h-full w-full cursor-zoom-in"
        onClick={onOpen}
      >
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className={`h-full w-full ${single ? 'object-contain' : 'object-cover'} ${
            revealed ? '' : 'scale-110 blur-xl'
          }`}
        />
      </button>
      {!revealed && (
        <button
          type="button"
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-base-300/40 text-sm font-medium"
          onClick={onReveal}
        >
          <EyeOff className="h-5 w-5" />
          {t('posts.reveal')}
        </button>
      )}
    </div>
  );
}

export default function PostImages({
  images,
  username,
  sensitive,
}: PostImagesProps) {
  const { t } = useTranslation('social');
  const [revealed, setRevealed] = useState(!sensitive);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  if (images.length === 0) return null;
  const shown = images.slice(0, 4);
  const count = shown.length;
  const viewerImages = shown.map((image, index) => ({
    src: image.previewSrc ?? postImageSrc(image),
    alt: t('posts.imageAlt', { index: index + 1, username }),
  }));
  return (
    <>
      <div className={`mt-3 grid gap-1.5 ${GRID_CLASSES[count]}`}>
        {shown.map((image, index) => (
          <PostImage
            key={image._id}
            image={image}
            src={viewerImages[index].src}
            alt={viewerImages[index].alt}
            revealed={revealed}
            single={count === 1}
            wide={count === 3 && index === 0}
            onReveal={() => setRevealed(true)}
            onOpen={() => setViewerIndex(index)}
          />
        ))}
      </div>
      <PostImageViewer
        images={viewerImages}
        index={viewerIndex}
        onIndexChange={setViewerIndex}
      />
    </>
  );
}
