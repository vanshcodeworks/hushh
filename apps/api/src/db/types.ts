import type { DeviceBundle, PrivacySettings } from '@hushh/contracts';

export type Availability = 'available' | 'busy' | 'offline' | 'hidden';
export type UserStatus = 'active' | 'suspended' | 'deleted';
export type ContactRequestStatus = 'pending' | 'accepted' | 'rejected';
export type MediaStatus = 'pending' | 'available' | 'consumed' | 'expired' | 'deleted';
export type MessageStatus = 'sent' | 'delivered' | 'read' | 'expired' | 'deleted';
export type CapsuleStatus = 'scheduled' | 'delivered' | 'cancelled' | 'expired' | 'failed';
export type WaveStatus = 'active' | 'expired' | 'deleted';
export type CallStatus = 'ringing' | 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'missed' | 'declined' | 'busy' | 'failed';
export type EndReason = 'normal' | 'rejected' | 'busy' | 'timeout' | 'network' | 'identity_mismatch' | 'revoked' | 'error';

export interface UserRow {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  emailVerified: boolean;
  status: string | null;
  availability: Availability;
  avatarUrl: string | null;
  passwordHash: string;
  identityFingerprint: string;
  createdAt: Date;
  deletedAt: Date | null;
}

export interface NewUserInput {
  username: string;
  displayName: string;
  email?: string;
  passwordHash: string;
  identityFingerprint: string;
  availability?: Availability;
}

export interface UserPatch {
  displayName?: string;
  status?: string | null;
  avatarUrl?: string | null;
  availability?: Availability;
}

export interface NewDeviceInput {
  id: string;
  name: string;
  identityPublicKey: string;
  signingPublicKey: string;
  signedPreKeyPublic: string;
  signedPreKeySignature: string;
  registrationId: number;
  fingerprint: string;
  oneTimePreKeys: ReadonlyArray<{ id: number; publicKey: string }>;
}

export interface DeviceRow {
  id: string;
  userId: string;
  name: string;
  identityPublicKey: string;
  signingPublicKey: string;
  signedPreKeyPublic: string;
  signedPreKeySignature: string;
  registrationId: number;
  fingerprint: string;
  verified: boolean;
  revokedAt: Date | null;
  lastSeenAt: Date | null;
  createdAt: Date;
}

