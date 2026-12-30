import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { renderMarkdownWithSpoilers } from '../../utils/markdown';
import Button from '../ui/Button';
import MarkdownContent from '../ui/MarkdownContent';

interface ExpandablePostContentProps {
  content: string;
  /** Show the full text without a toggle, for the page of a single post. */
  alwaysExpanded?: boolean;
  /** Content after the text, such as images. A collapsed post hides it. */
  children?: ReactNode;
}

/** Keep this value equal to the `max-h-60` class. */
const PREVIEW_HEIGHT = 240;
/** Do not collapse a post when the toggle would reveal only a few lines. */
const MIN_HIDDEN_HEIGHT = 72;

export default function ExpandablePostContent({
  content,
  alwaysExpanded = false,
  children,
}: ExpandablePostContentProps) {
  const { t } = useTranslation('social');
  const contentId = useId();
  const previewRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [isLong, setIsLong] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  useLayoutEffect(() => {
    const element = contentRef.current;
    if (!element || alwaysExpanded) return;

    const measure = () =>
      setIsLong(element.offsetHeight > PREVIEW_HEIGHT + MIN_HIDDEN_HEIGHT);

    measure();
    // Mention cards and width changes can change the height later.
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [alwaysExpanded, content]);

  const canToggle = isLong && !alwaysExpanded;
  const isCollapsed = canToggle && !isExpanded;

  const toggle = () => {
    const preview = previewRef.current;
    // Without this, the collapse leaves the reader far below the post.
    if (isExpanded && preview && preview.getBoundingClientRect().top < 0) {
      preview.scrollIntoView({ block: 'start' });
    }
    setIsExpanded(!isExpanded);
  };

  // Keyboard focus can reach a link in the hidden part of the post.
  const revealFocusedElement = (event: FocusEvent<HTMLDivElement>) => {
    if (!isCollapsed) return;
    const hiddenFrom = event.currentTarget.getBoundingClientRect().bottom;
    if (event.target.getBoundingClientRect().bottom > hiddenFrom) {
      setIsExpanded(true);
    }
  };

  return (
    <div className="mt-2">
      <div
        ref={previewRef}
        id={contentId}
        onFocus={revealFocusedElement}
        className={
          isCollapsed
            ? 'max-h-60 scroll-mt-32 overflow-clip [mask-image:linear-gradient(to_bottom,black_calc(100%-4rem),transparent)]'
            : 'scroll-mt-32'
        }
      >
        <MarkdownContent
          ref={contentRef}
          className="prose prose-sm max-w-none break-words text-base-content/90"
          html={renderMarkdownWithSpoilers(content, { allowImages: false })}
        />
      </div>
      {!isCollapsed && children}
      {canToggle && (
        <div className="mt-1 flex justify-center">
          <Button
            appearance="ghost"
            size="sm"
            aria-expanded={isExpanded}
            aria-controls={contentId}
            onClick={toggle}
          >
            {t(isExpanded ? 'activity.showLess' : 'activity.readMore')}
          </Button>
        </div>
      )}
    </div>
  );
}
