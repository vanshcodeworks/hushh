import { describe, expect, it } from 'vitest';
import {
  createCryptoAdapter,
  createEphemeralCryptoAdapter,
  InMemoryPeerRegistry,
  callHandshakePayload,
  fingerprintMatches,
} from './adapter.js';
import { MemoryKeyStore } from './keystore.js';
import { utf8 } from './base64.js';

/** The factory the mobile app calls must produce a working adapter. */
describe('createCryptoAdapter', () => {
  it('creates a device identity and roundtrips voice through the adapter', async () => {
    const adapter = createCryptoAdapter(new MemoryKeyStore());
    const bundle = await adapter.createDeviceIdentity('device-a', 'Pixel');
    expect(bundle.fingerprint).toMatch(/^[a-f0-9]{64}$/);

    const peer = createEphemeralCryptoAdapter();
    const peerBundle = await peer.createDeviceIdentity('device-b', 'Galaxy');
    await peer.trustPeer(bundle);

    const envelope = await adapter.encryptVoice(utf8('hello from the factory'), [peerBundle]);
    const decrypted = await peer.decryptVoice(envelope, bundle);
    expect(new TextDecoder().decode(decrypted)).toBe('hello from the factory');
  });

  it('signs and verifies call handshakes through the factory', async () => {
    const adapter = createEphemeralCryptoAdapter(new InMemoryPeerRegistry());
    const bundle = await adapter.createDeviceIdentity('device-a', 'Pixel');
    const payload = callHandshakePayload('call-1', bundle.deviceId, 'device-peer', 1);
    const signature = await adapter.signCallHandshake(bundle.deviceId, payload);
    await adapter.trustPeer(bundle);
    expect(await adapter.verifyCallHandshake(bundle.deviceId, payload, signature)).toBe(true);
  });

  it('localBundle is reachable before any message is created', async () => {
    const adapter = createEphemeralCryptoAdapter();
    await adapter.createDeviceIdentity('device-a', 'Pixel');
    const local = await adapter.localBundle();
    expect(fingerprintMatches(local, local.fingerprint)).toBe(true);
  });

  it('forgetPeer stops handshake verification for that device', async () => {
    const adapter = createEphemeralCryptoAdapter();
    const bundle = await adapter.createDeviceIdentity('device-a', 'Pixel');
    const payload = callHandshakePayload('call-1', bundle.deviceId, 'peer', 1);
    const signature = await adapter.signCallHandshake(bundle.deviceId, payload);
    await adapter.trustPeer(bundle);
    await adapter.forgetPeer(bundle.deviceId);
    expect(await adapter.verifyCallHandshake(bundle.deviceId, payload, signature)).toBe(false);
  });
});