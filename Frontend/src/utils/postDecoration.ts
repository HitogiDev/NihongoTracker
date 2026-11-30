import type { CSSProperties } from 'react';
import { externalPostImageSrc, postImageSrc } from '../api/postsApi';
import type {
  IPostDecoration,
  PostBackgroundPattern,
  PostBackgroundType,
  PostBorderStyle,
} from '../types';

/** Keep aligned with `POST_DECORATION_DEFAULTS` in `Backend/src/services/postDecoration.ts`. */
export const DEFAULT_POST_DECORATION: IPostDecoration = {
  border: { style: 'none', color1: '#a855f7', color2: '#ec4899' },
  background: {
    type: 'none',
    color: '#1e293b',
    pattern: 'dots',
    patternColor: '#a855f7',
    patternBackdrop: false,
    opacity: 100,
    image: null,
  },
};

export const POST_BORDER_STYLES: PostBorderStyle[] = [
  'none',
  'solid',
  'dashed',
  'dotted',
  'double',
  'gradient',
  'glow',
];

export const POST_BACKGROUND_TYPES: PostBackgroundType[] = [
  'none',
  'color',
  'pattern',
  'image',
];

export const POST_BACKGROUND_PATTERNS: PostBackgroundPattern[] = [
  'dots',
  'grid',
  'stripes',
  'checks',
  'zigzag',
  'seigaiha',
];

export function hasPostDecoration(
  decoration: IPostDecoration | null | undefined,
): decoration is IPostDecoration {
  return Boolean(
    decoration &&
      (decoration.border.style !== 'none' ||
        decoration.background.type !== 'none'),
  );
}

/** Pattern layers drawn with CSS gradients, so they stay sharp at any zoom. */
export function patternStyle(
  pattern: PostBackgroundPattern,
  color: string,
): CSSProperties {
  switch (pattern) {
    case 'dots':
      return {
        backgroundImage: `radial-gradient(${color} 1.5px, transparent 1.6px)`,
        backgroundSize: '16px 16px',
      };
    case 'grid':
      return {
        backgroundImage: `linear-gradient(${color} 1px, transparent 1px), linear-gradient(90deg, ${color} 1px, transparent 1px)`,
        backgroundSize: '20px 20px',
      };
    case 'stripes':
      return {
        backgroundImage: `repeating-linear-gradient(45deg, ${color} 0 6px, transparent 6px 18px)`,
      };
    case 'checks':
      return {
        backgroundImage: `conic-gradient(${color} 25%, transparent 0 50%, ${color} 0 75%, transparent 0)`,
        backgroundSize: '24px 24px',
      };
    case 'zigzag':
      return {
        backgroundImage: `linear-gradient(135deg, ${color} 25%, transparent 25%), linear-gradient(225deg, ${color} 25%, transparent 25%), linear-gradient(45deg, ${color} 25%, transparent 25%), linear-gradient(315deg, ${color} 25%, transparent 25%)`,
        backgroundPosition: '10px 0, 10px 0, 0 0, 0 0',
        backgroundSize: '20px 20px',
      };
    case 'seigaiha':
      return {
        backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(seigaihaSvg(color))}")`,
        backgroundSize: `${SEIGAIHA_RADIUS * 2}px ${SEIGAIHA_RADIUS}px`,
      };
  }
}

const SEIGAIHA_RADIUS = 18;
/** Ring edges as fractions of the radius, from the outside in. */
const SEIGAIHA_RINGS = [1, 0.86, 0.68, 0.54, 0.36, 0.22];

/**
 * Seigaiha tile with overlapping wave scales.
 * Each row hides the row behind it, so the scales are drawn in a luminance mask.
 * The mask keeps the gaps transparent, so a backdrop color shows through.
 */
function seigaihaSvg(color: string): string {
  const r = SEIGAIHA_RADIUS;
  const circles: string[] = [];
  for (let row = -1; row <= 4; row += 1) {
    const cy = (row * r) / 2;
    const centers = row % 2 === 0 ? [0, 2 * r] : [r];
    for (const cx of centers) {
      SEIGAIHA_RINGS.forEach((fraction, index) => {
        const fill = index % 2 === 0 ? 'white' : 'black';
        circles.push(
          `<circle cx="${cx}" cy="${cy}" r="${(fraction * r).toFixed(2)}" fill="${fill}"/>`,
        );
      });
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${2 * r}" height="${r}" viewBox="0 0 ${2 * r} ${r}"><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${2 * r}" height="${r}">${circles.join('')}</mask><rect width="${2 * r}" height="${r}" fill="${color}" mask="url(#m)"/></svg>`;
}

/** Style of the layer behind the post content. */
export function backgroundLayerStyle(
  background: IPostDecoration['background'],
  imageSrc?: string,
): CSSProperties | null {
  const opacity = Math.min(100, Math.max(0, background.opacity)) / 100;
  switch (background.type) {
    case 'color':
      return { backgroundColor: background.color, opacity };
    case 'pattern':
      return {
        ...patternStyle(background.pattern, background.patternColor),
        ...(background.patternBackdrop
          ? { backgroundColor: background.color }
          : {}),
        opacity,
      };
    case 'image': {
      const src =
        imageSrc ?? (background.image ? postImageSrc(background.image) : '');
      if (!src) return null;
      return {
        backgroundImage: `url("${src.replace(/"/g, '%22')}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        opacity,
      };
    }
    default:
      return null;
  }
}

/**
 * Style of the frame around the post.
 * A gradient border is a padded wrapper with a gradient background.
 */
export function borderFrameStyle(
  border: IPostDecoration['border'],
): CSSProperties | null {
  switch (border.style) {
    case 'solid':
    case 'dashed':
    case 'dotted':
      return { border: `2px ${border.style} ${border.color1}` };
    case 'double':
      return { border: `4px double ${border.color1}` };
    case 'gradient':
      return {
        padding: '2px',
        backgroundImage: `linear-gradient(135deg, ${border.color1}, ${border.color2})`,
      };
    case 'glow':
      return {
        border: `1px solid ${border.color1}`,
        boxShadow: `0 0 12px ${border.color1}99, 0 0 2px ${border.color1}`,
      };
    default:
      return null;
  }
}

/** Where the background image comes from. */
export type BackgroundImageChoice =
  | { kind: 'none' }
  | { kind: 'current'; image: NonNullable<IPostDecoration['background']['image']> }
  | { kind: 'link'; url: string }
  | { kind: 'file'; file: File; previewUrl: string };

export function backgroundChoicePreview(choice: BackgroundImageChoice): string {
  switch (choice.kind) {
    case 'current':
      return postImageSrc(choice.image);
    case 'link':
      return externalPostImageSrc(choice.url);
    case 'file':
      return choice.previewUrl;
    default:
      return '';
  }
}
