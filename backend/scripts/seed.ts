// Demo data for a local API in mock-payments mode: npm run seed
// Sign in as ada@splitit.test / marketday2026. Every demo account's transaction PIN is 4826.
const API = process.env.API_URL ?? 'http://localhost:4000';
const PIN = '4826';

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(API + path, {
    method,
    redirect: 'manual',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (res.status >= 400) throw new Error(`${method} ${path}: ${json?.error ?? res.status}`);
  return json;
}

async function account(fullName: string, email: string, phone: string) {
  let session;
  try {
    session = await call('POST', '/auth/signup', { fullName, email, phone, password: 'marketday2026' });
  } catch {
    session = await call('POST', '/auth/login', { identifier: email, password: 'marketday2026' });
  }
  await call('PUT', '/me/pin', { password: 'marketday2026', pin: PIN }, session.token);
  return session;
}

async function fund(token: string, naira: number) {
  const t = await call('POST', '/wallet/topups', { amountKobo: naira * 100 }, token);
  await fetch(t.authorizationUrl, { method: 'POST', redirect: 'manual' }); // the fake checkout's Pay button
  await call('POST', `/wallet/topups/${t.reference}/confirm`, undefined, token);
}

const health = await call('GET', '/health');
if (health.payments !== 'mock') throw new Error('Refusing to seed: this API is using real Paystack.');

const ada = await account('Ada Okafor', 'ada@splitit.test', '08030000001');
const chioma = await account('Chioma Eze', 'chioma@splitit.test', '08030000002');
const kemi = await account('Kemi Adebayo', 'kemi@splitit.test', '08030000003');
const tunde = await account('Tunde Bello', 'tunde@splitit.test', '08030000004');

await fund(ada.token, 50_000);
await fund(chioma.token, 40_000);
await fund(kemi.token, 25_000);
await fund(tunde.token, 20_000);

// Ada organised a palm oil run last week; it's done.
const oil = await call('POST', '/baskets', {
  title: 'Palm oil, 25 litres',
  totalKobo: 3_600_000,
  items: [],
  shares: [
    { label: 'Ada', tag: ada.user.tag, amountKobo: 1_200_000 },
    { label: 'Kemi', tag: kemi.user.tag, amountKobo: 1_200_000 },
    { label: 'Tunde', tag: tunde.user.tag, amountKobo: 1_200_000 },
  ],
}, ada.token);
for (const [who, label] of [[ada, 'Ada'], [kemi, 'Kemi'], [tunde, 'Tunde']] as const) {
  const s = oil.shares.find((x: { label: string }) => x.label === label);
  await call('POST', `/baskets/${oil.id}/shares/${s.id}/pay`, { pin: PIN }, who.token);
}
await call('POST', `/baskets/${oil.id}/release`, undefined, ada.token);

// Chioma's December bulk buy: Chioma paid, Ada still owes, one share not taken yet.
const rice = await call('POST', '/baskets', {
  title: 'December rice + oil',
  totalKobo: 9_000_000,
  items: [
    { name: '50kg Mama Gold rice', amountKobo: 7_500_000 },
    { name: '5L King’s oil', amountKobo: 1_500_000 },
  ],
  shares: [
    { label: 'Chioma', tag: chioma.user.tag, amountKobo: 3_000_000 },
    { label: 'Ada', tag: ada.user.tag, amountKobo: 3_000_000 },
    { label: 'Bayo', amountKobo: 3_000_000 },
  ],
}, chioma.token);
await call('POST', `/baskets/${rice.id}/shares/${rice.shares[0].id}/pay`, { pin: PIN }, chioma.token);

// Ada's own market run, collecting now.
const mile12 = await call('POST', '/baskets', {
  title: 'Mile 12: tomatoes & pepper',
  totalKobo: 2_400_000,
  items: [
    { name: 'Basket of tomatoes', amountKobo: 1_650_000 },
    { name: 'Bag of tatashe', amountKobo: 750_000 },
  ],
  shares: [
    { label: 'Ada', tag: ada.user.tag, amountKobo: 800_000 },
    { label: 'Kemi', tag: kemi.user.tag, amountKobo: 800_000 },
    { label: 'Tunde', tag: tunde.user.tag, amountKobo: 800_000 },
  ],
}, ada.token);
await call('POST', `/baskets/${mile12.id}/shares/${mile12.shares[1].id}/pay`, { pin: PIN }, kemi.token);
await call('POST', `/baskets/${mile12.id}/shares/${mile12.shares[0].id}/pay`, { pin: PIN }, ada.token);

console.log(`Seeded. Sign in as ada@splitit.test / marketday2026 (${ada.user.tag}).`);
console.log(`Codes: ${rice.code} (Chioma's rice), ${mile12.code} (Ada's Mile 12), ${oil.code} (done)`);
