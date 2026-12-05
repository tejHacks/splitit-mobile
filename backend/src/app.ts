import cors from 'cors';
import express, { type ErrorRequestHandler, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { z, ZodError } from 'zod';
import { requireAuth, userId, type Tokens } from './auth.ts';
import type { Deps } from './deps.ts';
import { HttpError, notFound } from './errors.ts';
import { topupQuote, transferFee } from './money.ts';
import { mockPayments } from './paystack.ts';
import * as baskets from './services/baskets.ts';
import * as users from './services/users.ts';
import * as wallet from './services/wallet.ts';

const kobo = z.number().int().positive();

const schemas = {
  signup: z.object({
    fullName: z.string().trim().min(2, 'Enter your full name').max(80),
    email: z.email('Enter a valid email').max(120),
    phone: z.string().min(7).max(20),
    password: z.string().min(8, 'Use at least 8 characters').max(200),
  }),
  login: z.object({ identifier: z.string().min(3).max(120), password: z.string().min(1).max(200) }),
  topup: z.object({ amountKobo: kobo }),
  resolve: z.object({ bankCode: z.string().min(2).max(10), accountNumber: z.string().regex(/^\d{10}$/, 'Account numbers are 10 digits') }),
  withdraw: z.object({ amountKobo: kobo, bankCode: z.string().min(2).max(10), accountNumber: z.string().regex(/^\d{10}$/) }),
  basket: z.object({
    title: z.string().trim().min(2, 'Name the basket').max(80),
    totalKobo: kobo,
    items: z.array(z.object({ name: z.string().trim().min(1).max(60), amountKobo: kobo })).max(50).default([]),
    shares: z
      .array(z.object({ label: z.string().trim().min(1).max(40), tag: z.string().max(40).optional(), amountKobo: kobo }))
      .min(1, 'Add at least one person')
      .max(50),
  }),
};

const param = (req: Request, name: string) => String(req.params[name]);

export function createApp(deps: Deps, tokens: Tokens, opts: { authLimit?: number } = {}) {
  const app = express();
  const auth = requireAuth(tokens);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors());

  // Paystack webhook: needs the raw bytes to check the signature, so it comes before express.json().
  app.post('/webhooks/paystack', express.raw({ type: '*/*', limit: '200kb' }), async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!deps.payments.verifyWebhook(raw, req.header('x-paystack-signature'))) {
      res.status(401).json({ error: 'Bad signature' });
      return;
    }
    const event = JSON.parse(raw.toString('utf8')) as { event: string; data: { reference: string; status: string; amount: number; currency: string } };
    const { reference } = event.data ?? {};
    if (event.event === 'charge.success' && reference?.startsWith('tp_')) {
      await wallet.completeTopup(deps, reference, { status: 'success', amountKobo: event.data.amount, currency: event.data.currency });
    } else if (event.event === 'transfer.success' && reference) {
      await wallet.settleWithdrawal(deps, reference, 'success');
    } else if ((event.event === 'transfer.failed' || event.event === 'transfer.reversed') && reference) {
      await wallet.settleWithdrawal(deps, reference, event.event === 'transfer.failed' ? 'failed' : 'reversed');
    }
    res.json({ received: true });
  });

  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, payments: deps.payments.live ? 'paystack' : 'mock' });
  });

  // ---- Accounts ----
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: opts.authLimit ?? 20, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many attempts. Wait a few minutes.' } });

  app.post('/auth/signup', authLimiter, async (req, res) => {
    const user = await users.signup(deps.db, schemas.signup.parse(req.body));
    res.status(201).json({ user, token: await tokens.sign(user.id) });
  });

  app.post('/auth/login', authLimiter, async (req, res) => {
    const { identifier, password } = schemas.login.parse(req.body);
    const user = await users.login(deps.db, identifier, password);
    res.json({ user, token: await tokens.sign(user.id) });
  });

  app.get('/me', auth, async (_req, res) => {
    res.json(await users.me(deps.db, userId(res)));
  });

  app.get('/users/:tag', auth, async (req, res) => {
    res.json(await users.findByTag(deps.db, param(req, 'tag')));
  });

  // ---- Wallet ----
  app.get('/wallet', auth, async (_req, res) => {
    res.json(await wallet.walletView(deps.db, userId(res)));
  });

  app.get('/wallet/quote', auth, (req, res) => {
    const amountKobo = kobo.parse(Number(req.query.amountKobo));
    res.json({ topup: topupQuote(amountKobo), withdrawalFeeKobo: transferFee(amountKobo) });
  });

  app.post('/wallet/topups', auth, async (req, res) => {
    res.status(201).json(await wallet.startTopup(deps, userId(res), schemas.topup.parse(req.body).amountKobo));
  });

  app.post('/wallet/topups/:reference/confirm', auth, async (req, res) => {
    res.json(await wallet.confirmTopup(deps, userId(res), param(req, 'reference')));
  });

  app.get('/banks', auth, async (_req, res) => {
    res.json(await deps.payments.listBanks());
  });

  app.post('/banks/resolve', auth, async (req, res) => {
    const { bankCode, accountNumber } = schemas.resolve.parse(req.body);
    res.json(await wallet.resolveBankAccount(deps, bankCode, accountNumber));
  });

  app.post('/wallet/withdrawals', auth, async (req, res) => {
    res.status(201).json(await wallet.withdraw(deps, userId(res), schemas.withdraw.parse(req.body)));
  });

  // ---- Baskets ----
  app.post('/baskets', auth, async (req, res) => {
    res.status(201).json(await baskets.createBasket(deps.db, userId(res), schemas.basket.parse(req.body)));
  });
  app.get('/baskets', auth, async (_req, res) => {
    res.json(await baskets.listBaskets(deps.db, userId(res)));
  });
  app.get('/baskets/code/:code', auth, async (req, res) => {
    res.json(await baskets.findByCode(deps.db, param(req, 'code'), userId(res)));
  });
  app.get('/baskets/:id', auth, async (req, res) => {
    res.json(await baskets.basketView(deps.db, param(req, 'id'), userId(res)));
  });
  app.post('/baskets/:id/shares/:shareId/claim', auth, async (req, res) => {
    res.json(await baskets.claimShare(deps.db, userId(res), param(req, 'id'), param(req, 'shareId')));
  });
  app.post('/baskets/:id/shares/:shareId/pay', auth, async (req, res) => {
    res.json(await baskets.payShare(deps.db, userId(res), param(req, 'id'), param(req, 'shareId')));
  });
  app.post('/baskets/:id/shares/:shareId/cash', auth, async (req, res) => {
    res.json(await baskets.markCash(deps.db, userId(res), param(req, 'id'), param(req, 'shareId')));
  });
  app.post('/baskets/:id/release', auth, async (req, res) => {
    res.json(await baskets.releaseBasket(deps.db, userId(res), param(req, 'id')));
  });
  app.post('/baskets/:id/cancel', auth, async (req, res) => {
    res.json(await baskets.cancelBasket(deps.db, userId(res), param(req, 'id')));
  });

  // ---- Back to the app after checkout ----
  // Paystack redirects the in-app browser here; we bounce to splitit://wallet?reference=…
  // which closes the browser. The app then asks /confirm, so nothing here is trusted.
  app.get('/paystack/callback', (req, res) => {
    const reference = String(req.query.reference ?? req.query.trxref ?? '').replace(/[^a-z0-9_-]/gi, '');
    res.redirect(302, `${deps.config.appReturnUrl}?reference=${reference}`);
  });

  // ---- Fake checkout, only when there are no Paystack keys ----
  if (!deps.payments.live) {
    const mock = deps.payments as ReturnType<typeof mockPayments>;
    app.get('/dev/checkout/:reference', async (req, res) => {
      const [t] = await deps.db.query<{ amount_kobo: number; fee_kobo: number }>(
        `SELECT amount_kobo, fee_kobo FROM topups WHERE reference = $1 AND status = 'pending'`,
        [param(req, 'reference')],
      );
      if (!t) throw notFound('No pending top-up with that reference.');
      const total = ((t.amount_kobo + t.fee_kobo) / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'");
      res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test checkout</title>
<body style="font-family:system-ui;background:#f4f4f0;display:grid;place-items:center;min-height:100vh;margin:0">
<form method="post" style="background:#fff;padding:28px;border-radius:20px;width:min(340px,86vw);box-shadow:0 8px 30px #0001">
<p style="margin:0;color:#b45309;font-size:13px;font-weight:600">TEST MODE · no real money</p>
<h1 style="margin:8px 0 4px;font-size:30px">₦${total}</h1>
<p style="margin:0 0 22px;color:#666">Add money to SplitIt</p>
<button style="width:100%;padding:15px;border:0;border-radius:12px;background:#0b5d46;color:#fff;font-size:16px;font-weight:600">Pay ₦${total}</button>
</form></body>`);
    });
    app.post('/dev/checkout/:reference', async (req, res) => {
      const reference = param(req, 'reference');
      const [t] = await deps.db.query<{ amount_kobo: number; fee_kobo: number }>('SELECT amount_kobo, fee_kobo FROM topups WHERE reference = $1', [reference]);
      if (!t) throw notFound('No top-up with that reference.');
      mock.markPaid(reference, t.amount_kobo + t.fee_kobo);
      res.redirect(303, `/paystack/callback?reference=${reference}`);
    });
  }

  app.use((_req, _res, next) => next(notFound('Not found')));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: err.issues[0]?.message ?? 'Check your input' });
    } else if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
    } else if ((err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON' });
    } else {
      deps.log('unhandled error', { error: String((err as Error)?.stack ?? err) });
      res.status(500).json({ error: 'Something went wrong on our side.' });
    }
  };
  app.use(onError);
  return app;
}
