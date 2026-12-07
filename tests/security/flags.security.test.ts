import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FLAGS,
  FEATURE_FLAGS,
  FeatureFlagsSchema,
  RolloutStateSchema,
} from '../../packages/contracts/src/flags.js';

describe('feature flag defaults', () => {
  it('defines every flag exactly once', () => {
    expect(FEATURE_FLAGS).toHaveLength(14);
    expect(new Set(FEATURE_FLAGS).size).toBe(FEATURE_FLAGS.length);
    expect(Object.keys(DEFAULT_FLAGS).sort()).toEqual([...FEATURE_FLAGS].sort());
  });

  it('keeps group calls disabled and unreviewed features non-available', () => {
    expect(DEFAULT_FLAGS.FEATURE_GROUP_CALLS).toBe('disabled');
    expect(DEFAULT_FLAGS.FEATURE_CALLS).toBe('beta');
    expect(DEFAULT_FLAGS.FEATURE_TRANSCRIPTION).toBe('experimental');
    expect(DEFAULT_FLAGS.FEATURE_VOICE_SEARCH).toBe('experimental');
    expect(RolloutStateSchema.safeParse(DEFAULT_FLAGS.FEATURE_GROUP_CALLS).success).toBe(true);
  });

  it('rejects unknown flags and invalid rollout states', () => {
    expect(FeatureFlagsSchema.safeParse({ FEATURE_GROUPCALLS: 'available' }).success).toBe(false);
    expect(FeatureFlagsSchema.safeParse({ FEATURE_GROUP_CALLS: 'enabled' }).success).toBe(false);
    expect(FeatureFlagsSchema.safeParse(DEFAULT_FLAGS).success).toBe(true);
  });

  // Schema validation alone permits a remote response to promote a flag: the
  // "demote, never silently promote" rule in flags.ts is a policy requirement.
  it.todo('assert the flag resolver cannot silently promote security-sensitive flags');
});
