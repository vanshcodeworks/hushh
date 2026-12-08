// End-to-end encrypted-media check against the configured S3-compatible bucket.
// Verifies presigned PUT (what the app uses), presigned GET (authorized download)
// and byte-exact retrieval. Ciphertext only — never plaintext audio.
import { createHash } from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { PutObjectCommand as Put, GetObjectCommand as Get } from '@aws-sdk/client-s3';
import * as presigner from '@aws-sdk/s3-request-presigner';

const endpoint = process.env.R2_ENDPOINT;
const bucket = process.env.R2_BUCKET;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;

const client = new S3Client({
  region: 'auto',
  endpoint,
  credentials: { accessKeyId, secretAccessKey },
  forcePathStyle: true,
});

// Simulated ciphertext: an encrypted voice Drop. High entropy, but only bytes.
const ciphertext = createHash('sha512').update('hushh-drop').digest();
const key = `drops/test/${Date.now()}-probe.bin`;

console.log(`endpoint ${endpoint} / bucket ${bucket}`);
await client.send(new HeadBucketCommand({ Bucket: bucket }));
console.log('HEAD bucket: ok');

const putUrl = await presigner.getSignedUrl(
  client,
  new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: 'application/octet-stream' }),
  { expiresIn: 900 },
);

const putResponse = await fetch(putUrl, {
  method: 'PUT',
  headers: { 'content-type': 'application/octet-stream' },
  body: ciphertext,
});
console.log(`presigned PUT: ${putResponse.status}`);
if (!putResponse.ok) {
  console.error(await putResponse.text());
  process.exit(1);
}

const checksum = createHash('sha256').update(ciphertext).digest('base64');

const getUrl = await presigner.getSignedUrl(
  client,
  new GetObjectCommand({ Bucket: bucket, Key: key }),
  { expiresIn: 300 },
);
const getResponse = await fetch(getUrl);
console.log(`presigned GET: ${getResponse.status}`);
const roundTrip = Buffer.from(await getResponse.arrayBuffer());
console.log(`byte-exact: ${roundTrip.equals(ciphertext) ? 'yes' : 'NO'}`);
console.log(`round-trip sha256: ${createHash('sha256').update(roundTrip).digest('base64')}`);
console.log(`local    sha256: ${checksum}`);

await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
console.log('cleanup: probe deleted');