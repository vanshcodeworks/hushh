/**
 * Config plugin for the HUSHH native Android integration.
 *
 * Supplies the manifest entries the Kotlin module in
 * apps/mobile/modules/hushh-native needs:
 *   - foreground service declarations (microphone recording + media playback)
 *   - RECORD_AUDIO and MODIFY_AUDIO_SETTINGS permissions
 *
 * The manifest mutation is a pure function (`mutateManifest`) so it can be unit
 * tested without running Expo prebuild, and it is idempotent: entries that are
 * already present are never duplicated.
 *
 * Registered in apps/mobile/app.config.ts as:
 *   ['./plugins/withHushhNative.js', { enableKeystore: true, enableAudioBridge: true }]
 *
 * `enableKeystore` (default true)
 *   Verifies at prebuild time that the local Expo module `modules/hushh-native` exists
 *   and declares `io.hushh.native.HushhNativeModule`. Expo autolinking discovers local
 *   modules by scanning `<projectRoot>/modules`, so nothing is written into
 *   `settings.gradle`. Failing here surfaces a missing module before a build instead of
 *   at the moment onboarding tries to create a device identity.
 *
 * `enableAudioBridge` (default true)
 *   Declares the permissions the recording/playback foreground services need:
 *   WAKE_LOCK, MODIFY_AUDIO_SETTINGS, RECORD_AUDIO, plus the FOREGROUND_SERVICE*
 *   permissions that Android 14+ requires for `foregroundServiceType` to be granted.
 *
 * Deep links (`hushh://widget/record/:contactId`, `hushh://widget/play/:messageId`,
 * `hushh://call/:contactId`) come from the `android.intentFilters` entry already in
 * app.config.ts. This plugin does not touch them, so there is a single source of truth.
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
    name: 'io.hushh.native.RecordingService',
    'android:exported': 'false',
    'android:foregroundServiceType': 'microphone',
  },
  {
    name: 'io.hushh.native.PlaybackService',
    'android:exported': 'false',
    'android:foregroundServiceType': 'mediaPlayback',
  },
];

const MODULE_DIRECTORY = 'modules/hushh-native';
const MODULE_CONFIG_FILE = 'expo-module.config.json';
const MODULE_CLASS = 'io.hushh.native.HushhNativeModule';

function serviceName(entry) {
  return entry?.$?.['android:name'] ?? entry?.name ?? '';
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
    const exists = services.some((item) => serviceName(item) === service.name);
    if (!exists) services.push({ $: service });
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
    const manifest = cfg.modResults && cfg.modResults.manifest;
    if (!manifest) return cfg;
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