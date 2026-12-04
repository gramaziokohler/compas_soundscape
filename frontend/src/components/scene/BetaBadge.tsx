'use client';

/** Small "beta" tag on the bottom-bar wordmark with a hover note about unannounced reloads. */

import { BETA_BADGE } from '@/utils/constants';

/**
 * Small "beta" superscript on the bottom-bar wordmark. Hover or keyboard focus
 * opens a small note above it saying the app may reload without warning
 * (deploys land often). CSS-only popover (`:hover` / `:focus-within`), so no
 * pointer or timing logic differs between Windows and macOS.
 *
 * Usage:
 * ```tsx
 * <span className="scene-bottom-bar__brand">Sound is blue</span>
 * <BetaBadge />
 * ```
 */
export function BetaBadge() {
  return (
    <span className="bar-beta">
      <span className="bar-beta__tag" tabIndex={0} aria-describedby="bar-beta-note">
        {BETA_BADGE.LABEL}
      </span>
      <span id="bar-beta-note" role="tooltip" className="bar-beta__note">
        <span className="shortcut-tooltip__label">{BETA_BADGE.TITLE}</span>
        <span className="shortcut-tooltip__hint">{BETA_BADGE.MESSAGE}</span>
      </span>
    </span>
  );
}
