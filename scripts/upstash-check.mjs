// Compare the supplied token against the one already stored in .env.
const url = process.env.UPSTASH_REDIS_REST_URL ?? 'https://enough-skink-225875.upstash.io';

const candidates = {
  supplied: 'gQAAAAAAA3JTAAIgcDIwY2MwNjgwYjlkYjY0M2QwOGJkNWIyZDk0NWI4NmNlNA',
  fromEnv: process.env.UPSTASH_REDIS_REST_TOKEN ?? '',
};

for (const [name, token] of Object.entries(candidates)) {
  if (!token) {
    console.log(`${name}: (empty)`);
    continue;
  }
  try {
    const response = await fetch(`${url}/ping`, { headers: { Authorization: `Bearer ${token}` } });
    const body = response.status === 200 ? await response.text() : '';
    console.log(`${name} (len=${token.length}): ${response.status} ${body}`);
  } catch (error) {
    console.log(`${name}: error ${error.message}`);
  }
}