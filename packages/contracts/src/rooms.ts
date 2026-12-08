import { z } from 'zod';
import { displayName, id, isoDate } from './common.js';

export const MAX_ROOM_MEMBERS = 8;

export const RoomSchema = z.object({
  id,
  name: displayName,
  avatarUrl: z.string().nullable(),
  ownerId: id,
  memberCount: z.number().int(),
  maxMembers: z.number().int(),
  createdAt: isoDate,
  /** Group E2EE is gated until the reviewed group key architecture is enabled. */
  encryptionReady: z.boolean(),
});
export type Room = z.infer<typeof RoomSchema>;

export const CreateRoomRequestSchema = z.object({
  id: id.optional(),
  name: displayName,
  avatarUrl: z.string().url().nullable().optional(),
  memberIds: z.array(id).max(MAX_ROOM_MEMBERS - 1).default([]),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

export const RoomInviteRequestSchema = z.object({ userId: id });
export type RoomInviteRequest = z.infer<typeof RoomInviteRequestSchema>;

export const RoomMemberSchema = z.object({
  roomId: id,
  userId: id,
  username: z.string(),
  displayName: z.string(),
  role: z.enum(['owner', 'member']),
  joinedAt: isoDate,
  identityFingerprint: z.string(),
  verified: z.boolean(),
});
export type RoomMember = z.infer<typeof RoomMemberSchema>;
