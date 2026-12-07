import { readFileSync, writeFileSync } from 'node:fs';
const p = 'apps/api/tests/security.test.ts';
let t = readFileSync(p, 'utf8');
t = t.split("payload: { fingerprint: 'a'.repeat(64) }").join('payload: { username: other }');
t = t.split(
  "async function makeContacts(app: App['app'], a: Awaited<ReturnType<typeof registerUser>>, b: Awaited<ReturnType<typeof registerUser>>, fingerprint: string)",
).join(
  "async function makeContacts(app: App['app'], a: Awaited<ReturnType<typeof registerUser>>, b: Awaited<ReturnType<typeof registerUser>>, other: string)",
);
t = t.split("await makeContacts(app, a, b, 'a'.repeat(64));").join('await makeContacts(app, a, b, "receiver");');
t = t.split('await makeContacts(app, a, b, fingerprint);').join('await makeContacts(app, a, b, other);');
writeFileSync(p, t);
console.log('patched');