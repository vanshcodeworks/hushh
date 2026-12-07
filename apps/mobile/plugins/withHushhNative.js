/**
 * Config plugin for the HUSHH native Android integration.
 *
 * Registered in apps/mobile/app.config.ts as:
 *   ['./plugins/withHushhNative.js', { enableKeystore: true, enableAudioBridge: true }]
 *
 * What it contributes to `AndroidManifest.xml`, all idempotently:
 *
 *   - `io.hushh.native.RecordingService`  with `foregroundServiceType="microphone"`
 *   - `io.hushh.native.PlaybackService`   with `foregroundServiceType="mediaPlayback"`
 *   - `android.permission.RECORD_AUDIO`
 *   - `android.permission.MODIFY_AUDIO_SETTINGS`
 *
 * Props:
 *
 *   enableKeystore (default true)
 *     At prebuild, verify that the local Expo module `modules/hushh-native` exists and
 *     declares `io.hushh.native.HushhNativeModule`. Expo autolinking finds local modules
 *     by scanning `<projectRoot>/modules`, so nothing is written into `settings.gradle`.
 *     Failing here surfaces a missing module before a build, instead of at the moment
 *     onboarding tries to create a device identity. A missing module is a hard error:
 *     an app without it cannot wrap a seed, so device identity creation would throw.
 *
 *   enableAudioBridge (default true)
 *     Add `WAKE_LOCK` and the `FOREGROUND_SERVICE*` permissions. Android 14+ refuses to
 *     grant a `foregroundServiceType` when the matching permission is absent, so these
 *     are required for the services above to start.
 *
 * The manifest mutation is a pure function (`mutateManifest`), so it can be unit tested
 * without running `expo prebuild`.
 *
 * Deep links (`hushh://widget/record/:contactId`, `hushh://widget/play/:messageId`,
 * `hushh://call/:contactId`) come from the `android.intentFilters` entry already in
 * app.config.ts. This plugin does not touch them, so there is a single source of truth.
 *
 * The Kotlin classes referenced by the `<service>` entries do not exist yet; see
 * `docs/architecture/ANDROID_NATIVE_ARCHITECTURE.md` > "Recording and playback
 * foreground-service plan". A manifest entry for a missing class does not block
 * installation, so this is safe to declare ahead of the classes landing.
 */

const fs = require('fs');
const path = require('path');

const PERMISSIONS = [
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
];

/** Permissions added on top of PERMISSIONS when the audio bridge is enabled. */
const AUDIO_BRIDGE_PERMISSIONS = [
  'android.permission.WAKE_LOCK',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
];

const SERVICES = [
  {
    'android:name': 'io.hushh.native.RecordingService',
    'android:exported': 'false',
    'android:foregroundServiceType': 'microphone',
  },
  {
    'android:name': 'io.hushh.native.PlaybackService',
    'android:exported': 'false',
    'android:foregroundServiceType': 'mediaPlayback',
  },
];

const MODULE_DIRECTORY = 'modules/hushh-native';
const MODULE_CONFIG_FILE = 'expo-module.config.json';
const MODULE_CLASS = 'io.hushh.native.HushhNativeModule';

/**
 * Reads a manifest entry's class name.
 *
 * Accepts two shapes so a partially-written entry is merged instead of duplicated:
 * the canonical `$['android:name']` and a stray literal that still carries the
 * `android:name="…"` quoting.
 * @param {Record<string, any> | undefined} entry
 * @returns {string}
 */
function serviceName(entry) {
  const raw = (entry && entry.$ && entry.$['android:name']) || '';
  const quoted = /^android:name=["']?([^"']*)["']?$/.exec(raw.trim());
  return quoted ? quoted[1].trim() : raw.trim();
}

/**
 * Merges missing attributes into an existing entry and returns it, or pushes a new one.
 * Idempotent and self-healing: an entry that is present but missing
 * `android:foregroundServiceType` is upgraded in place rather than duplicated.
 * @param {Array<Record<string, any>>} services
 * @param {Record<string, any>} service
 */
function upsertService(services, service) {
  const name = service['android:name'];
  const existing = services.find((item) => serviceName(item) === name);
  if (existing) {
    existing.$ = { ...(existing.$ || {}), ...service };
    return;
  }
  services.push({ $: { ...service } });
}

