import {
  DEFAULT_FLAGS,
  type FeatureFlag,
  type FeatureFlags,
  type RolloutState,
} from '@hushh/contracts';

/**
 * Local-first flags: the app works fully offline with these defaults.
 * A remote response may only demote a flag, never promote a disabled one.
 */
let overrides: Partial<FeatureFlags> = {};

export function getFlags(): FeatureFlags {
  return { ...DEFAULT_FLAGS, ...overrides };
}

export function isEnabled(flag: FeatureFlag): boolean {
  const state = getFlags()[flag];
  return state === 'available' || state === 'beta' || state === 'experimental';
}

export function stateOf(flag: FeatureFlag): RolloutState {
  return getFlags()[flag] ?? 'disabled';
}

export function setLocalFlags(next: Partial<FeatureFlags>): void {
  overrides = { ...overrides, ...next };
}

export function applyRemoteFlags(remote: Partial<FeatureFlags>): void {
  const rank: Record<RolloutState, number> = { disabled: 0, experimental: 1, beta: 2, available: 3 };
  const merged: Partial<FeatureFlags> = {};
  for (const [key, value] of Object.entries(remote) as [FeatureFlag, RolloutState][]) {
    if (value === undefined) continue;
    const current = getFlags()[key];
    if (current === undefined) {
      merged[key] = value;
      continue;
    }
    merged[key] = rank[value] < rank[current] ? value : current;
  }
  overrides = { ...overrides, ...merged };
}
