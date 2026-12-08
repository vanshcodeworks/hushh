import { z } from 'zod';
import {
  ContactRequestCreateSchema,
  ContactRequestSchema,
  ContactSchema,
  ContactUpdateSchema,
  VerifyContactSchema,
  type Contact,
  type ContactRequest,
  type ContactRequestCreate,
  type ContactUpdate,
  type VerifyContact,
} from '@hushh/contracts';
import { apiRequest } from './api-client';

const z_uuid = z.object({ requestId: z.string().uuid() });

export async function listContacts(): Promise<Contact[]> {
  return apiRequest({ method: 'GET', path: '/contacts', schema: z.array(ContactSchema) });
}

export async function requestContact(request: ContactRequestCreate): Promise<ContactRequest> {
  const body = ContactRequestCreateSchema.parse(request);
  return apiRequest({ method: 'POST', path: '/contacts/request', body, schema: ContactRequestSchema });
}

export async function acceptContact(requestId: string): Promise<Contact> {
  return apiRequest({ method: 'POST', path: '/contacts/accept', body: z_uuid.parse({ requestId }), schema: ContactSchema });
}

export async function rejectContact(requestId: string): Promise<void> {
  await apiRequest({ method: 'POST', path: '/contacts/reject', body: z_uuid.parse({ requestId }) });
}

export async function updateContact(id: string, update: ContactUpdate): Promise<Contact> {
  const body = ContactUpdateSchema.parse(update);
  return apiRequest({ method: 'PATCH', path: `/contacts/${id}`, body, schema: ContactSchema });
}

export async function deleteContact(id: string): Promise<void> {
  await apiRequest({ method: 'DELETE', path: `/contacts/${id}` });
}

/**
 * Block/unblock by the peer's user id (not the contact-row id used by
 * updateContact). The API returns an ack ({ blocked: true }), not a Contact —
 * blocking deletes the contact row — so no response schema is parsed.
 */
export async function setBlocked(id: string, blocked: boolean): Promise<void> {
  await apiRequest({ method: 'POST', path: `/contacts/${id}/${blocked ? 'block' : 'unblock'}` });
}

export async function verifyContact(id: string, verification: VerifyContact): Promise<{ verified: boolean; fingerprint: string }> {
  const body = VerifyContactSchema.parse(verification);
  return apiRequest({
    method: 'POST',
    path: `/contacts/${id}/verify`,
    body,
    // The API reports a mismatch as { verified: false, fingerprint: <current> };
    // a literal-true schema turned that honest answer into a validation error.
    schema: z.object({ verified: z.boolean(), fingerprint: z.string() }),
  });
}
