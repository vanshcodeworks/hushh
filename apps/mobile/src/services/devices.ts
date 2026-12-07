import { z } from 'zod';
import {
  DeviceRegistrationSchema,
  DeviceSchema,
  PreKeyBundleResponseSchema,
  RevokeDeviceRequestSchema,
  type Device,
  type DeviceBundle,
  type DeviceRegistration,
  type PreKeyBundleResponse,
} from '@hushh/contracts';
import { apiRequest } from './api-client';
import { getCryptoAdapter } from './crypto-adapter';
import { getDeviceId } from './token-store';

export async function listDevices(): Promise<Device[]> {
  return apiRequest({ method: 'GET', path: '/devices', schema: z.array(DeviceSchema) });
}

export async function registerDevice(registration: DeviceRegistration): Promise<Device> {
  const body = DeviceRegistrationSchema.parse(registration);
  return apiRequest({ method: 'POST', path: '/devices/register', body, schema: DeviceSchema });
}

export async function getPreKeyBundle(userId: string): Promise<PreKeyBundleResponse> {
  return apiRequest({ method: 'GET', path: `/devices/prekeys/${userId}`, schema: PreKeyBundleResponseSchema });
}

export async function revokeDevice(id: string): Promise<void> {
  await apiRequest({ method: 'POST', path: `/devices/${id}/revoke`, body: RevokeDeviceRequestSchema.parse({ confirmation: 'REVOKE' }) });
}

/** Real device identity creation via @hushh/crypto. Private keys never leave the keystore. */
export async function createLocalDeviceRegistration(deviceName: string): Promise<{ registration: DeviceRegistration; bundle: DeviceBundle }> {
  const adapter = getCryptoAdapter();
  const deviceId = await getDeviceId();
  const bundle = await adapter.createDeviceIdentity(deviceId, deviceName);
  const registration = DeviceRegistrationSchema.parse({
    id: deviceId,
    name: deviceName,
    platform: 'android',
    identityPublicKey: bundle.identityPublicKey,
    signingPublicKey: bundle.signingPublicKey,
    signedPreKeyPublic: bundle.signedPreKeyPublic,
    signedPreKeySignature: bundle.signedPreKeySignature,
    oneTimePreKeys: bundle.oneTimePreKeys,
    registrationId: bundle.registrationId,
  });
  return { registration, bundle };
}

export async function safetyNumber(local: string, remote: string): Promise<string> {
  return getCryptoAdapter().safetyNumber(local, remote);
}
