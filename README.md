# Partner demo: cash out with the Expendi Partner API

A minimal partner app. A user connects their own wallet with Reown AppKit (MetaMask, Rabby, Trust, Coinbase, WalletConnect…), types an amount of Kenyan shillings and a mobile number, and gets exactly that amount on M-Pesa.

## How it works

1. **Price:** the browser calls `POST /api/rate`. This app's server calls the Partner API's `POST /exchange-rate` with `payout_amount`, and `GET /account` for the Deposit Address.
2. **Send:** the wallet sends exactly `deposit_usdc` USDC on Base to the Deposit Address. The price is fetched in the same click, so the amount always matches the current rate.
3. **Pay:** after the transfer is confirmed, `POST /api/pay` calls the Partner API's `POST /pay/KES` with:
   - `amount`;
   - the transaction hash;
   - `refund_address` set to the connected wallet, so a failed payout goes back to the user;
   - the hash as `Idempotency-Key`.
4. **Track:** `GET /api/status` polls `POST /status/KES` until the payout is `completed` or `refunded`.

The Partner API key lives only in `.env.local` on the server (`lib/expendi.ts`); the browser never sees it.

## Run it

```bash
pnpm install
pnpm dev   # http://localhost:3000
```

`.env.local` (copy `.env.example`):

```bash
EXPENDI_API_URL=http://localhost:3001/partner/v1   # the Partner API
EXPENDI_API_KEY=exp_test_… or exp_live_…           # a Partner key
NEXT_PUBLIC_PROJECT_ID=…                           # Reown project id (dashboard.reown.com)
```

The Reown project id in `.env.local` is Reown's public one, which only works on localhost.

With an `exp_live_` key this moves real money: the user's wallet needs USDC on Base, and a little ETH on Base for gas on the transfer.
