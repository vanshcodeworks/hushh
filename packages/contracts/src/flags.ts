import { z } from 'zod';

export const FEATURE_FLAGS = [
  'FEATURE_CALLS',
  'FEATURE_VOICE_DROPS',
  'FEATURE_WIDGETS',
  'FEATURE_WALKIE',
  'FEATURE_PINGS',
  'FEATURE_CAPSULES',
  'FEATURE_WAVE',
  'FEATURE_VOICEMAIL',
  'FEATURE_PRIVATE_ROOMS',
  'FEATURE_GROUP_CALLS',
  'FEATURE_MULTIDEVICE',
  'FEATURE_TRANSCRIPTION',
  'FEATURE_VOICE_SEARCH',
  'FEATURE_EMERGENCY_PING',
] as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[number];

export const RolloutStateSchema = z.enum(['available', 'beta', 'experimental', 'disabled']);
export type RolloutState = z.infer<typeof RolloutStateSchema>;

export const DEFAULT_FLAGS: Record<FeatureFlag, RolloutState> = {
  FEATURE_CALLS: 'beta',
  FEATURE_VOICE_DROPS: 'available',
  FEATURE_WIDGETS: 'beta',
  FEATURE_WALKIE: 'beta',
  FEATURE_PINGS: 'available',
  FEATURE_CAPSULES: 'beta',
  FEATURE_WAVE: 'experimental',
  FEATURE_VOICEMAIL: 'beta',
  FEATURE_PRIVATE_ROOMS: 'experimental',
  FEATURE_GROUP_CALLS: 'disabled',
  FEATURE_MULTIDEVICE: 'experimental',
  FEATURE_TRANSCRIPTION: 'experimental',
  FEATURE_VOICE_SEARCH: 'experimental',
  FEATURE_EMERGENCY_PING: 'experimental',
};

/** Flags may be overridden locally; a remote response can demote, never silently promote security-sensitive flags. */
export const FeatureFlagsSchema = z.record(z.enum(FEATURE_FLAGS), RolloutStateSchema);
export type FeatureFlags = z.infer<typeof FeatureFlagsSchema>;
