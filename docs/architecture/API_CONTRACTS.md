# API Contracts

The authoritative definitions are the Zod schemas in `packages/contracts/src`.
All REST paths are prefixed with `/v1`. All bodies are JSON and validated with Zod before use.
Errors use `ApiErrorSchema`: `{ error: { code, message, requestId, details? } }`.
Authentication: `Authorization: Bearer <accessToken>` except on auth endpoints.
Every request has a `X-Request-Id` echoed in the response.

## Routes

### Auth
| Method | Path | Body → Response |
|---|---|---|
| POST | `/auth/register` | `RegisterRequest` → `AuthResponse` |
| POST | `/auth/login` | `LoginRequest` → `AuthResponse` |
| POST | `/auth/refresh` | `RefreshRequest` → `TokenPair` |
| POST | `/auth/logout` | — → 204 |
| POST | `/auth/verify` | `VerifyRequest` → `{ verified: true }` |

### Users & contacts
| Method | Path | Body → Response |
|---|---|---|
| GET/PATCH | `/users/me` | `UpdateUserRequest` → `UserSelf` |
| DELETE | `/users/me` | confirmation → 204 |
| GET | `/contacts` | `Contact[]` |
| POST | `/contacts/request` | `ContactRequestCreate` → `ContactRequest` |
| POST | `/contacts/accept` | `{ requestId }` → `Contact` |
| POST | `/contacts/reject` | `{ requestId }` → 204 |
| PATCH | `/contacts/:id` | `ContactUpdate` → `Contact` |
| DELETE | `/contacts/:id` | — → 204 |
| POST | `/contacts/:id/block` \| `/unblock` | — → `Contact` |
| POST | `/contacts/:id/verify` | `VerifyContact` → `{ verified: true, fingerprint }` |

### Devices
| Method | Path | Body → Response |
|---|---|---|
| POST | `/devices/register` | `DeviceRegistration` → `Device` |
| GET | `/devices` | `Device[]` |
| GET | `/devices/prekeys/:userId` | `PreKeyBundleResponse` (contacts only) |
| POST | `/devices/:id/revoke` | `RevokeDeviceRequest` → 204 |

### Drops / messages
| Method | Path | Body → Response |
|---|---|---|
| POST | `/drops` | `CreateMessageRequest` → `Message` (idempotent by body.id) |
| GET | `/drops` | `ListMessagesQuery` → `{ items: Message[], nextCursor? }` |
| GET | `/drops/:id` | `Message` |
| POST | `/drops/:id/receipt` | `ReceiptRequest` → 204 |
| POST | `/drops/:id/reaction` | `ReactionRequest` → `Message` |
| DELETE | `/drops/:id` | — → 204 |

### Media
| Method | Path | Body → Response |
|---|---|---|
| POST | `/media/upload-url` | `MediaUploadRequest` → `MediaUploadResponse` |
| POST | `/media/complete` | `MediaCompleteRequest` → `{ objectId, checksumSha256 }` |
| GET | `/media/:id/download-url` | `MediaDownloadResponse` (sender/recipient/member only) |

### Calls
| Method | Path | Body → Response |
|---|---|---|
| POST | `/calls` | `StartCallRequest` → `Call` |
| POST | `/calls/:id/accept` | `CallAnswerRequest` → `Call` |
| POST | `/calls/:id/reject` | `CallEndRequest` → `Call` |
| POST | `/calls/:id/end` | `CallEndRequest` → `Call` |
| GET | `/calls/history` | `Call[]` |

### Capsules / Wave / Rooms / Push
- `POST/GET/PATCH/DELETE /v1/capsules...` — `CreateCapsuleRequest`, `UpdateCapsuleRequest`, `Capsule`.
- `POST/GET/DELETE /v1/wave...`, `POST /v1/wave/:id/react`.
- `POST/GET /v1/rooms`, `POST /v1/rooms/:id/invite|join|leave`.
- `POST /v1/notifications/devices`, `DELETE /v1/notifications/devices/:id`.
- `GET /health`, `GET /ready`.

## Authorization rules

- Contacts: only accepted, non-blocked relationships can read message metadata, prekeys, capsules, waves, or join rooms.
- Media: sender, intended recipient, or room member only. Download URLs expire in ≤ 5 minutes.
- Device revocation: every device session is re-checked on each authenticated request; revoked devices get 401 on next request.
- Message objects are deleted by the expiry job along with metadata where retention policy allows.
