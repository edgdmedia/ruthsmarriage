# Hosting load audit: getting the VPS out of the read path

Date: 2026-11-05. Covers every Astro site under `~/Projects`. getlitafrica is still in progress and out of scope (owner, 2026-11-05).

## 1. What runs where today

| Site | Stack | Host | Public pages served by | Origin touched on |
|---|---|---|---|---|
| ruthsmarriage.com | Astro 7 SSR + EmDash 1.3.1, SQLite, media in R2 | VPS 169.58.2.239 | Cloudflare edge cache (30 d, purge by Cache-Tag) | cache misses, admin, Ask Coach, search |
| securityfocus.ng | same | same VPS | same | same + search, RSS/feeds |
| getlitafrica.com | same + reader accounts, bookmarks, newsletter, submissions, cron | same VPS (`vps.` host); **apex not cut over yet** (grey-cloud, nginx answers directly) | not yet behind the edge | everything right now; after cutover, all `/api/*`, sign-in, saved, prefs |
| teecrownconsult.org | Astro SSR + EmDash 1.0.1 on **Workers + D1/R2** | Cloudflare only | Worker + edge cache | no VPS at all |
| spfusion.com | static Astro | Workers static assets | Cloudflare | no VPS |
| tanuhomes | Astro on Workers, data from Boogbe | Cloudflare | Worker | no VPS |
| stanforteedge/abilityX | EmDash (not reviewed in depth) | — | — | — |

Only the three EmDash-on-VPS sites matter here. The other three already keep the VPS out entirely.

## 2. What I measured (live, today)

- Home pages on ruthsmarriage and securityfocus: `cf-cache-status: HIT`, ages of 3 days and 14 hours. **Edge caching works.** A cached page never reaches the VPS.
- Media (`/_emdash/api/media/file/...`): `immutable`, 1 year, HIT on the second request. Good.
- **Leak 1, query strings.** `/?utm_source=x` was a MISS and rendered on the VPS. Every `utm_*`, `fbclid`, `gclid` or junk query is a separate cache key, so each one is a full SSR render plus SQLite reads. Social traffic and bots produce these all the time.
- **Leak 2, per-data-centre cache.** `/posts/` was a MISS on first hit. Without Tiered Cache, every Cloudflare data centre fetches from the VPS separately, and a purge empties all of them at once.
- **Leak 3, 404s and probes.** 404s are cached for only 60 s, so `wp-login.php`, `.env` and other scanner URLs hit the VPS again a minute later.
- **Leak 4, purges.** After a publish, the purge plugin clears whole tag groups. The next visitor per data centre re-renders each page.
- **Inherently dynamic:** admin, search, forms (Ask Coach, contact), RSS on securityfocus (cached), and nearly all of getlitafrica's reader features. No caching removes these. They are small unless getlitafrica's reader features take off.

## 3. Options

### A. Harden what we have (recommended now, roughly 1–2 days, free)
Cloudflare dashboard changes, plus small code tweaks:
1. **Strip tracking parameters from the cache key.** In the Cache Rule, set the cache key to ignore the query string on all public routes except the ones that read it (search, pagination, if they use `?page=`). Or use a Transform Rule to drop `utm_*`, `fbclid`, `gclid` and `ref`.
2. **Turn on Smart Tiered Cache** (free). One upper-tier data centre talks to the VPS, and the others fill from it, so origin misses drop by a large factor.
3. **Cache 404s for longer** (1 h). Block obvious scanner paths (`/wp-*`, `/.env`, `/xmlrpc.php`) with a WAF rule so they never reach nginx.
4. **Bot Fight Mode** plus a rate-limit rule on `/search*` and form POSTs.
5. **Re-warm after a purge.** After the purge plugin fires, fetch the purged URLs in the background (home, the article, its category), so the VPS renders each once and not once per data centre.
6. Optional: serve media from an R2 custom domain (`media.<site>`) so media misses skip Node altogether.
7. **getlitafrica:** finish the cutover behind Cloudflare (proxied apex, Full strict) before anything else. Today it gets no edge protection.

Result: a cache hit ratio that should sit in the high 90s. The VPS still renders after a publish and for dynamic routes, but it is no longer the read path.

### B. Static publish to Cloudflare, EmDash admin stays on the VPS (free, about 1–2 weeks per site, needs a spike)
- Admin stays at `vps.<site>/_emdash/admin` (same code, same SQLite).
- Public pages switch to `prerender`. When content is published, a hook on the VPS runs `astro build` and pushes `dist/` to Workers static assets (the way spfusion deploys).
- Dynamic parts move to Cloudflare: search via Pagefind (client-side), and forms via a small Worker that posts to Resend and to the VPS API.
- **Pros:** after a publish the VPS does no work for readers. This is the closest match to "the VPS only wakes up when the admin works."
- **Cons:** a publish takes minutes to appear (a full rebuild; securityfocus has thousands of posts). We'd have to prove EmDash's queries and the media URLs work at build time on a spike first. getlitafrica's reader features would stay on the VPS or move to Workers + D1.

### C. Move EmDash to Workers + D1 (no VPS, $5/month per Cloudflare account)
- teecrownconsult already runs this way. Workers Paid ($5 per account per month) covers all sites in one account: 10M requests and 25B D1 row reads a month.
- The admin moves to Cloudflare as well, and the VPS can be retired from these sites.
- **Cons:** we moved off this setup, partly over cost and Free-tier D1 limits. It means a fresh data copy into D1, plus the EmDash D1 quirks (the LIKE-pattern patch, the migration lock).