/**
 * Mutates an AndroidManifest JS object in place. Pure: same input shape -> same
 * output shape, no I/O.
 * @param {Record<string, any>} manifest
 * @returns {Record<string, any>} the same manifest, mutated
 */
function mutateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') return manifest;

  const existingPermissions = Array.isArray(manifest['uses-permission'])
    ? manifest['uses-permission']
    : [];
  for (const permission of PERMISSIONS) {
    const already = existingPermissions.some((attr) => attr?.$?.['android:name'] === permission);
    if (!already) existingPermissions.push({ $: { 'android:name': permission } });
  }
  manifest['uses-permission'] = existingPermissions;

  const application = Array.isArray(manifest.application) ? manifest.application[0] : {};
  const services = Array.isArray(application.service) ? application.service : [];
  for (const service of SERVICES) {
    upsertService(services, service);
  }
  application.service = services;
  manifest.application = [application];

  return manifest;
}

/**
 * Adds only the audio-bridge permissions: WAKE_LOCK and the FOREGROUND_SERVICE family
 * that Android 14+ requires for a `foregroundServiceType` to actually be granted.
 * @param {Record<string, any>} manifest
 */
function mutateAudioBridgePermissions(manifest) {
  if (!manifest || typeof manifest !== 'object') return manifest;
  const existing = Array.isArray(manifest['uses-permission']) ? manifest['uses-permission'] : [];
  for (const permission of AUDIO_BRIDGE_PERMISSIONS) {
    const already = existing.some((attr) => attr?.$?.['android:name'] === permission);
    if (!already) existing.push({ $: { 'android:name': permission } });
  }
  manifest['uses-permission'] = existing;
  return manifest;
}

function isDirectory(candidate) {
  try {
    return fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

/** Fail early: an app without this module cannot create a device identity. */
function assertKeystoreModule(projectRoot) {
  if (!projectRoot || !isDirectory(path.join(projectRoot, MODULE_DIRECTORY))) {
    throw new Error(
      `[hushh] enableKeystore is on but ${MODULE_DIRECTORY} is missing. Android Keystore seed ` +
        'wrapping (HushhNativeModule) is required to build a usable app.',
    );
  }
  const configPath = path.join(projectRoot, MODULE_DIRECTORY, MODULE_CONFIG_FILE);
  let declared = false;
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const modules = parsed && parsed.android && parsed.android.modules;
    declared = Array.isArray(modules) && modules.includes(MODULE_CLASS);
  } catch {
    declared = false;
  }
  if (!declared) {
    throw new Error(
      `[hushh] ${MODULE_DIRECTORY}/${MODULE_CONFIG_FILE} does not declare ${MODULE_CLASS}. The ` +
        'module would not be autolinked and device identity creation would throw at runtime.',
    );
  }
}

module.exports = function withHushhNative(config, props = {}) {
  const enableKeystore = props.enableKeystore !== false;
  const enableAudioBridge = props.enableAudioBridge !== false;

  if (enableKeystore) {
    const projectRoot = config?.modRequest?.projectRoot ?? config?._internal?.projectRoot;
    if (projectRoot) assertKeystoreModule(projectRoot);
  }

  const { withAndroidManifest } = require('expo/config-plugins');
  return withAndroidManifest(config, (cfg) => {
    const modResults = cfg.modResults || (cfg.modResults = {});
    // Tolerate a caller that hands us a bare modResults (scripts, tests): the mutation
    // is pure, so it is safe to materialize an empty manifest and fill it in.
    const manifest = modResults.manifest || (modResults.manifest = {});
    mutateManifest(manifest);
    if (enableAudioBridge) mutateAudioBridgePermissions(manifest);
    return cfg;
  });
};

module.exports.__IS_HUSHH_CONFIG_PLUGIN__ = true;
// Exposed for unit tests: the pure manifest transform.
module.exports.mutateManifest = mutateManifest;
module.exports.mutateAudioBridgePermissions = mutateAudioBridgePermissions;
module.exports.PERMISSIONS = PERMISSIONS;
module.exports.AUDIO_BRIDGE_PERMISSIONS = AUDIO_BRIDGE_PERMISSIONS;
module.exports.SERVICES = SERVICES;