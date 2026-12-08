import { z } from 'zod';
import {
  CreateMessageRequestSchema,
  ListMessagesQuerySchema,
  MessageSchema,
  PinMessageRequestSchema,
  ReactionRequestSchema,
  ReceiptRequestSchema,
  type CreateMessageRequest,
  type ListMessagesQuery,
  type Message,
  type ReactionRequest,
  type ReceiptRequest,
} from '@hushh/contracts';
import { apiRequest } from './api-client';

const MessagePageSchema = z.object({ items: z.array(MessageSchema), nextCursor: z.string().optional() });
export type MessagePage = z.infer<typeof MessagePageSchema>;

export async function createMessage(request: CreateMessageRequest): Promise<Message> {
  const body = CreateMessageRequestSchema.parse(request);
  return apiRequest({ method: 'POST', path: '/drops', body, schema: MessageSchema });
}

export async function listMessages(query: Partial<ListMessagesQuery> = {}): Promise<MessagePage> {
  const parsed = ListMessagesQuerySchema.parse(query);
  return apiRequest({
    method: 'GET',
    path: '/drops',
    query: {
      cursor: parsed.cursor,
      limit: parsed.limit,
      kind: parsed.kind,
      senderId: parsed.senderId,
      roomId: parsed.roomId,
      since: parsed.since,
      unreadOnly: parsed.unreadOnly ? 'true' : undefined,
    },
    schema: MessagePageSchema,
  });
}

export async function getMessage(id: string): Promise<Message> {
  return apiRequest({ method: 'GET', path: `/drops/${id}`, schema: MessageSchema });
}

export async function sendReceipt(id: string, receipt: ReceiptRequest): Promise<void> {
  const body = ReceiptRequestSchema.parse(receipt);
  await apiRequest({ method: 'POST', path: `/drops/${id}/receipt`, body });
}

/** Pin/unpin a room Drop (server rejects non-room Drops and non-members). */
export async function pinMessage(id: string, pinned: boolean): Promise<Message> {
  const body = PinMessageRequestSchema.parse({ pinned });
  return apiRequest({ method: 'POST', path: `/drops/${id}/pin`, body, schema: MessageSchema });
}

export async function reactToMessage(id: string, reaction: ReactionRequest): Promise<Message> {
  const body = ReactionRequestSchema.parse(reaction);
  return apiRequest({ method: 'POST', path: `/drops/${id}/reaction`, body, schema: MessageSchema });
}

export async function deleteMessage(id: string): Promise<void> {
  await apiRequest({ method: 'DELETE', path: `/drops/${id}` });
}
