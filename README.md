# Tzar CRM

Internal CRM and accounts app for Tzar Digital Agency and its brands: Tzar, Adshalaa, Crownleaf and Titepo.

## What it does

- **Accounts:** GST invoices and proformas (PDF), customer ledger and payments, expenses, GSTR-1 and GSTR-3B working sheets, Tally export.
- **Leads and clients:** one pipeline for website, Facebook and manually added leads, plus a client list and onboarding portal.
- **Team:** the Super Admin adds people and chooses which pages each role or person can open.

## Tech stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, MongoDB with Mongoose 9, NextAuth v5, Vitest. Hosted on Vercel.

## Run it locally

1. Install packages: `npm install`
2. Copy `.env.example` to `.env.local` and fill in the values.
3. Start the app: `npm run dev`, then open http://localhost:3000

Use a separate database for local work. If `MONGODB_URI` points at the live database, anything you save locally is saved for real.

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Unit tests |
| `npm run lint` | Lint |
| `npm run build` | Production build |

## Secrets

Never put real keys, tokens or passwords in this repository, including in examples or as code fallbacks. They belong in `.env.local` and in the Vercel project settings.

Generate a new secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Changing `AUTH_SECRET` signs everyone out. `TZAR_INGEST_API_KEY` must be changed here and on every website that sends leads.

## Project layout

| Path | Contents |
|---|---|
| `src/app/(dashboard)` | Signed-in pages |
| `src/app/api/v1` | API routes |
| `src/components` | UI components |
| `src/lib` | Business logic (invoices, accounts, expenses, permissions, Meta sync) |
| `src/models` | Database models |
| `src/proxy.ts` | Sign-in check for every request |

## Sending website leads

Call this from the website's server, never from browser code, so the key stays private.

```javascript
await fetch(`${process.env.CRM_URL}/api/v1/ingest`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-tzar-api-key": process.env.TZAR_INGEST_API_KEY,
  },
  body: JSON.stringify({
    business: "tzar", // tzar, adshalaa, crownleaf or titepo
    source: "WEBSITE_CONTACT",
    fullName: form.fullName,
    email: form.email,
    phone: form.phone, // required
    requirementsMessage: form.message,
  }),
});
```

## Facebook lead webhook

- **Callback URL:** `https://<crm-domain>/api/v1/webhooks/meta`, subscribed to the Page `leadgen` field
- **Verify token:** the value of `META_VERIFY_TOKEN`
- `META_APP_SECRET` must be set. Deliveries without a valid Meta signature are rejected.

## Deployment

Pushing to `main` deploys to production on Vercel. Environment variables are managed in the Vercel project settings, and a change to them needs a redeploy.

## License

Internal software of Tzar Digital Agency. All rights reserved.
