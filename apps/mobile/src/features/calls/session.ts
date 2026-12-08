/**
 * Call orchestrator: binds the pure state machine to WebRTC and signaling.
 * The UI subscribes to snapshots; no fake media or fake signaling is used.
 */
import type { CallState, CryptoAdapter, EndReason } from '@hushh/contracts';
import type { RealtimeEvent } from '@hushh/contracts';
import {
  reduceCall,
  type CallContext,
  type CallEffect,
  type CallEvent,
  type CallTimerKind,
  createIdleContext,
} from './callMachine';
import {
  WebRTCSession,
  type ConnectionQuality,
  type IceServerConfig,
  type WebRTCHandlers,
} from './webrtc';
import {
  SignalingClient,
  type SignalingState,
  type VerifiedIdentity,
} from './signaling';

export interface CallSessionDeps {
  getAccessToken(): Promise<string>;
  getLocalUserId(): string | Promise<string>;
  getLocalDeviceId(): Promise<string>;
  crypto: Pick<CryptoAdapter, 'signCallHandshake' | 'verifyCallHandshake'>;
  getVerifiedPeer(peerId: string): Promise<VerifiedIdentity | null>;
  /** REST call-end request; ClientMessageSchema intentionally has no call.end frame. */
  onCallEnd(callId: string, reason: EndReason): Promise<void> | void;
  getTurnCredentials?(): Promise<IceServerConfig[]>;
  wsUrl?: string;
}

export interface CallSnapshot {
  ctx: CallContext;
  state: CallState;
  quality: ConnectionQuality;
  muted: boolean;
  speakerOn: boolean;
  audioRoutes: string[];
  signaling: SignalingState;
  verified: boolean;
  error: string | null;
}

export interface IncomingCallInfo {
  callId: string;
  peerId: string;
  peerName?: string;
  fingerprint?: string;
}

let defaultDeps: CallSessionDeps | null = null;

/** Called once by the app bootstrap (Agent 2) before routing to CallScreen. */
export function configureCallSession(deps: CallSessionDeps): void {
  defaultDeps = deps;
}

export function getCallSessionDeps(): CallSessionDeps | null {
  return defaultDeps;
}

export class CallSession {
  private ctx: CallContext = createIdleContext();
  private readonly webRTC: WebRTCSession;
  private signaling: SignalingClient | null = null;
  private readonly listeners = new Set<(snapshot: CallSnapshot) => void>();
  private readonly timers = new Map<CallTimerKind, ReturnType<typeof setTimeout>>();
  private pendingOffer: Extract<RealtimeEvent, { type: 'call.offer' }> | null = null;
  private quality: ConnectionQuality = 'good';
  private muted = false;
  private speakerOn = false;
  private audioRoutes: string[] = [];
  private error: string | null = null;
  private connectedSignaled = false;

  constructor(private readonly deps: CallSessionDeps) {
    this.webRTC = new WebRTCSession();
    const handlers: WebRTCHandlers = {
      onLocalCandidate: (candidate) => {
        if (!this.ctx.callId) return;
        void this.signaling?.sendCandidate(
          this.ctx.callId,
          candidate.candidate,
          candidate.sdpMid,
          candidate.sdpMLineIndex,
        );
      },
      onConnectionState: (state) => {
        if (state === 'connected' && !this.connectedSignaled) {
          this.connectedSignaled = true;
          this.dispatch({ type: 'connected' });
        } else if (state === 'failed' || state === 'disconnected' || state === 'closed') {
          if (this.ctx.state === 'connected') this.dispatch({ type: 'networkLost' });
        }
      },
      onQuality: (quality) => {
        this.quality = quality;
        this.emit();
      },
      onError: (error) => {
        this.error = error.message;
        this.emit();
      },
    };
    this.webRTC.setHandlers(handlers);
  }

  getSnapshot(): CallSnapshot {
    return {
      ctx: this.ctx,
      state: this.ctx.state,
      quality: this.quality,
      muted: this.muted,
      speakerOn: this.speakerOn,
      audioRoutes: [...this.audioRoutes],
      signaling: this.signaling?.getState() ?? 'idle',
      verified: this.ctx.identityVerified,
      error: this.error,
    };
  }

