# Stockroom architecture

## The pieces

| Part | Where | What it is |
|---|---|---|
| Worker (server) | `worker/` | ES modules on Cloudflare Workers: API, auth, billing, email, Pip (AI), admin. Data in D1, photos in R2. |
| App (browser) | `web/` | The PWA. Being moved from page-wide scripts into ES modules (see below). |
| Modules | `web/modules/` | The new home for app code: real `import`/`export`, bundled by esbuild into `modules.js`. |
| Extension | `extension/` | Chrome side panel for Vinted, eBay and Depop. |
| Landing and SEO | `web/welcome.html`, `web/seo/`, `scripts/seo.mjs` | Public pages, built at deploy. |
| Build | `scripts/build.mjs` | Bundles everything into the Worker. `npm run build`. |

## Checks that must pass before any push

```
npm test        # type check (scripts/typecheck.mjs) + unit tests
npm run test:ui # 150+ checks in a real browser, phone and desktop sizes (run it twice)
```

`npm test` fails if the summary isn't `# fail 0`. Never push on anything else.

### Type checking (`scripts/typecheck.mjs`)

- **Worker:** every TypeScript error is enforced (`tsconfig.worker.json`, `types/worker.d.ts`).
- **App scripts:** the older page scripts share one global scope, so they're checked together. Enforced: unknown names, typos, wrong argument counts, names declared twice, impossible comparisons and syntax errors. `npm run typecheck -- --all` shows everything else (mostly DOM noise) for deeper clean-ups.
- **Modules** in `web/modules/` are checked with the app.
- `types/web.d.ts` holds browser globals from vendored libraries. `types/bridge.d.ts` describes what the module bridge provides.

## Moving the app into modules

The app started as ~70 scripts sharing one global scope. That works and is well tested, but every file can see and change every other file's names, so changes get riskier as it grows. The move to modules happens one area at a time, with the app working after every step.

**How the bridge works.** `web/modules/index.js` imports each module and, for now, puts its exports on `window` so the older scripts can still call them by name. Each move deletes the old copy, so a function is only ever defined once.

**To move an area:**

1. Create `web/modules/<area>.js`. Move the code in, add `export` to what other code uses, and `import` what it needs from other modules (never from `window`).
2. Delete the old code from the page script.
3. Add the module to `web/modules/index.js` (import it and add it to the `Object.assign`) and its names to `types/bridge.d.ts`.
4. Tests that ran the old script in a vm get the functions from `tests/bridge.mjs`, or better, import the module directly (see `tests/ledger.test.mjs`).
5. `npm test`, then `npm run test:ui` twice.

**Done so far**

| Module | What | From |
|---|---|---|
| `core.js` | `cloneWorkspace`, `newId`, `todayUK` | compat.js, social.js, app.js |
| `ledger.js` | sales, refunds, order stages, costs, report totals | trading.js |
| `taxrates.js` | UK tax rates by tax year | taxrates.js (deleted) |

**Next, in order** (pure logic first, screens last):

1. `money.js`: `gbp`, `profit`, `proceeds`, `margin` (app.js), region money formatting (region.js).
2. `stock.js`: `stockWorkflow`, `daysListed`, `daysUnsold`, `askingPriceFields` (stock.js, app.js).
3. `matching.js`: email-to-stock matching `auTokens`, `auScore`, `auRank` (autoupdate.js).
4. `finance.js`: insights and revenue maths (finance-insights.js, revenue.js), keeping the drawing in the page scripts.
5. `state.js`: the shared app state (`db`, `account`, `tab`, `settingsSection`) behind small getters and setters. This unblocks moving screens.
6. Screens, one at a time: Settings, Stock, Finance, Home. Each screen becomes a module exporting `view()` and its handlers.
7. **Hooks instead of overrides.** About 27 places replace a shared function to add behaviour (e.g. `toast = function …`, `organisedSettings = …`). Each becomes a named hook (`onHook('afterOpenQuickAdd', …)` already exists) as its screen moves.
8. When nothing is left on the bridge, delete it, and `index.js` just starts the app.

## Conventions

- No em dashes in copy. Buttons say what happens.
- Copy for marketplaces says Vinted, eBay and Depop, not just Vinted.
- Production D1: no migrations by hand. New tables use `CREATE TABLE IF NOT EXISTS` where first needed.
- Secrets live in Cloudflare (`wrangler secret`), never in code.
- New npm packages need the owner's OK.
