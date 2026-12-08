infra/storage
============

Object-storage configuration for HUSSH encrypted media (Drops, Pings, Capsules,
Wave, voicemail). The bucket holds **ciphertext only** — audio is encrypted on
the device before upload.

## Why CORS is required

Uploads and downloads use **presigned URLs fetched directly from the app** to the
bucket (`S3MediaStore.presignUpload` / `presignDownload` in
`apps/api/src/lib/storage.ts`). The API never proxies the bytes. A bucket with no
CORS rules will refuse those requests from any browser-based origin.

The React Native app uses the platform networking stack, which does not enforce
CORS, so this matters mainly for Expo web builds and for any future web client —
but set it regardless; it costs nothing and removes a whole class of confusion.

## Rules needed

| Rule | Value |
|---|---|
| Allowed origins | your exact client origins (`http://localhost:8081`, `https://app.example.com`) |
| Allowed methods | `GET`, `PUT`, `HEAD`, `POST` |
| Allowed headers | `content-type`, `content-length`, `x-amz-*`, `x-amz-meta-*` |
| Exposed headers | `etag`, `x-amz-*` |
| Max age | `3600` |

Do **not** use `AllowedOrigins: ["*"]` in production: combined with a presigned
URL it lets any site replay the signature until it expires.

## Apply

```bash
node --env-file=.env scripts/storage-set-cors.mjs
node --env-file=.env scripts/storage-get-cors.mjs
```

Both scripts read credentials from the environment only.

## Notes for Backblaze B2

- Set `R2_ENDPOINT=https://s3.<region>.backblazeb2.com` where `<region>` is your
  bucket's region (for example `us-west-004`), not necessarily the same as your
  account id.
- B2 S3 compatibility covers `PutBucketCors` and `GetBucketCors`, so the scripts
  above work unchanged.