  subscribe(listener: (snapshot: CallSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  private async connectSignaling(peerId: string): Promise<VerifiedIdentity | null> {
    if (this.signaling) return this.signaling.getVerifiedPeer();
    const [token, localUserId, localDeviceId, verified] = await Promise.all([
      this.deps.getAccessToken(),
      this.deps.getLocalUserId(),
      this.deps.getLocalDeviceId(),
      this.deps.getVerifiedPeer(peerId),
    ]);
    if (this.deps.getTurnCredentials) {
      try {
        const { configureTurnCredentials } = await import('./webrtc');
        configureTurnCredentials(await this.deps.getTurnCredentials());
      } catch {
        // TURN is optional when direct STUN connectivity succeeds.
      }
    }
    const signaling = new SignalingClient({
      url: this.deps.wsUrl,
      accessToken: token,
      localUserId,
      localDeviceId,
      crypto: this.deps.crypto,
      onEvent: (event) => this.handleEvent(event),
      onIdentityMismatch: () => {
        this.dispatch({ type: 'identityMismatch', detail: 'fingerprint or signature mismatch' });
      },
      onStateChange: () => {
        if (this.signaling?.getState() === 'authenticated') this.error = null;
        this.emit();
      },
      onError: (error) => {
        this.error = error.message;
        this.emit();
      },
      onCallEnd: (callId, reason) => this.deps.onCallEnd(callId, reason),
    });
    signaling.setVerifiedPeer(verified);
    this.signaling = signaling;
    await signaling.connect();
    return verified;
  }

  async startOutgoing(info: IncomingCallInfo): Promise<boolean> {
    const verified = await this.connectSignaling(info.peerId);
    const result = this.dispatch({
      type: 'startOutgoing',
      callId: info.callId,
      peerId: info.peerId,
      peerName: info.peerName,
      peerFingerprint: verified?.fingerprint,
      identityVerified: Boolean(verified),
    });
    if (!result.ok) return false;
    this.signaling?.setActiveCall(info.callId, info.peerId);
    await this.webRTC.startAudio();
    this.webRTC.createPeerConnection();
    this.webRTC.addLocalTrack();
    const offer = await this.webRTC.createOffer();
    if (!offer.fingerprint) throw new Error('No local DTLS fingerprint available; refusing unverified offer');
    await this.signaling?.sendOffer(info.callId, offer.sdp, offer.fingerprint);
    return true;
  }

  /** Call this when a `call.incoming` event or push notification arrives. */
  async receiveIncoming(info: IncomingCallInfo): Promise<boolean> {
    const verified = await this.connectSignaling(info.peerId);
    const matches = Boolean(verified && info.fingerprint && verified.fingerprint === info.fingerprint);
    const result = this.dispatch({
      type: 'incoming',
      callId: info.callId,
      peerId: info.peerId,
      peerName: info.peerName,
      peerFingerprint: info.fingerprint,
      identityVerified: matches,
    });
    if (result.ok) this.signaling?.setActiveCall(info.callId, info.peerId);
    return result.ok;
  }

  async accept(): Promise<boolean> {
    const result = this.dispatch({ type: 'accept' });
    if (!result.ok) return false;
    this.webRTC.createPeerConnection();
    await this.webRTC.startAudio();
    this.webRTC.addLocalTrack();
    if (this.pendingOffer) {
      const offer = this.pendingOffer;
      this.pendingOffer = null;
      await this.webRTC.setRemoteDescription(offer.sdp, 'offer');
      const answer = await this.webRTC.createAnswer();
      if (!answer.fingerprint) throw new Error('No local DTLS fingerprint available');
      await this.signaling?.sendAnswer(offer.callId, answer.sdp, answer.fingerprint);
    }
    return true;
  }

  async reject(): Promise<void> {
    this.dispatch({ type: 'reject', reason: 'rejected' });
    await this.finalize();
  }

  async end(reason: EndReason = 'normal'): Promise<void> {
    if (this.ctx.state === 'ending' || this.ctx.state === 'ended') return;
    this.dispatch({ type: 'end', reason });
    await this.finalize();
  }

  async setMuted(muted: boolean): Promise<void> {
    this.muted = muted;
    this.webRTC.setMuted(muted);
    this.emit();
  }

  async toggleSpeaker(): Promise<void> {
    const next = !this.speakerOn;
    const supported = await this.webRTC.setSpeakerphoneOn(next);
    this.speakerOn = supported ? next : this.speakerOn;
    if (!supported) this.error = 'Speaker is unavailable on this device';
    this.audioRoutes = await this.webRTC.getAudioRoutes();
    this.emit();
  }

  async selectAudioRoute(route: 'speaker' | 'earpiece' | 'bluetooth'): Promise<boolean> {
    const ok = await this.webRTC.selectAudioRoute(route);
    if (ok) {
      this.audioRoutes = await this.webRTC.getAudioRoutes();
      this.speakerOn = route === 'speaker';
      this.error = null;
      this.emit();
    } else {
      this.error = 'Bluetooth audio is unavailable right now';
      this.emit();
    }
    return ok;
  }

  private async finalize(): Promise<void> {
    this.dispatch({ type: 'finalize' });
    this.clearAllTimers();
    this.signaling?.clearActiveCall();
    this.signaling?.close();
    this.signaling = null;
    try {
      await this.deps.onCallEnd(this.ctx.callId ?? '', this.ctx.endReason ?? 'normal');
    } catch {
      // Ending a call must always succeed locally even if persistence fails.
    }
  }

  private handleEvent(event: RealtimeEvent): void {
    switch (event.type) {
      case 'call.incoming': {
        // Duplicate incoming events are ignored by the machine (already active).
        void this.receiveIncoming({
          callId: event.callId,
          peerId: event.from,
          peerName: event.callerName,
          fingerprint: event.callerFingerprint,
        });
        break;
      }
      case 'call.accepted':
        if (this.ctx.state === 'outgoing:ringing') {
          this.dispatch({ type: 'accept' });
          void (async () => {
            const offer = await this.webRTC.createOffer();
            if (!offer.fingerprint || !this.ctx.callId) return;
            await this.signaling?.sendOffer(this.ctx.callId, offer.sdp, offer.fingerprint);
          })();
        }
        break;
      case 'call.offer':
        if (this.ctx.state === 'incoming:ringing') this.pendingOffer = event;
        else if (this.ctx.state === 'reconnecting') this.renegotiate(event);
        break;
      case 'call.answer':
        void this.webRTC.setRemoteDescription(event.sdp, 'answer').then(() => this.dispatch({ type: 'connected' }));
        break;
      case 'call.ice_candidate':
        void this.webRTC.addRemoteCandidate({
          candidate: event.candidate,
          sdpMid: event.sdpMid,
          sdpMLineIndex: event.sdpMLineIndex,
        });
        break;
      case 'call.reconnect':
        if (this.ctx.state === 'connected') this.dispatch({ type: 'networkLost' });
        void this.restartIce();
        break;
      case 'call.ended':
        void this.end(event.reason);
        break;
      case 'call.rejected':
        void this.end(event.reason);
        break;
      default:
        break;
    }
  }

  private async renegotiate(offer: Extract<RealtimeEvent, { type: 'call.offer' }>): Promise<void> {
    await this.webRTC.setRemoteDescription(offer.sdp, 'offer');
    const answer = await this.webRTC.createAnswer();
    if (answer.fingerprint) await this.signaling?.sendAnswer(offer.callId, answer.sdp, answer.fingerprint);
    this.dispatch({ type: 'reconnect' });
  }

  async restartIce(): Promise<void> {
    const description = await this.webRTC.restartIce();
    if (this.ctx.callId && description.fingerprint) {
      await this.signaling?.sendOffer(this.ctx.callId, description.sdp, description.fingerprint);
    }
  }

  private dispatch(event: CallEvent): ReturnType<typeof reduceCall> {
    const at = Date.now();
    const result = reduceCall(this.ctx, event, at);
    if (result.ok) {
      this.ctx = result.context;
      this.runEffects(result.effects);
    } else {
      this.error = result.reason;
    }
    this.emit();
    return result;
  }

  private runEffects(effects: CallEffect[]): void {
    for (const effect of effects) {
      switch (effect.type) {
        case 'setTimer': {
          this.clearTimer(effect.kind);
          const existing = this.timers.get(effect.kind);
          void existing;
          this.timers.set(effect.kind, setTimeout(() => {
            this.timers.delete(effect.kind);
            void this.dispatch({ type: 'timeout', at: Date.now() });
          }, effect.durationMs));
          break;
        }
        case 'clearTimer':
          if (effect.kind) this.clearTimer(effect.kind);
          else this.clearAllTimers();
          break;
        case 'releaseMedia':
          this.webRTC.setMuted(true);
          break;
        case 'disposePeerConnection':
          this.webRTC.close();
          break;
        case 'reconnectMedia':
          void this.restartIce();
          break;
        case 'notifyEnd':
          void this.signaling?.endCall(effect.callId ?? '', effect.reason);
          break;
        case 'emitIdentityMismatch':
          this.webRTC.close();
          break;
      }
    }
  }

  private clearTimer(kind: CallTimerKind): void {
    const timer = this.timers.get(kind);
    if (timer) clearTimeout(timer);
    this.timers.delete(kind);
  }

  private clearAllTimers(): void {
    for (const kind of Array.from(this.timers.keys())) this.clearTimer(kind);
  }

  destroy(): void {
    this.clearAllTimers();
    this.webRTC.close();
    this.signaling?.close();
    this.signaling = null;
    this.listeners.clear();
  }
}
