// Verify the configured S3-compatible bucket is reachable and correct.
// Reads credentials from the environment, never from source.
import { HeadBucketCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';

const endpoint = process.env.R2_ENDPOINT;
const bucket = process.env.R2_BUCKET;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;

if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
  console.error('R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are required.');
  process.exit(2);
}

const regions = ['us-west-004', 'us-west-002', 'us-central-005', 'eu-central-003'];

for (const region of regions) {
  const url = `https://s3.${region}.backblazeb2.com`;
  const client = new S3Client({
    region: 'auto',
    endpoint: url,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log(`OK  ${url}  bucket "${bucket}" reachable`);
    const listed = await client.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 5 }));
    console.log(`    existing objects: ${listed.Contents?.length ?? 0}`);
    process.exit(0);
  } catch (error) {
    console.log(`ERR ${url}  ${error?.Code ?? error?.name ?? 'unknown'}`);
  }
}
console.error('no region worked — check the key, bucket name and region.');
process.exit(1);