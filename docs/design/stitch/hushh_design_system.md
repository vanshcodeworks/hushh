---
name: "HUSHH Design System (Tactile Bento)"
description: "Light-first Tactile Bento design system for HUSHH—pairing Sandstone Cream, Cobalt Indigo, and Outfit + Plus Jakarta Sans typography across mobile and Android home-screen widgets."
---

## Overview

HUSHH ("voice, not noise.") is a Gen Z-inspired, privacy-first, voice-native communication network. Adopting the **Tactile Bento** direction, the interface feels like a crisp, Dieter Rams-inspired pocket audio instrument: warm **Sandstone Cream** (`#F6F3EC`) grounds, pure **Paper White** (`#FFFFFF`) modular bento cards with hairline borders (`#DDD7CA`), and high-energy **Cobalt Indigo** (`#2845D6`) reserved for primary voice actions, active playback, and live recording.

## Colors

Sandstone surfaces carry the quiet background so Cobalt (`#2845D6` light / `#C8F477` dark) immediately signals live voice, active recording, or primary CTAs.

```yaml
colors:
  success: "#147247"
  on-success: "#FFFFFF"
  error: "#B82534"
  on-error: "#FFFFFF"
  lime-pulse: "#C8F477"
  iris-glow: "#7769D8"
  light:
    background: "#F6F3EC"
    on-background: "#16181D"
    surface: "#FFFFFF"
    on-surface: "#16181D"
    surface-elevated: "#ECE7DC"
    on-surface-elevated: "#16181D"
    on-surface-variant: "#555B66"
    outline: "#727682"
    outline-variant: "#DDD7CA"
    primary: "#2845D6"
    on-primary: "#FFFFFF"
    secondary: "#5B4AE0"
    on-secondary: "#FFFFFF"
  dark:
    background: "#0E1015"
    on-background: "#F5F5F0"
    surface: "#171A21"
    on-surface: "#F5F5F0"
    surface-elevated: "#20242D"
    on-surface-elevated: "#F5F5F0"
    on-surface-variant: "#9A9EAA"
    outline: "#696E7A"
    outline-variant: "#2A2F3A"
    primary: "#C8F477"
    on-primary: "#131F00"
    secondary: "#A99BFF"
    on-secondary: "#13102E"
```

## Typography

HUSHH pairs **Outfit** (geometric, confident display headings) with **Plus Jakarta Sans** (clean body and UI controls) and **IBM Plex Mono** (tabular durations, countdowns, and Trust Check security codes).

```yaml
typography:
  display-lg:
    fontFamily: "Outfit"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Outfit"
    fontSize: 30px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Outfit"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Outfit"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.2px
  title-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "IBM Plex Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0.3px
  mono-sm:
    fontFamily: "IBM Plex Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.3px
```

## Layout & Spacing

Mobile screens use an edge-to-edge **4-column fluid grid** (`390px` reference width) with `20px` horizontal page margins and `12px` bento gutters.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  3xl: 32px
  section: 28px
  page-margin: 20px
```

## Elevation & Depth

Tactile Bento uses crisp `1px` `outline-variant` hairline borders on `surface` (`#FFFFFF` light / `#171A21` dark) over `background` (`#F6F3EC` light / `#0E1015` dark), avoiding heavy drop shadows.

## Shapes

Generous `24px` (`rounded-xl` / `rounded-3xl`) bento card corners paired with `rounded-full` pills for play, record, and navigation controls.

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 16px
  lg: 20px
  xl: 24px
  2xl: 28px
  full: 9999px
```

## Motion & Micro-interaction

Micro-interactions resolve in `100ms–180ms` with tactile scale feedback (`active:scale-95`).

```yaml
motion:
  tap-feedback:
    duration: 100ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  state-transition:
    duration: 180ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  sheet-enter:
    duration: 260ms
    delay: 0ms
    timingFunction: cubic-bezier(0.16, 1, 0.3, 1)
  call-pulse:
    duration: 1400ms
    delay: 0ms
    timingFunction: ease-in-out
```

## Voice & Content Strategy

- **Terminology:** Drops (voice messages), Pings (2–10s instant audio), Capsules (scheduled voice), Wave (voice statuses), Circle (favourites), Walkie (push-to-talk), Rooms (private spaces), Trust Check (verification).
- **Tone:** Calm, direct, human-friendly privacy copy.

## Components

- [button.html](components/button.html)
- [card.html](components/card.html)
- [avatar.html](components/avatar.html)
- [badge.html](components/badge.html)
- [input-field.html](components/input-field.html)