### D. Switch to Payload, or another headless CMS, with the admin on the VPS and the frontend on Cloudflare: **not recommended**
- Headless doesn't fix the load by itself. An SSR frontend on Workers still calls the VPS API on every cache miss. You only get "VPS idle" if you also rebuild statically, which is Option B, and B is possible with EmDash today.
- The cost is a second full migration: content, media references, users and passkeys, plus rewriting the purge, Resend, submissions and Ask Coach plugins. It brings no gain over A + B.

## 4. Recommendation

1. **Do A now** on all three VPS sites, with getlitafrica's cutover first. It's cheap and reversible, and it removes most of the avoidable origin traffic.
2. **Measure for 2 weeks** in Cloudflare Analytics (cache hit ratio and origin requests per site). If the VPS is still noticeably busy, the numbers will show whether it's misses or dynamic routes.
3. Then choose: **B** if staying free and a few minutes of publish delay are acceptable, or **C** if $5/month is acceptable and you'd rather have no VPS at all. Leave Payload out.

## 5. Option B in detail (ruthsmarriage and securityfocus; getlitafrica out of scope)

EmDash supports this setup: per the docs (docs.emdashcms.com, "Architecture" and "Querying content"), a prerendered route runs its EmDash queries at build time and stays the same until the next build.

### Shape
```
editor ──► vps.<site>/_emdash/admin  (Node + SQLite on the VPS, as today)
               │ content:afterPublish / afterUnpublish / afterDelete
               ▼
         debounced build job on the VPS: astro build → dist/client
               │ wrangler deploy (static assets)
               ▼
readers ──► <site> on Cloudflare Workers static assets (no VPS)
               ├─ /search      → Pagefind, client-side, built with the site
               ├─ form POSTs   → small Worker → Resend (+ optional write back to VPS)
               └─ media        → R2 custom domain (media.<site>)
```

### Work items
1. **Split hosts.** The admin moves to `vps.<site>` (it already exists as a staging host). The apex points at a Workers static-assets project, the way spfusion runs. Passkeys are bound to the hostname, so editors re-register once on `vps.`.
2. **Public routes become `prerender = true`**, and each dynamic route gets a `getStaticPaths()`: `[slug]`, `posts/[slug]`, the category/tag/service-type/resource-type `[...page]` routes, `page/[n]`, the sitemap, RSS and feeds. Admin, `/_emdash/*` and the API routes stay server-rendered on the VPS.
3. **Media URLs.** Today pages emit `/_emdash/api/media/file/<id>`, which is served by Node. On a static host that path doesn't exist, so either rewrite it to `https://media.<site>/<key>` (an R2 custom domain) or route `/_emdash/api/media/*` through a tiny Worker that reads R2. Needs a check of how EmDash's s3 adapter names its keys.
4. **Search → Pagefind.** It indexes `dist/` at build time and runs in the browser, so there's no server. It replaces `search/[...page]` (ruthsmarriage) and `search.astro` (securityfocus). The `?s=` redirect on the ruthsmarriage home page becomes a client-side redirect.
5. **Forms.** The Ask Coach Astro action (and contact, if any) moves into a Worker beside the static assets: it checks Turnstile, sends through Resend, and optionally POSTs to a VPS endpoint so questions still land in `ask_coach_questions`. That write only happens when someone submits.
6. **Rebuild plugin.** It replaces the cloudflare-purge plugin and listens on the same hooks (`content:afterPublish/Unpublish/Delete/Restore`):
   - **Debounce:** wait about 60 s of quiet, then build, so 10 quick edits produce one build.
   - **One build at a time**, with a lock and a queue of one.
   - **Run on the VPS:** a systemd one-shot unit that runs `astro build` against the live SQLite, then `pagefind`, then `wrangler deploy` with a scoped API token.
   - **On failure, the previous deploy stays live.** Alert by email via Resend.
7. **Code deploys.** GitHub Actions still deploys the VPS app, then triggers the same build unit, so code changes also reach the static site.
8. **Preview.** An editor's "preview" uses the server-rendered pages on `vps.<site>`, which stay available for logged-in users.

### Trade-offs
| | ruthsmarriage | securityfocus |
|---|---|---|
| Content size | ~17 posts, ~45 other entries, about 60–100 pages | 2,744 posts plus category/tag pagination, likely 5k+ pages |
| Build time (estimate, to measure in the spike) | under 1 min | several minutes per build; a newsroom publishing often means a build runs almost all the time |
| Publish-to-live | ~1–2 min | ~5–10 min, a real cost for breaking news |
| Fit | **Good** | **Doubtful.** Keep it on hardened Option A, or move it to Option C |

Astro has no incremental build, so every publish rebuilds the whole site. For securityfocus, a middle path is to prerender only the archive and older articles and leave the newest ones on SSR behind the edge cache. But that's two systems to maintain.

### Effort
- Spike, 1 day: prerender ruthsmarriage, time the build, confirm media and Pagefind work.
- ruthsmarriage in full: about 1 week, plus your visual review before commits.
- securityfocus: decide after the ruthsmarriage spike, with real build timings.

### Risks
- Builds on the VPS use CPU while they run, but only when someone publishes.
- A broken build silently leaves stale content, so the failure alert is mandatory.
- Wrangler API token lives on the VPS. Scope it to the one Workers project.

## 6. Open questions for the owner
- Is $5/month for Workers Paid acceptable? That decides B or C.
- Is a publish delay of a few minutes acceptable (Option B)?
- Do you have VPS CPU and RAM graphs, or Cloudflare origin-request numbers, showing the load is a real problem today? The live checks above suggest the edge already absorbs most reads.
