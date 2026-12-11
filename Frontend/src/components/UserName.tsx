import { useUserCosmetics } from '../hooks/useUserCosmetics';
import { getNameEffectRender } from '../utils/customization';
import { displayNameOf } from '../utils/displayName';
import type { IUserCustomization } from '../types';

interface UserNameProps {
  user:
    | { username?: string | null; displayName?: string | null }
    | null
    | undefined;
  /** Name effect settings when the response already has them. */
  customization?: IUserCustomization | null;
  /**
   * Load the name effect by username when `customization` is not set.
   * Set it to false for names that must not show an effect.
   */
  cosmetics?: boolean;
  className?: string;
}

/**
 * Display name with the equipped name effect.
 * The effect sits on its own span, so it overrides the color of a parent link.
 */
export default function UserName({
  user,
  customization,
  cosmetics = true,
  className = '',
}: UserNameProps) {
  const loaded = useUserCosmetics(
    user?.username,
    cosmetics && customization === undefined
  );
  const effect = getNameEffectRender(customization ?? loaded?.customization);

  return (
    <span className={`${effect.className} ${className}`} style={effect.style}>
      {displayNameOf(user)}
    </span>
  );
}
