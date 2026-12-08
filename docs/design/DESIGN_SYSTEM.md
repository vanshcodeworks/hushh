# HUSSH Mobile Component System — "Tactile Bento"

Implementation notes for `apps/mobile/src/components/**`. Source of truth:
`docs/design/stitch/hushh_design_system.md` (+ the Stitch `code.html` screens).
Theme API + tokens: `apps/mobile/src/theme/tokens.ts`.

## Principles

- **Light-first.** `background` (#F6F3EC) grounds screens; `surface` (#FFFFFF) cards sit on it. Dark is a full companion, never an inversion.
- **Hairline, not shadow.** Every card/module carries a **1px `outlineVariant`** border. There are **no drop shadows** — depth comes from the hairline + surface/background contrast.
- **Generous shapes.** `radius.xl` (24) for bento cards, `radius['2xl']` (28) for dialogs/sheet tops, `radius.full` (9999) for every pill and circular control.
- **Tactile press.** Every pressable scales to `tapScale` (0.95) and back over `motion.tapFeedback` (100ms, `cubic-bezier(0.2, 0, 0, 1)`), driven on the Reanimated UI thread.

## Hard rules

- **No hardcoded color/size/duration.** Use theme tokens only.
- **Motion budget:** nothing faster than **100ms**; nothing between 100–260ms except presses/state/sheet; **`callPulse` (1400ms)** is the only sanctioned long loop (live waveform, rec-dot pulse, ring). Curves come straight from `theme.motion`.
- **Typography:** wordmarks/section titles → `headline-md`; pills/labels → `label-sm` / `label-lg`; durations, countdowns, trust codes, playback position → `mono-md` / `mono-sm` (always `fontVariant: ['tabular-nums']`).
- **Accessibility kept:** `accessibilityRole`/`accessibilityLabel`, **≥44px** targets (`theme.touch.minTarget`), `allowFontScaling` on all `Text`.

## Color mapping for legacy names

| Legacy | Now |
| --- | --- |
| `accent` | `primary` (idle/active) · `secondary` (accent-alt) |
| `textPrimary` | `onSurface` / `onBackground` |
| `textSecondary` | `onSurfaceVariant` |
| `border` | `outlineVariant` (hairline) |
| `elevated` | `surfaceElevated` |
| `recording` | `error` (red) |
| `danger` | `error` |
| `waveformProgress` | `primary` · `waveformTrack` → `outline` |

## Shared press affordance (internal)

`./press.tsx` exports `AnimatedPressable`, `usePressScale()` (→ `{ animatedStyle, onPressIn, onPressOut }`) and `useEasings()`. Not re-exported from the barrel. Every pressable routes through `usePressScale`.

## Preserved exports (unchanged names/props)

`HushButton`, `VoiceButton`, `Waveform`, `VoiceMessageCard`, `ContactAvatar`, `CallActionButton`, `PlaybackControls` (+ `PLAYBACK_RATES`), `EncryptedBadge`, `RecordingIndicator`, `DurationLabel` (+ `formatDuration`), `EmptyState`, `ErrorState`, `LoadingSkeleton` (+ `MessageSkeleton`), `PermissionScreen`, `PrivacyIndicator`, `WidgetPreview`, `BottomSheet`, `ConfirmationDialog`.

Additive (optional) props added, none removed: `HushButton.icon`; `ContactAvatar.ring`; `CallActionButton.caption`; `DurationLabel.color`/`size`; `DurationChip`/`TrustCode`/etc. are new. Existing screen calls keep compiling.

## New exports for the Stitch screens

- **`BentoCard`** — hairline bento module. Props: `children`, `accent?: 'primary'|'secondary'|'success'|'none'` (adds an accent hairline + 5% tint layer), `onPress?`, `padding?`, `accessibilityLabel?/Hint?`, `style`, `testID`. Radius `xl`.
- **`StatusPill`** — "Listening" / "Encrypted · Trust Checked". Props: `label`, `tone?: 'success'|'error'|'primary'|'secondary'|'neutral'`, `dot?: true`, `filled?: false` (solid "Protected"), `icon?: ReactNode`, `size?: 'sm'|'md'`. `label-sm`.
- **`SectionHeader`** — section title row. Props: `title`, `subtitle?` (mono-sm), `actionLabel?`, `onAction?`, `onSurface?`. Title is `headline-md`.
- **`IconGlyph`** — inline, View-drawn glyphs (**no icon font / no SVG**). `name: IconName`, `size?`, `color` (required), `accessibilityLabel?`, `style`, `testID`. `IconName = 'mic'|'play'|'pause'|'phone'|'phone-off'|'lock'|'check'|'plus'|'clock'|'waveform'|'send'|'reply'|'x'|'chevron'`.
- **`SegmentedFilter<T>`** — pill tablist. Props: `options: { value, label, count? }[]`, `value`, `onChange`, `accessibilityLabel?`. Active tab = `primary` fill + `onPrimary`; ≥44px targets.
- **`DurationChip`** — tabular mono duration pill. Props: `durationMs?`, `label?`, `tone?: 'neutral'|'primary'|'secondary'`, `size?: 'sm'|'md'`, `icon?`. Uses `formatDuration`.
- **`TrustCode`** — grouped mono trust code (e.g. `842 · 195`), optional lock glyph. Props: `code: string` (6 digits), `verified?`, `showLock?`. Also exports `groupTrustCode(code)`.
- **`WaveformScrubber`** — Drop-Playback bento: drag-to-seek waveform (`adjustable` role) with tabular `mono-md` elapsed/total and a `footer?` slot. Props: `values`, `progress`, `positionMs`, `durationMs`, `onSeek`, `height?`, `barWidth?`, `barGap?`, `accessibilityLabel?`, `footer?`.

Screens should import from `~/components` (barrel) as before — the new names are added there.

## Deviations / not pixel-exact

- **`IconGlyph`** glyphs are clean geometric interpretations of the Material Symbols the Stitch screens use, built from Views only. The **phone handset** (a rotated `radius.lg` blob) and **send** (a tilted triangle) are approximations; there is no filled handset/paper-plane outline cut from solid Views. `speaker`/`bluetooth`/`keypad` have no glyph in the set — `CallActionButton` falls back to a neutral dot for those kinds (`mute`→`mic`, `answer`→`phone`, `end`→`phone-off`, `reply`→`reply`).
- The Stitch "frosted" translucent bottom nav (`backdrop-filter`) has no direct RN equivalent here; nav lives in `app/**` (out of scope). `BottomSheet` matches with a solid `surface` sheet + the exact `sheetEnter` entrance instead of glass.
- `RecordingIndicator` renders as a hairline `surface` pill (matches the card aesthetic) rather than the bare mono "RECORDING · 00:14" line in the studio mock; content/duration are identical.