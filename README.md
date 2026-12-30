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

## Messaging (WhatsApp and email)

Everything is under **Messaging** in the sidebar. WhatsApp goes through Meta's Cloud API and email through Brevo. `src/lib/messaging` holds the logic; every outgoing message is a `Message` record that `outbox.ts` sends once.

To set it up:

1. Set `WHATSAPP_TOKEN`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_APP_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `BREVO_API_KEY`, `BREVO_WEBHOOK_SECRET` and `CRON_SECRET`. `NEXT_PUBLIC_APP_URL` must be the public address of the CRM.
2. In the Meta app, set the WhatsApp webhook to `https://<crm-domain>/api/v1/webhooks/whatsapp` with `WHATSAPP_VERIFY_TOKEN`, and subscribe to `messages`, `message_template_status_update` and `user_preferences`.
3. In Brevo, verify the sending domains and create a transactional webhook to `https://<crm-domain>/api/v1/webhooks/email` with bearer authentication, using `BREVO_WEBHOOK_SECRET` as the token.
4. Call `https://<crm-domain>/api/v1/messaging/worker` every minute with the header `Authorization: Bearer <CRON_SECRET>`. Without this, scheduled messages and follow-ups do not go out on time. Vercel's Hobby plan only allows daily cron jobs, so use the Pro plan or an outside scheduler.
5. Connect each brand's number and address under **Messaging > Senders**. That page shows whether the timer is really running.

Uploaded files are passed on to Meta or Brevo and are not kept in the database.

## Deployment

Pushing to `main` deploys to production on Vercel. Environment variables are managed in the Vercel project settings, and a change to them needs a redeploy.

## License

Internal software of Tzar Digital Agency. All rights reserved.
