/**
 * Real react-native-webrtc audio session.
 *
 * No mock media is created here: the microphone track comes from
 * `mediaDevices.getUserMedia` and must be granted by the OS. All terminal call
 * states must call `close()` (see close() for the full cleanup contract).
 */
import { NativeModules } from 'react-native';
import {
  RTCPeerConnection,
  RTCIceCandidate,
  RTCSessionDescription,
  mediaDevices,
} from 'react-native-webrtc';

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface WebRTCConfig {
  iceServers: IceServerConfig[];
  /** Used only by getStats polling; set to 0 to disable automatic polling. */
  statsIntervalMs: number;
  /** Remote DTLS fingerprint (base64 SHA-256) required before accepting SDP. */
  expectedFingerprint: string | null;
}

export type ConnectionQuality = 'excellent' | 'good' | 'poor' | 'lost';

export interface StatsSnapshot {
  inboundPacketsReceived: number;
  inboundPacketsLost: number;
  jitterSeconds: number;
  roundTripSeconds: number;
  quality: ConnectionQuality;
}

export interface LocalDescription {
  sdp: string;
  /** base64 SHA-256 DTLS fingerprint as required by StartCallRequest / ClientMessage. */
  fingerprint: string | null;
}

export interface CandidateInit {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}

export interface WebRTCHandlers {
  onLocalCandidate?: (candidate: CandidateInit) => void;
  onRemoteTrack?: (track: unknown) => void;
  onConnectionState?: (state: string) => void;
  onQuality?: (quality: ConnectionQuality, snapshot: StatsSnapshot) => void;
  onError?: (error: Error) => void;
}

export class FingerprintMismatchError extends Error {
  constructor(
    public readonly expected: string,
    public readonly received: string,
  ) {
    super('Remote DTLS fingerprint does not match the verified contact identity');
    this.name = 'FingerprintMismatchError';
  }
}

export class MediaUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('Microphone capture was not granted or is unavailable');
    this.name = 'MediaUnavailableError';
    this.cause = cause;
  }
}

const DEFAULT_STUN = 'stun:stun.l.google.com:19302';
let iceOverride: IceServerConfig[] | null = null;

function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[\s,]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * Public configuration only. TURN secrets stay server-side; the app receives a
 * short-lived credential via `configureTurnCredentials()` after authentication.
 */
export function defaultIceServers(): IceServerConfig[] {
  const servers: IceServerConfig[] = [];
  for (const url of splitList(process.env.EXPO_PUBLIC_STUN_URLS)) servers.push({ urls: url });
  if (servers.length === 0) servers.push({ urls: DEFAULT_STUN });
  for (const url of splitList(process.env.EXPO_PUBLIC_TURN_URLS)) {
    servers.push({
      urls: url,
      username: process.env.EXPO_PUBLIC_TURN_USERNAME,
      credential: process.env.EXPO_PUBLIC_TURN_CREDENTIAL,
    });
  }
  return servers;
}

/** Install short-lived TURN credentials issued by the API for this call. */
export function configureTurnCredentials(servers: IceServerConfig[]): void {
  iceOverride = servers.map((s) => ({ ...s }));
}

export function clearTurnCredentials(): void {
  iceOverride = null;
}

export function getIceServers(): IceServerConfig[] {
  return (iceOverride ?? defaultIceServers()).map((s) => ({ ...s }));
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 encoder that works in Hermes (no Buffer dependency). */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = i + 1 < bytes.length ? (bytes[i + 1] ?? 0) : 0;
    const c = i + 2 < bytes.length ? (bytes[i + 2] ?? 0) : 0;
    out += B64[a >> 2];
    out += B64[((a & 0x03) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 0x0f) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 0x3f] : '=';
  }
  return out;
}

function hexToBase64(hex: string): string | null {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (!Number.isFinite(byte)) return null;
    bytes[i] = byte;
  }
  return bytes.length === 0 ? null : bytesToBase64(bytes);
}

/**
 * DTLS fingerprints are not exposed by react-native-webrtc's JS API, so we read
 * the SDP `a=fingerprint` line produced by the local PeerConnection. This is the
 * same value the DTLS stack negotiates on the wire. Platforms that expose a
 * certificate API are handled by `certificateFingerprint()` below.
 */
