import { z } from 'zod';
import {
  CreateRoomRequestSchema,
  RoomInviteRequestSchema,
  RoomMemberSchema,
  RoomSchema,
  type CreateRoomRequest,
  type Room,
  type RoomMember,
} from '@hushh/contracts';
import { apiRequest } from './api-client';

export async function listRooms(): Promise<Room[]> {
  return apiRequest({ method: 'GET', path: '/rooms', schema: z.array(RoomSchema) });
}

export async function getRoom(id: string): Promise<Room> {
  return apiRequest({ method: 'GET', path: `/rooms/${id}`, schema: RoomSchema });
}

export async function createRoom(request: CreateRoomRequest): Promise<Room> {
  const body = CreateRoomRequestSchema.parse(request);
  return apiRequest({ method: 'POST', path: '/rooms', body, schema: RoomSchema });
}

export async function listRoomMembers(id: string): Promise<RoomMember[]> {
  return apiRequest({ method: 'GET', path: `/rooms/${id}/members`, schema: z.array(RoomMemberSchema) });
}

export async function inviteToRoom(id: string, userId: string): Promise<void> {
  await apiRequest({ method: 'POST', path: `/rooms/${id}/invite`, body: RoomInviteRequestSchema.parse({ userId }) });
}

export async function joinRoom(id: string): Promise<void> {
  await apiRequest({ method: 'POST', path: `/rooms/${id}/join` });
}

export async function leaveRoom(id: string): Promise<void> {
  await apiRequest({ method: 'POST', path: `/rooms/${id}/leave` });
}
