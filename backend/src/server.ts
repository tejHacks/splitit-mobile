import { makeTokens } from './auth.ts';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { connectPglite, connectPostgres } from './db.ts';
import { mockPayments, paystack } from './paystack.ts';

const config = loadConfig();
const db = config.databaseUrl
  ? await connectPostgres(config.databaseUrl)
  : await connectPglite(new URL('../data', import.meta.url).pathname);
const payments = config.paystackSecretKey ? paystack(config.paystackSecretKey) : mockPayments(config.publicUrl);
const log = (msg: string, extra?: Record<string, unknown>) => console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));

const app = createApp({ config, db, payments, log }, makeTokens(config.jwtSecret));
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`SplitIt API on ${config.publicUrl} · database: ${config.databaseUrl ? 'postgres' : 'embedded'} · payments: ${payments.live ? 'Paystack' : 'MOCK (no real money)'}`);
});

const stop = () => server.close(() => void db.close().then(() => process.exit(0)));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
