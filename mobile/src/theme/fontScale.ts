/**
 * Dynamic type strategy: text follows the OS font size up to 2x (the WCAG 1.4.4
 * "resize text to 200%" bar) and is capped there so fixed-height chrome (tab bar,
 * chips, icon buttons) never clips. Layout containers use minHeight/flexShrink and
 * never a fixed height, so content grows instead of overflowing.
 */
export const MAX_FONT_SCALE = 2;