export interface SessionRow {
  id: string;
  userId: string;
  deviceId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface NewSessionInput {
  userId: string;
  deviceId: string;
  refreshTokenHash: string;
  expiresAt: Date;
}

export interface IdentityKeyRow {
  id: string;
  userId: string;
  fingerprint: string;
  rotatedAt: Date | null;
  createdAt: Date;
}

export interface ContactRequestRow {
  id: string;
  fromUserId: string;
  toUserId: string;
  fingerprint: string;
  message: string | null;
  status: ContactRequestStatus;
  createdAt: Date;
}

export interface NewContactRequestInput {
  fromUserId: string;
  toUserId: string;
  fingerprint: string;
  message?: string;
}

export interface ContactRow {
  id: string;
  ownerId: string;
  peerId: string;
  favourite: boolean;
  localNotes: string | null;
  notificationsMuted: boolean;
  verified: boolean;
  verifiedFingerprint: string | null;
  lastContactAt: Date | null;
  createdAt: Date;
}

export interface ContactPatch {
  isFavourite?: boolean;
  localNotes?: string | null;
  notificationsMuted?: boolean;
  verified?: boolean;
  verifiedFingerprint?: string | null;
}

export interface MediaObjectRow {
  id: string;
  ownerId: string;
  checksumSha256: string;
  byteLength: number;
  contentType: string;
  storageKey: string;
  uploadTokenHash: string | null;
  status: MediaStatus;
  createdAt: Date;
  consumedAt: Date | null;
  expiresAt: Date | null;
}

export interface NewMediaObjectInput {
  id: string;
  ownerId: string;
  checksumSha256: string;
  byteLength: number;
  contentType: string;
  storageKey: string;
  uploadTokenHash: string;
  expiresAt?: Date;
}

export interface MessageRow {
  id: string;
  kind: string;
  senderId: string;
  recipientId: string | null;
  roomId: string | null;
  replyToId: string | null;
  objectId: string;
  durationMs: number;
  waveform: number[];
  reactions: string[];
  status: MessageStatus;
  playOnce: boolean;
  expiresAt: Date | null;
  deliveredAt: Date | null;
  readAt: Date | null;
  createdAt: Date;
}

export interface NewMessageInput {
  id: string;
  kind: string;
  senderId: string;
  recipientId?: string;
  roomId?: string;
  replyToId?: string;
  objectId: string;
  durationMs: number;
  waveform: number[];
  expiresAt?: Date;
  playOnce: boolean;
  reactions: string[];
}

export interface MessageFilters {
  kind?: string;
  senderId?: string;
  roomId?: string;
  since?: Date;
  unreadOnly?: boolean;
  cursor?: string;
  limit: number;
}

export interface ReceiptRow {
  id: string;
  messageId: string;
  userId: string;
  type: 'delivered' | 'read' | 'played';
  at: Date;
  dedupeKey: string;
}

export interface CallRow {
  id: string;
  callerId: string;
  calleeId: string;
  status: CallStatus;
  direction: 'incoming' | 'outgoing';
  startedAt: Date;
  connectedAt: Date | null;
  endedAt: Date | null;
  durationSeconds: number;
  endReason: EndReason | null;
  peerFingerprint: string | null;
  identityVerified: boolean;
}

export interface NewCallInput {
  callerId: string;
  calleeId: string;
  peerFingerprint?: string;
}

export interface CallPatch {
  status?: CallStatus;
  connectedAt?: Date | null;
  endedAt?: Date | null;
  durationSeconds?: number;
  endReason?: EndReason | null;
  identityVerified?: boolean;
  peerFingerprint?: string | null;
}

export interface CapsuleRow {
  id: string;
  senderId: string;
  recipientId: string;
  objectId: string;
  deliverAt: Date;
  timezone: string;
  note: string | null;
  durationMs: number;
  waveform: number[];
  status: CapsuleStatus;
  expiresAt: Date | null;
  deliveredAt: Date | null;
  createdAt: Date;
}

export interface NewCapsuleInput {
  id: string;
  senderId: string;
  recipientId: string;
  objectId: string;
  deliverAt: Date;
  timezone: string;
  note?: string;
  durationMs: number;
  waveform: number[];
  expiresAt?: Date;
}

export interface CapsulePatch {
  deliverAt?: Date;
  timezone?: string;
  note?: string | null;
  status?: CapsuleStatus;
  deliveredAt?: Date | null;
}

export interface WaveRow {
  id: string;
  authorId: string;
  objectId: string;
  caption: string | null;
  durationMs: number;
  waveform: number[];
  recipientIds: string[];
  expiresAt: Date;
  status: WaveStatus;
  viewCount: number;
  createdAt: Date;
}

export interface NewWaveInput {
  id: string;
  authorId: string;
  objectId: string;
  caption?: string;
  durationMs: number;
  waveform: number[];
  recipientIds: string[];
  expiresAt: Date;
}

export interface RoomRow {
  id: string;
  name: string;
  avatarUrl: string | null;
  ownerId: string;
  maxMembers: number;
  encryptionReady: boolean;
  createdAt: Date;
}

export interface NewRoomInput {
  id?: string;
  name: string;
  avatarUrl?: string | null;
  ownerId: string;
  memberIds: string[];
}

export interface RoomMemberRow {
  roomId: string;
  userId: string;
  username: string;
  displayName: string;
  role: 'owner' | 'member';
  joinedAt: Date;
  identityFingerprint: string;
  verified: boolean;
}

export interface PushDeviceRow {
  id: string;
  userId: string;
  deviceId: string;
  token: string;
  platform: 'android';
  createdAt: Date;
}

export interface AbuseReportRow {
  id: string;
  reporterId: string;
  reportedId: string;
  reason: string;
  details: string | null;
  status: string;
  createdAt: Date;
}

export interface ExpiryAuditInput {
  objectId: string;
  kind: string;
  ownerId?: string;
  expiredAt: Date;
}

/**
 * Storage-agnostic persistence boundary. The Postgres implementation is the production
 * one; the in-memory implementation exists only for integration tests (no Postgres needed).
 */
export interface Repository {
  createUserWithDevice(user: NewUserInput, device: NewDeviceInput): Promise<{ user: UserRow; device: DeviceRow }>;
  findUserById(id: string): Promise<UserRow | null>;
  findUserByUsername(username: string): Promise<UserRow | null>;
  findUserByEmail(email: string): Promise<UserRow | null>;
  findUserByIdentifier(identifier: string): Promise<UserRow | null>;
  updateUser(id: string, patch: UserPatch): Promise<UserRow>;
  setEmailVerified(id: string, verified: boolean): Promise<void>;
  deleteUser(id: string): Promise<void>;
  getPrivacy(userId: string): Promise<PrivacySettings>;
  updatePrivacy(userId: string, patch: Partial<PrivacySettings>): Promise<PrivacySettings>;

  createDevice(userId: string, input: NewDeviceInput): Promise<DeviceRow>;
  findDevice(id: string): Promise<DeviceRow | null>;
  listDevices(userId: string): Promise<DeviceRow[]>;
  revokeDevice(id: string, at: Date): Promise<void>;
  touchDevice(id: string, at: Date): Promise<void>;
  setDeviceVerified(id: string, verified: boolean): Promise<void>;
  listActiveDeviceIds(userId: string): Promise<string[]>;
  getPreKeyBundles(userId: string): Promise<DeviceBundle[]>;
  rotateIdentityKey(userId: string, fingerprint: string): Promise<void>;
  currentFingerprint(userId: string): Promise<string>;
  findIdentityKeys(userId: string): Promise<IdentityKeyRow[]>;

  createSession(input: NewSessionInput): Promise<SessionRow>;
  findSessionById(id: string): Promise<SessionRow | null>;
  findSessionByRefreshHash(hash: string): Promise<SessionRow | null>;
  rotateSession(sessionId: string, refreshTokenHash: string, expiresAt: Date): Promise<void>;
  revokeSession(sessionId: string, at: Date): Promise<void>;
  revokeSessionsForDevice(deviceId: string, at: Date): Promise<void>;

