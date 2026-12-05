# OpenTrolley visual style guide

Short reference for anyone building OpenTrolley UI (web, admin, mobile). The tokens are the source of truth; this guide explains how to use them.

## Where things live

| Concern                           | Location                                                                                            |
| --------------------------------- | --------------------------------------------------------------------------------------------------- |
| Tokens (single source)            | `packages/design-tokens/src/tokens.ts`                                                              |
| CSS custom properties (generated) | `packages/design-tokens/css/tokens.css` (`npm run generate`; CI runs `generate:check`)              |
| React Native object               | `@opentrolley/design-tokens/native` (`nativeThemes.light` / `.dark`: plain numbers and hex strings) |
| Web primitives and app shell      | `packages/ui` (`@opentrolley/ui`, styles in `@opentrolley/ui/styles.css`)                           |
| Contrast tests                    | `packages/design-tokens/src/index.test.ts`                                                          |

Never hard-code a color, spacing or duration in a component. Use `var(--ot-...)` on the web and the native theme object in Expo.

## Brand and artwork

- OpenTrolley is a calm, friendly, practical tool: fresh green primary (`primary`), a warm orange accent, generous rounded shapes, plain language.
- All logos, icons, item illustrations and copy are **original work for OpenTrolley** and released under the project license.
- **Do not** copy, trace, recolor or take inspiration at the level of detail from Bring! (logo, icons, illustrations, screenshots, catalog images/data, exact layout or brand presentation). Do not paste screenshots of other apps into the repository. If in doubt, draw it from scratch and record that in the pull request.
- Icons use one shared treatment: 24x24 grid, 2px round-cap/round-join stroke, `currentColor`, no fills except small dots. The current set lives in `packages/ui/src/icons.tsx`. Item artwork (catalog) follows the same geometric, rounded language with flat color fills drawn from the token palette.

## Color

- Two complete palettes (light and dark) with identical token names. Components only use semantic tokens (`bg`, `surface`, `text`, `primary`, `danger`, ...), never raw hex.
- Theme is **System by default**, with explicit Light and Dark. The preference is persisted (`opentrolley.theme`); the `ThemeProvider` sets `data-theme` on `<html>`. Before JavaScript runs, `prefers-color-scheme` applies.
- Status is never communicated by color alone: pair it with an icon, text, weight or shape (for example field errors have a warning glyph and message; the current navigation item has an underline/bar and `aria-current`).

## Typography, spacing, shape, motion

- System font stack (no web fonts, no external requests). Sizes `xs`-`3xl` (12-36px), line height 1.5 for body and 1.2 for headings. Respect user font scaling: sizes are `rem`.
- 4px spacing scale (`space.1` = 4px ... `space.16` = 64px). Radii `sm` 6, `md` 10, `lg` 16, `xl` 24, `full`.
- Shadows `sm`/`md`/`lg`; on native use the numeric `elevation` map.
- Motion durations `fast` 100ms, `normal` 200ms, `slow` 350ms. Motion is decorative only.

## Responsive layout

- Below 768px: single column, **bottom navigation** (thumb reach, one-handed use), safe-area insets respected.
- 768px and up: **side navigation** rail and a wider content area, optimized for keyboard and mouse.
- The shell has one `<nav>` landmark (CSS repositions it), a skip link, and a focusable `<main>`.
- Every list/content screen needs designed **loading** (Spinner with label + Skeleton), **empty** (EmptyState with a primary action) and **error** (ErrorState with retry) states.

## Accessibility requirements (WCAG 2.2 AA)

These are requirements for every new component and screen:

1. **Semantics first.** Use native elements (`button`, `a`, `input`, `label`, `nav`, `main`, `ul`). Add ARIA only to fill gaps; icon-only controls need an accessible name (`IconButton` requires `label`).
2. **Keyboard.** Everything operable by keyboard in a logical order. Dialogs/sheets trap focus, close on Escape and return focus to the opener.
3. **Visible focus.** All interactive elements show the shared 3px `focusRing` outline with 2px offset; never remove outlines without an equal replacement.
4. **Contrast.** Text tokens meet 4.5:1 and non-text UI boundaries/focus rings meet 3:1 in both themes. Adding or changing a token pair requires adding it to `textContrastPairs` / `nonTextContrastPairs`; the unit test fails if it does not pass.
5. **Target size.** Interactive targets are at least 44x44px (`--ot-touch-target`), above the WCAG 2.2 minimum of 24px.
6. **Reduced motion.** `prefers-reduced-motion: reduce` (mirrored by `data-reduced-motion="true"`) zeroes durations and disables animations, including the spinner rotation; meaning must not depend on animation.
7. **Forms.** Visible labels, hints and errors linked with `aria-describedby`, `aria-invalid` on invalid fields, required indicators in text.
8. **Announcements.** Toasts use `role="status"` (or `role="alert"` for errors), loading uses a labelled status, error panels use `role="alert"`.
9. **Language.** `<html lang>` follows the chosen locale (English and Dutch); all strings go through the i18n dictionaries.
10. **Testing.** Primitives have `axe-core` checks in jsdom (contrast is covered by token tests because jsdom has no layout). Critical flows still need manual keyboard, VoiceOver and TalkBack passes before release.
