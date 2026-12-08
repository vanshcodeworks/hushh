import { pgTable, uuid, varchar, text, boolean, integer, timestamp, jsonb, index, uniqueIndex, primaryKey, pgEnum } from 'drizzle-orm/pg-core';

export const messageKindEnum = pgEnum('message_kind', ['drop', 'ping', 'voicemail', 'capsule', 'wave', 'room_drop']);
export const callStatusEnum = pgEnum('call_status', ['ringing', 'connecting', 'connected', 'reconnecting', 'ended', 'missed', 'declined', 'busy', 'failed']);
export const callEndReasonEnum = pgEnum('call_end_reason', ['normal', 'rejected', 'busy', 'timeout', 'network', 'identity_mismatch', 'revoked', 'error']);
export const requestStatusEnum = pgEnum('contact_request_status', ['pending', 'accepted', 'rejected', 'cancelled']);
export const capsuleStatusEnum = pgEnum('capsule_status', ['scheduled', 'delivered', 'cancelled', 'expired', 'failed']);
export const waveStatusEnum = pgEnum('wave_status', ['active', 'expired', 'deleted']);
export const receiptTypeEnum = pgEnum('receipt_type', ['delivered', 'read', 'played']);
export const lastSeenEnum = pgEnum('last_seen', ['everyone', 'contacts', 'nobody']);
export const availabilityEnum = pgEnum('availability', ['available', 'busy', 'offline', 'hidden']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: varchar('username', { length: 32 }).notNull(),
    displayName: varchar('display_name', { length: 64 }).notNull(),
    email: varchar('email', { length: 254 }),
    emailVerified: boolean('email_verified').notNull().default(false),
    status: varchar('status', { length: 120 }),
    availability: availabilityEnum('availability').notNull().default('available'),
    avatarUrl: text('avatar_url'),
    passwordHash: text('password_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('users_username_key').on(table.username), uniqueIndex('users_email_key').on(table.email)],
);

export const identities = pgTable(
  'identities',
  {
    userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
);

export const devices = pgTable(
  'devices',
  {
    id: varchar('id', { length: 128 }).primaryKey(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 64 }).notNull(),
    platform: varchar('platform', { length: 16 }).notNull().default('android'),
    identityPublicKey: text('identity_public_key').notNull(),
    signingPublicKey: text('signing_public_key').notNull(),
    signedPreKeyPublic: text('signed_pre_key_public').notNull(),
    signedPreKeySignature: text('signed_pre_key_signature').notNull(),
    registrationId: integer('registration_id').notNull(),
    fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
    verified: boolean('verified').notNull().default(false),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('devices_user_id_idx').on(table.userId)],
);

export const deviceSessions = pgTable(
  'device_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    deviceId: varchar('device_id', { length: 128 }).notNull().references(() => devices.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    refreshTokenHash: text('refresh_token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('device_sessions_device_id_idx').on(table.deviceId)],
);

export const preKeys = pgTable(
  'pre_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    deviceId: varchar('device_id', { length: 128 }).notNull().references(() => devices.id, { onDelete: 'cascade' }),
    keyId: integer('key_id').notNull(),
    publicKey: text('public_key').notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('pre_keys_device_key_idx').on(table.deviceId, table.keyId)],
);

export const privacySettings = pgTable('privacy_settings', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  readReceipts: boolean('read_receipts').notNull().default(false),
  lastSeen: lastSeenEnum('last_seen').notNull().default('contacts'),
  availability: availabilityEnum('availability').notNull().default('available'),
  disappearingDefaultSeconds: integer('disappearing_default_seconds').notNull().default(0),
  allowAddressBookDiscovery: boolean('allow_address_book_discovery').notNull().default(false),
  transcriptionEnabled: boolean('transcription_enabled').notNull().default(false),
  playReceipts: boolean('play_receipts').notNull().default(false),
  emergencyAlerts: boolean('emergency_alerts').notNull().default(false),
});

export const contacts = pgTable(
  'contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    peerId: uuid('peer_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    favourite: boolean('favourite').notNull().default(false),
    localNotes: text('local_notes'),
    notificationsMuted: boolean('notifications_muted').notNull().default(false),
    verified: boolean('verified').notNull().default(false),
    verifiedFingerprint: varchar('verified_fingerprint', { length: 64 }),
    lastContactAt: timestamp('last_contact_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('contacts_owner_peer_key').on(table.ownerId, table.peerId),
    index('contacts_owner_id_idx').on(table.ownerId),
  ],
);

