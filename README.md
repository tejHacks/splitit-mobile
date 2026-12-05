# SplitIt

Group buying for the market run. One person organises a bag of rice, a basket of tomatoes or a tin of oil. Everyone pays their share into the basket from their SplitIt wallet. The money is **held in the basket** until everyone has paid. Then the organiser collects it. If they cancel, everyone is refunded automatically.

Expo (React Native) app + Node/TypeScript API + Postgres, with wallet top-ups and bank withdrawals through **Paystack**.

<p align="center"><img src="docs/home.png" width="300" alt="SplitIt home screen"></p>

## How money moves

```
Card / transfer / USSD ──Paystack Checkout──► Wallet
Wallet ──pay my share──► Basket (held)
Basket ──everyone paid, organiser collects──► Organiser's wallet ──withdraw──► Bank account
Basket ──organiser cancels──► refunds to each payer's wallet
```

- **Adding money:** the app asks the API to start a top-up. The API creates a Paystack transaction and returns the checkout URL. The app opens it in an in-app browser. Afterwards it asks the API to confirm, and the API checks with Paystack directly; the app is never trusted. Paystack's signed webhook credits the wallet even if the app is closed.
- **Fees:** the user sees Paystack's own fee (1.5% + ₦100, capped at ₦2,000) before paying. SplitIt adds none. Their wallet receives exactly the amount they typed.
- **Withdrawals:** the account name is resolved before sending. The wallet is debited first. If the bank refuses or Paystack reverses the transfer, the money and the fee go back.

### Why it's safe to retry anything

- All money is **integer kobo**. There are no floats.
- Every balance change happens in **one database transaction** that locks the user's row, refuses to go below zero (and there's a `CHECK` constraint as well), and writes a **ledger** row with a **unique reference**.
- A webhook Paystack retries, a double tap on "Pay", or five payments racing for one share all move money **once**. The tests check each of these.
- Webhooks are verified with HMAC-SHA512 over the raw body (constant-time compare). Underpaid charges or non-NGN charges are not credited.
- Passwords use scrypt. Tokens are kept in the iOS Keychain / Android Keystore (device-only). Account ids never leave the API; people are shown by name and @tag.

## Run it

```bash
# API (embedded Postgres + mock payments, no setup needed)
cd backend && npm install && npm run dev      # http://localhost:4000
npm run seed                                   # demo data: ada@splitit.test / marketday2026

# App (needs a dev build for the splitit:// return from checkout)
cd .. && npm install && npx expo run:ios
```

The app finds the API on the same machine as Metro, so the simulator and a phone on the same Wi-Fi both work. Set `EXPO_PUBLIC_API_URL` to point somewhere else.

### Real payments

1. Get test keys from Paystack: Settings → API Keys & Webhooks.
2. In `backend/.env`, set `PAYSTACK_SECRET_KEY=sk_test_…` and `PUBLIC_URL` to a URL Paystack can reach (an ngrok tunnel works locally).
3. Set the webhook URL in Paystack to `PUBLIC_URL/webhooks/paystack`.
4. Pay with Paystack's test cards.

Withdrawals in live mode need a verified Paystack business with transfers enabled.

With no key, the API runs in **mock mode**. A fake checkout page stands in for Paystack, the banks are a fixed list, and an account number ending in `0000` fails, so the refund path can be seen. The app shows "Test mode" on the home screen.

### Hosting for free

- **Database:** Neon or Supabase Postgres. Set `DATABASE_URL`, and the schema is applied on boot.
- **API:** Render's free web service, with `npm start`. The API needs Node 22.18+, which runs TypeScript directly with no build step.

## Tests

```bash
cd backend && npm test   # 25: fees, sign-in, top-ups, webhooks (signature, retries, underpayment),
                         #     baskets end to end, refunds, racing payments, withdrawals and reversals
cd .. && npm test        # app money helpers (match the API's numbers)
```

The API tests run against a real Postgres (PGlite in memory) and a fake Paystack that records every request.

## Layout

```
src/app/            screens (expo-router): welcome, sign-in/up, tabs (home, baskets, activity, you),
                    basket/[id], new-basket, join (code or QR), add-money, withdraw
src/lib/            API client, session (SecureStore), react-query hooks, money helpers
src/ui/             theme (paper, ink, one green) and the small UI kit
backend/src/        app.ts (routes), services/ (ledger, wallet, baskets, users), paystack.ts, schema.sql
backend/test/       node:test suites
```

## License

MIT
