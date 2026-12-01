import { Image, Link2, Lock, Upload } from 'lucide-react';
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useNativeDismiss } from '../../native/useNativeDismiss';
import { isMobileApp } from '../../utils/nativeRuntime';
import { POST_IMAGES_MAX, POST_UPLOAD_TYPES } from '../../utils/postAccess';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Modal from '../ui/Modal';

const SMALL_SCREEN = '(max-width: 639px)';

function useCompactPicker() {
  const [small, setSmall] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(SMALL_SCREEN).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(SMALL_SCREEN);
    const update = () => setSmall(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return small || isMobileApp();
}

interface PostImagePickerProps {
  imageCount: number;
  canUpload: boolean;
  /** Return an error message, or null when the link was added. */
  onAddLink: (url: string) => string | null;
  onAddFiles: (files: FileList | null) => void;
  /** Attached image thumbnails. The modal shows them. */
  thumbnails: ReactNode;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
}

export default function PostImagePicker({
  imageCount,
  canUpload,
  onAddLink,
  onAddFiles,
  thumbnails,
}: PostImagePickerProps) {
  const { t } = useTranslation('social');
  const compact = useCompactPicker();
  const [open, setOpen] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [linkError, setLinkError] = useState('');
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canAddImage = imageCount < POST_IMAGES_MAX;
  const menuOpen = open && compact;
  const label = t('posts.imagesLabel', { count: imageCount, max: POST_IMAGES_MAX });

  const close = () => {
    setOpen(false);
    setLinkError('');
  };
  useNativeDismiss(menuOpen, close);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
        setLinkError('');
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [menuOpen]);

  useLayoutEffect(() => {
    if (!menuOpen) {
      setPosition(null);
      return undefined;
    }
    const update = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const padding = 8;
      const width = Math.min(320, window.innerWidth - padding * 2);
      const left = Math.max(
        padding,
        Math.min(rect.left, window.innerWidth - width - padding),
      );
      const height = menuRef.current?.offsetHeight ?? 220;
      const below = rect.bottom + 4;
      const top =
        below + height > window.innerHeight - padding && rect.top - height - 4 > padding
          ? rect.top - height - 4
          : below;
      setPosition({ top, left, width });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [menuOpen]);

  const addLink = () => {
    if (!linkValue.trim() || !canAddImage) return;
    const error = onAddLink(linkValue);
    if (error) {
      setLinkError(error);
      return;
    }
    setLinkValue('');
    setLinkError('');
    if (compact) close();
  };

  const chooseFiles = (files: FileList | null) => {
    onAddFiles(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (compact) close();
  };

  const linkInput = (id?: string) => (
    <div className="join w-full">
      <input
        id={id}
        type="url"
        inputMode="url"
        className="input input-sm join-item focus:input-primary w-full"
        placeholder={t('posts.linkPlaceholder')}
        aria-label={t('posts.linkPlaceholder')}
        value={linkValue}
        disabled={!canAddImage}
        onChange={(event) => {
          setLinkValue(event.target.value);
          setLinkError('');
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            addLink();
          }
          if (event.key === 'Escape' && compact) close();
        }}
      />
      <button
        type="button"
        className="join-item btn btn-outline btn-sm"
        disabled={!canAddImage || !linkValue.trim()}
        onClick={addLink}
      >
        <Link2 className="h-4 w-4" />
        {t('posts.addLinkButton')}
      </button>
    </div>
  );

  const uploadSection = canUpload ? (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        appearance="outline"
        disabled={!canAddImage}
        onClick={() => fileInputRef.current?.click()}
      >
        <Upload className="h-4 w-4" />
        {t('posts.upload')}
      </Button>
      <span className="text-xs text-base-content/70">{t('posts.uploadHint')}</span>
    </div>
  ) : (
    <div className="surface-muted flex flex-wrap items-center gap-2 p-2 text-xs text-base-content/70">
      <Lock className="h-4 w-4 shrink-0 text-warning" />
      <span className="min-w-0 flex-1">{t('posts.uploadLocked')}</span>
      <Link to="/support" className="btn btn-warning btn-outline btn-xs">
        {t('posts.uploadLockedShort')}
      </Link>
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={
          open
            ? 'btn btn-ghost btn-active btn-sm btn-square relative'
            : 'btn btn-ghost btn-sm btn-square relative'
        }
        title={label}
        aria-label={label}
        aria-haspopup={compact ? 'menu' : 'dialog'}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Image className="h-4 w-4" />
        {imageCount > 0 && (
          <span className="badge badge-primary badge-xs absolute -right-1 -top-1">
            {imageCount}
          </span>
        )}
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept={POST_UPLOAD_TYPES.join(',')}
        multiple
        className="hidden"
        onChange={(event) => chooseFiles(event.target.files)}
      />

      {menuOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="surface-raised z-[1000] flex flex-col gap-3 p-3"
            style={{
              position: 'fixed',
              top: position?.top ?? -9999,
              left: position?.left ?? 0,
              width: position?.width ?? 320,
            }}
          >
            <p className="text-sm font-medium">{label}</p>
            {uploadSection}
            <div className="flex flex-col gap-1">
              {linkInput()}
              {linkError && <p className="text-xs text-error">{linkError}</p>}
            </div>
          </div>,
          document.body,
        )}

      {!compact &&
        createPortal(
          <Modal
            open={open}
            onClose={close}
            title={label}
            actions={
              <Button variant="primary" onClick={close}>
                {t('posts.imagesDone')}
              </Button>
            }
          >
            <div className="flex flex-col gap-4">
              <Field
                label={t('posts.imageLink')}
                hint={t('posts.linkHint')}
                error={linkError || undefined}
              >
                {(id) => linkInput(id)}
              </Field>
              {uploadSection}
              {thumbnails}
            </div>
          </Modal>,
          document.body,
        )}
    </>
  );
}