export const contactRequests = pgTable(
  'contact_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    fromUserId: uuid('from_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    toUserId: uuid('to_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
    message: varchar('message', { length: 200 }),
    status: requestStatusEnum('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('contact_requests_to_user_idx').on(table.toUserId, table.status)],
);

export const blockedUsers = pgTable(
  'blocked_users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('blocked_users_owner_blocked_key').on(table.ownerId, table.blockedId)],
);

export const calls = pgTable(
  'calls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    callerId: uuid('caller_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    calleeId: uuid('callee_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    status: callStatusEnum('status').notNull().default('ringing'),
    direction: varchar('direction', { length: 16 }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    connectedAt: timestamp('connected_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    endReason: callEndReasonEnum('end_reason'),
    peerFingerprint: varchar('peer_fingerprint', { length: 64 }),
    identityVerified: boolean('identity_verified').notNull().default(false),
  },
  (table) => [
    index('calls_caller_id_idx').on(table.callerId, table.startedAt),
    index('calls_callee_id_idx').on(table.calleeId, table.startedAt),
  ],
);

export const callEvents = pgTable(
  'call_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    callId: uuid('call_id').notNull().references(() => calls.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 32 }).notNull(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb('payload'),
  },
  (table) => [index('call_events_call_id_idx').on(table.callId, table.at)],
);

export const mediaObjects = pgTable(
  'encrypted_media_objects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    byteLength: integer('byte_length').notNull(),
    checksumSha256: varchar('checksum_sha256', { length: 64 }).notNull(),
    storageKey: text('storage_key').notNull(),
    status: varchar('status', { length: 16 }).notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('media_objects_owner_key_idx').on(table.ownerId, table.storageKey),
    index('media_objects_status_idx').on(table.status, table.expiresAt),
  ],
);

export const messages = pgTable(
  'voice_messages',
  {
    id: uuid('id').primaryKey(),
    kind: messageKindEnum('kind').notNull(),
    senderId: uuid('sender_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    recipientId: uuid('recipient_id').references(() => users.id, { onDelete: 'cascade' }),
    roomId: uuid('room_id'),
    replyToId: uuid('reply_to_id'),
    objectId: uuid('object_id').notNull().references(() => mediaObjects.id, { onDelete: 'restrict' }),
    durationMs: integer('duration_ms').notNull(),
    waveform: jsonb('waveform').notNull(),
    playOnce: boolean('play_once').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    readAt: timestamp('read_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    /** Room pin (migration 0001); null = not pinned. */
    pinnedAt: timestamp('pinned_at', { withTimezone: true }),
    pinnedBy: uuid('pinned_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('messages_recipient_idx').on(table.recipientId, table.createdAt),
    index('messages_sender_idx').on(table.senderId, table.createdAt),
    index('messages_room_idx').on(table.roomId, table.createdAt),
    index('messages_expires_idx').on(table.expiresAt),
    index('messages_kind_idx').on(table.kind),
  ],
);

export const messageReceipts = pgTable(
  'message_receipts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: uuid('message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: receiptTypeEnum('type').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('message_receipts_dedupe_idx').on(table.messageId, table.userId, table.type),
  ],
);

export const messageReactions = pgTable(
  'message_reactions',
  {
    messageId: uuid('message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    emoji: varchar('emoji', { length: 8 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.messageId, table.userId, table.emoji] })],
);

export const capsules = pgTable(
  'capsules',
  {
    id: uuid('id').primaryKey(),
    senderId: uuid('sender_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    recipientId: uuid('recipient_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    objectId: uuid('object_id').notNull().references(() => mediaObjects.id, { onDelete: 'restrict' }),
    deliverAt: timestamp('deliver_at', { withTimezone: true }).notNull(),
    timezone: varchar('timezone', { length: 64 }).notNull().default('UTC'),
    status: capsuleStatusEnum('status').notNull().default('scheduled'),
    durationMs: integer('duration_ms').notNull(),
    waveform: jsonb('waveform').notNull(),
    note: varchar('note', { length: 120 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('capsules_deliver_idx').on(table.deliverAt, table.status)],
);

export const waves = pgTable(
  'wave_statuses',
  {
    id: uuid('id').primaryKey(),
    authorId: uuid('author_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    objectId: uuid('object_id').notNull().references(() => mediaObjects.id, { onDelete: 'restrict' }),
    caption: varchar('caption', { length: 120 }),
    durationMs: integer('duration_ms').notNull(),
    waveform: jsonb('waveform').notNull(),
    status: waveStatusEnum('status').notNull().default('active'),
    viewCount: integer('view_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (table) => [index('wave_author_idx').on(table.authorId, table.expiresAt)],
);

export const waveRecipients = pgTable(
  'wave_recipients',
  {
    waveId: uuid('wave_id').notNull().references(() => waves.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    viewedAt: timestamp('viewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.waveId, table.userId] })],
);

export const waveReactions = pgTable(
  'wave_reactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    waveId: uuid('wave_id').notNull().references(() => waves.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    emoji: varchar('emoji', { length: 8 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('wave_reactions_unique_idx').on(table.waveId, table.userId, table.emoji)],
);

export const rooms = pgTable(
  'rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 64 }).notNull(),
    avatarUrl: text('avatar_url'),
    ownerId: uuid('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    maxMembers: integer('max_members').notNull().default(8),
    encryptionReady: boolean('encryption_ready').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
);

export const roomMembers = pgTable(
  'room_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roomId: uuid('room_id').notNull().references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 8 }).notNull().default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('room_members_unique_idx').on(table.roomId, table.userId)],
);

export const notificationDevices = pgTable(
  'notification_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    deviceId: varchar('device_id', { length: 128 }).notNull(),
    token: text('token').notNull(),
    platform: varchar('platform', { length: 16 }).notNull().default('android'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('notification_devices_token_idx').on(table.token)],
);

export const abuseReports = pgTable(
  'abuse_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reporterId: uuid('reporter_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    reportedId: uuid('reported_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    reason: varchar('reason', { length: 32 }).notNull(),
    details: varchar('details', { length: 500 }),
    status: varchar('status', { length: 16 }).notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
);

export const schema = {
  users,
  identities,
  devices,
  deviceSessions,
  preKeys,
  privacySettings,
  contacts,
  contactRequests,
  blockedUsers,
  calls,
  callEvents,
  mediaObjects,
  messages,
  messageReceipts,
  messageReactions,
  capsules,
  waves,
  waveRecipients,
  waveReactions,
  rooms,
  roomMembers,
  notificationDevices,
  abuseReports,
};