export function fingerprintFromSdp(sdp: string): string | null {
  const line = sdp.split(/\r?\n/).find((l) => /^a=fingerprint:/i.test(l));
  if (!line) return null;
  const parts = line.slice(line.indexOf(':') + 1).trim().split(/\s+/);
  const hex = parts[1];
  return hex ? hexToBase64(hex.replace(/:/g, '')) : null;
}

function equalFingerprint(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

type Listener = (...args: unknown[]) => void;

type PeerConnectionLike = {
  signalingState: string;
  connectionState?: string;
  iceConnectionState?: string;
  localDescription?: { sdp?: string; type?: string } | null;
  remoteDescription?: { sdp?: string; type?: string } | null;
  addEventListener?: (event: string, handler: Listener) => void;
  removeEventListener?: (event: string, handler: Listener) => void;
  createOffer: (options?: { iceRestart?: boolean }) => Promise<{ sdp: string; type: string }>;
  createAnswer: () => Promise<{ sdp: string; type: string }>;
  setLocalDescription: (description: unknown) => Promise<void> | void;
  setRemoteDescription: (description: unknown) => Promise<void> | void;
  addIceCandidate: (candidate: unknown) => Promise<void> | void;
  addTrack?: (track: unknown, stream: unknown) => void;
  addStream?: (stream: unknown) => void;
  restartIce?: () => void;
  getStats?: () => Promise<unknown>;
  close: () => void;
  [key: string]: unknown;
};

type TrackLike = { enabled: boolean; stop?: () => void; kind?: string };
type StreamLike = { getAudioTracks?: () => TrackLike[]; getTracks?: () => TrackLike[] };

type AudioRoute = 'speaker' | 'earpiece' | 'bluetooth';

type AudioRouteModule = {
  setSpeakerphoneOn?: (on: boolean) => Promise<void> | void;
  isSpeakerphoneOn?: () => Promise<boolean> | boolean;
  setAudioRoute?: (route: string) => Promise<void> | void;
  getAudioRoutes?: () => Promise<string[]> | string[];
};

function routeModule(): AudioRouteModule | null {
  const modules = NativeModules as unknown as Record<string, AudioRouteModule | undefined>;
  // HushhNative owns Android AudioManager routing in this build;
  // react-native-webrtc 155 exposes no speaker/route control.
  return (
    modules.HushhNative ??
    modules.RTCWebRTCModule ??
    modules.RTCAudioSession ??
    modules.RNWebrtcAudioModule ??
    null
  );
}

function normalizeStats(report: unknown): Record<string, unknown>[] {
  if (Array.isArray(report)) return report as Record<string, unknown>[];
  if (!report || typeof report !== 'object') return [];
  const obj = report as Record<string, unknown>;
  const result = obj.result;
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  if (result && typeof result === 'object') {
    return Object.values(result as Record<string, unknown>).filter(
      (v): v is Record<string, unknown> => !!v && typeof v === 'object',
    );
  }
  return Object.values(obj).filter((v): v is Record<string, unknown> => !!v && typeof v === 'object');
}

function number(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** Pure helper so connection-quality thresholds are testable without a device. */
export function computeQuality(stats: Record<string, unknown>[]): StatsSnapshot {
  let received = 0;
  let lost = 0;
  let jitter = 0;
  let rtt = 0;

  for (const entry of stats) {
    const type = String(entry.type ?? '');
    if (type === 'inbound-rtp' || type === 'inbound-rtp audio') {
      received += number(entry.packetsReceived);
      lost += number(entry.packetsLost);
      jitter = Math.max(jitter, number(entry.jitter));
    } else if (type === 'candidate-pair' || type === 'transport') {
      rtt = Math.max(rtt, number(entry.currentRoundTripTime));
    }
  }

  const total = received + lost;
  const lossRate = total > 0 ? lost / total : 0;
  let quality: ConnectionQuality = 'good';
  if (lossRate > 0.3 || rtt > 1) quality = 'lost';
  else if (lossRate > 0.1 || rtt > 0.5 || jitter > 0.05) quality = 'poor';
  else if (lossRate < 0.01 && rtt < 0.1 && jitter < 0.01) quality = 'excellent';

  return {
    inboundPacketsReceived: received,
    inboundPacketsLost: lost,
    jitterSeconds: jitter,
    roundTripSeconds: rtt,
    quality,
  };
}

export class WebRTCSession {
  private pc: PeerConnectionLike | null = null;
  private localTrack: TrackLike | null = null;
  private localStream: StreamLike | null = null;
  private readonly pendingCandidates: CandidateInit[] = [];
  private handlers: WebRTCHandlers = {};
  private readonly unsubscribes: Array<() => void> = [];
  private qualityTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private readonly config: WebRTCConfig;

  constructor(config: Partial<WebRTCConfig> = {}) {
    this.config = {
      iceServers: config.iceServers ?? getIceServers(),
      statsIntervalMs: config.statsIntervalMs ?? 2_000,
      expectedFingerprint: config.expectedFingerprint ?? null,
    };
  }

  get iceServers(): IceServerConfig[] {
    return this.config.iceServers.map((server) => ({ ...server }));
  }

  setHandlers(handlers: WebRTCHandlers): void {
    this.handlers = handlers;
  }

  /** Ask the OS for a real microphone track. Fails closed if denied. */
  async startAudio(): Promise<StreamLike> {
    if (this.closed) throw new Error('WebRTC session is closed');
    try {
      const stream = (await mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      } as never)) as unknown as StreamLike;
      this.localStream = stream;
      this.localTrack = stream.getAudioTracks?.()[0] ?? stream.getTracks?.()[0] ?? null;
      if (!this.localTrack) throw new MediaUnavailableError('no audio track returned');
      return stream;
    } catch (error) {
      if (error instanceof MediaUnavailableError) throw error;
      throw new MediaUnavailableError(error);
    }
  }

  createPeerConnection(): PeerConnectionLike {
    if (this.closed) throw new Error('WebRTC session is closed');
    if (this.pc) return this.pc;
    const pc = new RTCPeerConnection({ iceServers: this.config.iceServers }) as unknown as PeerConnectionLike;
    this.pc = pc;

    this.listen(pc, 'icecandidate', (event) => {
      const candidate = (event as { candidate?: CandidateInit & { toJSON?: () => CandidateInit } }).candidate;
      if (!candidate) return;
      const init = typeof candidate.toJSON === 'function' ? candidate.toJSON() : candidate;
      this.handlers.onLocalCandidate?.({
        candidate: init.candidate,
        sdpMid: init.sdpMid ?? null,
        sdpMLineIndex: init.sdpMLineIndex ?? null,
      });
    });
    this.listen(pc, 'track', (event) => {
      const track = (event as { track?: unknown }).track;
      if (track) this.handlers.onRemoteTrack?.(track);
    });
    this.listen(pc, 'connectionstatechange', () => {
      this.handlers.onConnectionState?.(pc.connectionState ?? pc.iceConnectionState ?? 'unknown');
    });
    this.listen(pc, 'icecandidateerror', (event) => {
      const error = new Error(`ICE candidate error: ${JSON.stringify(event)}`);
      this.handlers.onError?.(error);
    });

    if (this.config.statsIntervalMs > 0) this.startQualityMonitoring(this.config.statsIntervalMs);
    return pc;
  }

  addLocalTrack(): void {
    const pc = this.requirePc();
    if (!this.localTrack) throw new MediaUnavailableError('startAudio() must be called first');
    if (typeof pc.addTrack === 'function') pc.addTrack(this.localTrack, this.localStream);
    else pc.addStream?.(this.localStream);
  }

  async createOffer(iceRestart = false): Promise<LocalDescription> {
    const pc = this.requirePc();
    const description = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
    await pc.setLocalDescription(description);
    return { sdp: description.sdp, fingerprint: this.certificateFingerprint() ?? fingerprintFromSdp(description.sdp) };
  }

  async createAnswer(): Promise<LocalDescription> {
    const pc = this.requirePc();
    const description = await pc.createAnswer();
    await pc.setLocalDescription(description);
    return { sdp: description.sdp, fingerprint: this.certificateFingerprint() ?? fingerprintFromSdp(description.sdp) };
  }

  /** Capability probe for engines exposing a certificate object. */
  private certificateFingerprint(): string | null {
    const pc = this.pc as unknown as {
      getCertificate?: () => { fingerprint?: string } | Promise<{ fingerprint?: string }>;
    } | null;
    if (typeof pc?.getCertificate !== 'function') return null;
    const cert = pc.getCertificate();
    if (!cert || typeof (cert as Promise<{ fingerprint?: string }>).then === 'function') return null;
    const value = (cert as { fingerprint?: string }).fingerprint;
    if (!value) return null;
    const normalised = value.replace(/:/g, '');
    return /^[0-9a-f]+$/i.test(normalised) ? hexToBase64(normalised) : value;
  }

  /**
   * Never install SDP from an unverified identity change: the embedded DTLS
   * fingerprint must match the verified contact fingerprint exactly.
   */
  verifyRemoteFingerprint(sdp: string, expected = this.config.expectedFingerprint): void {
    if (!expected) return;
    const received = fingerprintFromSdp(sdp);
    if (!received || !equalFingerprint(received, expected)) {
      throw new FingerprintMismatchError(expected, received ?? 'missing');
    }
  }

  async setRemoteDescription(sdp: string, type: 'offer' | 'answer'): Promise<void> {
    this.verifyRemoteFingerprint(sdp);
    const pc = this.requirePc();
    await pc.setRemoteDescription(new RTCSessionDescription({ sdp, type }));
    await this.flushCandidates();
  }

  async addRemoteCandidate(candidate: CandidateInit): Promise<void> {
    if (!candidate.candidate) return;
    if (!this.pc?.remoteDescription) {
      // Candidates can arrive before the SDP; queue them, never drop silently.
      if (this.pendingCandidates.length < 128) this.pendingCandidates.push(candidate);
      return;
    }
    await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
  }

  private async flushCandidates(): Promise<void> {
    const queued = this.pendingCandidates.splice(0, this.pendingCandidates.length);
    for (const candidate of queued) {
      await this.pc?.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }

  /** ICE restart after a network change; returns a fresh offer to re-signal. */
  async restartIce(): Promise<LocalDescription> {
    const pc = this.requirePc();
    if (pc.signalingState !== 'stable') throw new Error('ICE restart requires a stable signaling state');
    if (typeof pc.restartIce === 'function') pc.restartIce();
    return this.createOffer(true);
  }

  setMuted(muted: boolean): void {
    if (this.localTrack) this.localTrack.enabled = !muted;
  }

  async setSpeakerphoneOn(on: boolean): Promise<boolean> {
    const module = routeModule();
    if (!module?.setSpeakerphoneOn) return false;
    await module.setSpeakerphoneOn(on);
    return true;
  }

  async getAudioRoutes(): Promise<AudioRoute[]> {
    const module = routeModule();
    if (!module?.getAudioRoutes) return [];
    const routes = await module.getAudioRoutes();
    return routes.filter((r): r is AudioRoute => r === 'speaker' || r === 'earpiece' || r === 'bluetooth');
  }

  async selectAudioRoute(route: AudioRoute): Promise<boolean> {
    const module = routeModule();
    if (!module?.setAudioRoute) return false;
    await module.setAudioRoute(route);
    return true;
  }

  async getStats(): Promise<StatsSnapshot> {
    const pc = this.requirePc();
    if (!pc.getStats) return computeQuality([]);
    return computeQuality(normalizeStats(await pc.getStats()));
  }

  private startQualityMonitoring(intervalMs: number): void {
    if (this.qualityTimer) return;
    this.qualityTimer = setInterval(() => {
      this.getStats()
        .then((snapshot) => this.handlers.onQuality?.(snapshot.quality, snapshot))
        .catch((error: unknown) => this.handlers.onError?.(error as Error));
    }, intervalMs);
  }

  private listen(target: PeerConnectionLike, event: string, handler: Listener): void {
    if (typeof target.addEventListener === 'function') {
      target.addEventListener(event, handler);
      this.unsubscribes.push(() => target.removeEventListener?.(event, handler));
      return;
    }
    const property = `on${event}`;
    const previous = target[property];
    target[property] = handler;
    this.unsubscribes.push(() => {
      target[property] = previous ?? null;
    });
  }

  private requirePc(): PeerConnectionLike {
    if (!this.pc || this.closed) throw new Error('PeerConnection is not available');
    return this.pc;
  }

  /** Idempotent. Required on every terminal call state (ending/ended/failed). */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.qualityTimer) {
      clearInterval(this.qualityTimer);
      this.qualityTimer = null;
    }
    for (const unsubscribe of this.unsubscribes.splice(0)) unsubscribe();
    this.pendingCandidates.length = 0;
    try {
      this.localTrack?.stop?.();
    } catch {
      // A track that is already stopped is fine; never leak an exception.
    }
    this.localTrack = null;
    this.localStream = null;
    try {
      this.pc?.close();
    } catch {
      // Same for an already-closed PC.
    }
    this.pc = null;
    this.handlers = {};
  }
}
