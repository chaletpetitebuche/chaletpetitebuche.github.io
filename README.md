# Chalet La Petite Bûche

Bilingual (French default, English under `/en/`) Gatsby 5 website for a micro-cabin rental in
Saint-Alexis-des-Monts, Quebec. Deployed to GitHub Pages. Custom domain: chaletpetitebuche.com.

## Tech stack

- **Site:** Gatsby 5, React, Tailwind CSS, DaisyUI — deployed to GitHub Pages
- **Availability Worker:** Cloudflare Worker (TypeScript) at `worker/` — reads the Airbnb iCal
  feed and serves unavailable date ranges as JSON

## Site development

```bash
npm ci
npm run develop        # http://localhost:8000
```

The site fetches availability from the production Worker by default. To point it at a local
Worker instead, prefix the command:

```bash
GATSBY_WORKER_URL=http://localhost:8787 npm run develop
```

Other useful commands:

```bash
npm run build          # production build into public/
npm run serve          # serve the production build locally
npm run clean          # clear Gatsby cache
```

## Worker development

```bash
cd worker
npm ci

# First time: copy the example and fill in your Airbnb iCal URL
cp .dev.vars.example .dev.vars
# edit .dev.vars — this file is gitignored

npm run dev            # starts the Worker on http://localhost:8787
npm test               # run the test suite (Vitest)
```

## Deploying the Worker

```bash
cd worker

# First time: upload the secret (paste the Airbnb iCal URL when prompted)
npx wrangler secret put AIRBNB_FEED_URL

npm run deploy
```

The Worker is deployed to `https://chalet-availability.pierre-7a1.workers.dev`.

## Deploying the site

Owner approval required before running this.

```bash
npm run deploy         # builds and pushes public/ to the gh-pages branch
```
