# Direct booking plan

## Goal
Eventually, guests can book on chaletpetitebuche.com as well as on Airbnb. The first
release only shows availability. The Airbnb button stays.

## Step 0: initial cleanup (before any code)
A first attempt at a monorepo move was reverted and left files behind.

1. Run `git status --ignored` and list what is in `apps/`, `packages/` and `memory/`.
2. Expected leftovers: build output in `apps/`, empty folders in `packages/`, an empty
   `memory/` folder, and a `node_modules/` installed for the workspace layout.
3. Show the owner what will be deleted and wait for approval. If any folder holds source
   files or anything unexpected, keep it and ask.
4. Delete `apps/`, `packages/`, `memory/` and `node_modules/`, then run `npm ci` and
   `npm run clean`.
5. Check that `npm run build` succeeds and `git status` shows no changes to tracked files.

## MVP: availability calendar
Visitors see which nights are free, in French and English. Booking still goes through Airbnb.
No booking, payments, database or monorepo restructuring.

- Small Cloudflare Worker (TypeScript) in `worker/`: reads the Airbnb .ics feed, caches it
  for about 15 minutes and returns only unavailable date ranges as JSON.
- The feed URL is a Worker secret. Never send event titles or details to the browser.
- Treat reservations and blocked dates as unavailable. DTEND is exclusive, so the checkout
  day stays available.
- Calendar on the home page in `/` and `/en/`, usable on mobile and by keyboard, readable in
  light and dark themes, with the Airbnb button next to it.
- If the data cannot be loaded, say so and link to Airbnb. Never show every date as free.
- Restrict CORS to https://chaletpetitebuche.com and local development.
- Tests: iCal parsing, exclusive end date, feed unavailable.

Show a short plan first, then build, run locally and stop for review. Done when the site's
calendar matches the Airbnb calendar.

## Later (do not build yet)
1. Monorepo layout: site, booking service and shared code.
2. Direct booking requests with Interac e-Transfer: D1 database, one row per booked night
   to prevent double booking, holds that expire, admin page, .ics feed for Airbnb to import.
3. Card payments with Stripe Checkout and verified webhooks.
4. Policies and go-live checklist.

Needed before direct booking: registration certificate expiry date on the site (number
308255), 3.5% lodging tax on the nightly price, GST/QST status, privacy notice, rental
agreement, cancellation policy, insurance check, and a contact method other than Airbnb
messaging.

## Noted, fix only if the owner asks
- `static/robots.txt` disallows all crawlers.
- `siteMetadata.siteUrl` still points to github.io.