  createContactRequest(input: NewContactRequestInput): Promise<ContactRequestRow>;
  findContactRequest(id: string): Promise<ContactRequestRow | null>;
  listContactRequests(userId: string): Promise<ContactRequestRow[]>;
  updateContactRequestStatus(id: string, status: ContactRequestStatus): Promise<void>;
  getContact(ownerId: string, peerId: string): Promise<ContactRow | null>;
  createContact(ownerId: string, peerId: string): Promise<ContactRow>;
  listContacts(ownerId: string): Promise<ContactRow[]>;
  updateContact(contactId: string, patch: ContactPatch): Promise<ContactRow>;
  deleteContact(contactId: string): Promise<void>;
  isBlocked(ownerId: string, peerId: string): Promise<boolean>;
  setBlocked(ownerId: string, peerId: string, blocked: boolean): Promise<void>;
  verifyContact(contactId: string, fingerprint: string): Promise<void>;
  touchContact(ownerId: string, peerId: string): Promise<void>;

  createMessage(input: NewMessageInput): Promise<MessageRow>;
  findMessage(id: string): Promise<MessageRow | null>;
  listMessages(userId: string, filters: MessageFilters): Promise<MessageRow[]>;
  updateMessage(id: string, patch: Partial<Pick<MessageRow, 'status' | 'deliveredAt' | 'readAt' | 'expiresAt'>>): Promise<void>;
  addReaction(messageId: string, emoji: string): Promise<MessageRow>;
  deleteMessage(messageId: string): Promise<void>;
  createReceipt(messageId: string, userId: string, type: 'delivered' | 'read' | 'played', at: Date, dedupeKey: string): Promise<boolean>;
  findReceiptByDedupeKey(dedupeKey: string): Promise<ReceiptRow | null>;

  createMediaObject(input: NewMediaObjectInput): Promise<MediaObjectRow>;
  findMediaObject(id: string): Promise<MediaObjectRow | null>;
  setMediaObjectUploaded(id: string, storageKey: string, byteLength: number, checksumSha256: string): Promise<void>;
  setMediaObjectStatus(id: string, status: MediaStatus): Promise<void>;
  listExpiredMedia(before: Date): Promise<MediaObjectRow[]>;
  deleteMediaObject(id: string): Promise<void>;

  createCall(input: NewCallInput): Promise<CallRow>;
  findCall(id: string): Promise<CallRow | null>;
  updateCall(id: string, patch: CallPatch): Promise<CallRow>;
  listCalls(userId: string, limit: number): Promise<CallRow[]>;
  addCallEvent(callId: string, type: string, payload: Record<string, unknown>): Promise<void>;
  listRingingCallsBefore(before: Date): Promise<CallRow[]>;

  createCapsule(input: NewCapsuleInput): Promise<CapsuleRow>;
  findCapsule(id: string): Promise<CapsuleRow | null>;
  listCapsules(userId: string): Promise<CapsuleRow[]>;
  updateCapsule(id: string, patch: CapsulePatch): Promise<CapsuleRow>;
  deleteCapsule(id: string): Promise<void>;
  listDueCapsules(now: Date): Promise<CapsuleRow[]>;
  listExpiredCapsules(before: Date): Promise<CapsuleRow[]>;

  createWave(input: NewWaveInput): Promise<WaveRow>;
  findWave(id: string): Promise<WaveRow | null>;
  listWaves(userId: string): Promise<WaveRow[]>;
  deleteWave(id: string): Promise<void>;
  setWaveStatus(id: string, status: WaveStatus): Promise<void>;
  addWaveReaction(waveId: string, userId: string, emoji: string): Promise<void>;
  listWaveReactions(waveId: string): Promise<Array<{ emoji: string; userId: string }>>;
  markWaveViewed(waveId: string, userId: string): Promise<void>;
  hasWaveView(waveId: string, userId: string): Promise<boolean>;
  listExpiredWaves(before: Date): Promise<WaveRow[]>;

  createRoom(input: NewRoomInput): Promise<RoomRow>;
  findRoom(id: string): Promise<RoomRow | null>;
  listRooms(userId: string): Promise<RoomRow[]>;
  addRoomMember(roomId: string, userId: string, role: 'owner' | 'member'): Promise<void>;
  removeRoomMember(roomId: string, userId: string): Promise<void>;
  listRoomMembers(roomId: string): Promise<RoomMemberRow[]>;
  isRoomMember(roomId: string, userId: string): Promise<boolean>;

  registerPushDevice(input: Omit<PushDeviceRow, 'id' | 'createdAt'>): Promise<PushDeviceRow>;
  listPushDevices(userId: string): Promise<PushDeviceRow[]>;
  deletePushDevice(id: string, userId: string): Promise<void>;
  createAbuseReport(input: Omit<AbuseReportRow, 'id' | 'status' | 'createdAt'>): Promise<AbuseReportRow>;
  addExpiryAudit(input: ExpiryAuditInput): Promise<void>;
}
