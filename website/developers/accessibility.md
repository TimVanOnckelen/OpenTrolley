# Accessibility and localization

Target: WCAG 2.2 AA for the PWA, the admin UI and the mobile app (SPEC 6.4). Automated checks catch
regressions; the manual checklist below is run before each release.

## Automated checks

| What                                                                                                                                  | Where                                                                                                                            | Run                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| axe (WCAG 2.0 to 2.2 A/AA rules) on every web and admin route, light and dark                                                         | `e2e/tests/a11y.spec.ts`                                                                                                         | `npm run e2e -w @opentrolley/e2e`                           |
| Reflow at 320 CSS px (equivalent to 200% zoom of 640 px): no horizontal scroll                                                        | `e2e/tests/a11y.spec.ts`                                                                                                         | same                                                        |
| Quick-add "Add" button stays inside the viewport at 320 px (EN and the longer NL)                                                     | `e2e/tests/a11y.spec.ts`                                                                                                         | same                                                        |
| Reduced motion: no transitions or animations remain                                                                                   | `e2e/tests/a11y.spec.ts`                                                                                                         | same                                                        |
| Keyboard-only core flow (create list, quick add, check, shopping mode), focus ring                                                    | `e2e/tests/a11y.spec.ts`                                                                                                         | same                                                        |
| Mobile: role/label/state on every `Pressable`, labelled inputs, no fixed text heights, capped font scaling, virtualized shopping mode | `mobile/src/a11y.audit.test.ts`                                                                                                  | `npm test -w @opentrolley/mobile` (part of `npm run check`) |
| EN/NL key, placeholder and plural parity (web, admin, mobile), no hardcoded JSX text                                                  | `web/src/i18n/*.test.ts`, `backend/admin/src/i18n.test.ts`, `backend/admin/src/literals.test.ts`, `mobile/src/core/i18n.test.ts` | `npm test`                                                  |

The e2e run needs a fresh database each time (the first test uses the first-run setup page):
`E2E_DATABASE_URL=postgresql://user:pass@localhost:5432/ot_a11y npm run e2e -w @opentrolley/e2e`.

## Mobile text scaling strategy

Text follows the operating system font size up to `MAX_FONT_SCALE` (2x, `mobile/src/theme/fontScale.ts`),
which meets the 200% resize requirement. Every `Text`, `TextInput` and `Button` label passes
`maxFontSizeMultiplier={MAX_FONT_SCALE}` so fixed-size chrome (tab bar, icon buttons) cannot be pushed
out of the screen. Containers use `minHeight`, `flexShrink` and wrapping, never fixed heights; the
quick-add input has `minWidth: 0` so the Add button is never clipped at narrow widths or large type.

## Manual checklist (every release)

Record results in the release notes; no release-blocking issue may remain open.

- VoiceOver (iOS) and TalkBack (Android): sign in, open a list, quick add with a suggestion, check and
  uncheck, enter shopping mode, open an item editor, switch server. Every control is announced with a role,
  a label and its state (checked, selected, disabled, busy); lists announce their headings.
- Largest system font size on a small phone: no clipped or overlapping text, Add button visible.
- Keyboard (web, desktop and Android with a keyboard): Tab order follows the visual order, focus is always
  visible, dialogs trap and restore focus, Escape closes overlays.
- Bold text, increased contrast, reduce motion and dark mode on both platforms.
- Touch targets are at least 44 px (`--ot-touch-target`, `theme.touchTarget`).
- Status is never colour-only (sync state, errors and warnings carry text or an icon).

## Localization rules

- Every UI string is in `en` and `nl`; user-generated item names are never translated.
- Plurals use ICU-style `{count, plural, one {...} other {...}}` on web/admin and `pluralKey` on mobile,
  numbers and dates use `Intl` with the active locale (`1,5 l` in Dutch, `1.5 l` in English).
- Server-provided restore warnings are English sentences; the web client maps the known ones to
  localized messages (`restoreWarning` in `web/src/auth-pages.tsx`) and shows unknown text as received.
