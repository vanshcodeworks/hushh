/**
 * Config-plugin test: `withHushhNative` must declare the permissions and
 * foreground services the Kotlin module needs, and must be idempotent.
 * Runs without Expo prebuild.
 */
import { describe, expect, it } from 'vitest';
import plugin from '../../apps/mobile/plugins/withHushhNative.js';

function applyPlugin(manifest: Record<string, unknown>): Record<string, unknown> {
  return plugin.mutateManifest(manifest);
}

function seedManifest() {
  return {
    'uses-permission': [{ $: { 'android:name': 'android.permission.INTERNET' } }],
    application: [
      {
        service: [{ $: { 'android:name': 'io.hushh.native.RecordingService' } }],
      },
    ],
  };
}

function names(items, key = 'android:name') {
  return (items ?? []).map((item) => item?.$?.[key] ?? '');
}

describe('withHushhNative config plugin', () => {
  it('declares microphone and audio-routing permissions', () => {
    const manifest = applyPlugin(seedManifest());
    expect(names(manifest['uses-permission'])).toContain('android.permission.RECORD_AUDIO');
    expect(names(manifest['uses-permission'])).toContain('android.permission.MODIFY_AUDIO_SETTINGS');
  });

  it('declares the recording and playback foreground services', () => {
    const manifest = applyPlugin(seedManifest());
    const services = names(manifest.application[0].service);
    expect(services.some((s) => s.includes('RecordingService'))).toBe(true);
    expect(services.some((s) => s.includes('PlaybackService'))).toBe(true);
  });

  it('sets the microphone and mediaPlayback foreground service types', () => {
    const manifest = applyPlugin({ application: [{}] });
    const entries = (manifest.application[0].service ?? []) as Array<{ $: Record<string, string> }>;
    const recording = entries.find((s) => String(s.$['android:name']).includes('RecordingService'));
    const playback = entries.find((s) => String(s.$['android:name']).includes('PlaybackService'));
    expect(recording?.$['android:foregroundServiceType']).toBe('microphone');
    expect(playback?.$['android:foregroundServiceType']).toBe('mediaPlayback');
  });

  it('is idempotent: a second application adds nothing', () => {
    const first = applyPlugin(seedManifest());
    const second = applyPlugin(first);
    expect(names(second['uses-permission'])).toEqual(names(first['uses-permission']));
    expect(names(second.application[0].service)).toEqual(names(first.application[0].service));
  });

  it('tolerates a manifest without existing permissions or services', () => {
    const manifest = applyPlugin({ application: [{}] });
    expect(names(manifest['uses-permission'])).toContain('android.permission.RECORD_AUDIO');
    expect(manifest.application[0].service.length).toBeGreaterThan(0);
  });
});