# JKFM Website

Static company website for JK Facilities Management.

- **Hosting:** Cloudflare since 29/12/2026 (Worker project `jkfm-website`, auto-deploy from GitHub karans00d/jkfm-website) — every push to `main` goes live; verify on a branch first with `npx wrangler dev --port 8795 --local-upstream 127.0.0.1:8795` (without the last part the local server pretends to be www.jkfm.co and redirects), then `python3 tools/check_hosting.py <address> --form` after it is live
- **Way back:** the Netlify copy of 26/12/2026 is still published, its builds are stopped. Turning Cloudflare's proxy off on a website record sends that address back to it
- **Never** change a zone wide Cloudflare setting for the website: the JKFM app and the phone line share the zone
- **Domain:** jkfacilitiesmanagement.com.au (jkfm.co 301s to it during grace window)
- **Stack:** HTML, CSS, vanilla JS — no framework. `tools/build-public.sh` only copies the public files; `src/worker.js` serves them and handles the form and redirects
- **Language:** Australian English, strata/FM terminology

## Structure

- `index.html` — homepage
- `services.html`, `cleaning.html`, `privacy.html` — content pages
- `blog/` — blog posts (static HTML)
- `style.css` — single stylesheet
- `script.js` — single script file
- `Images/` — site images (descriptive filenames)
- `docs/` — design/planning docs (never published: the build copies only the public files)

## Rules

1. No frameworks, no bundlers, no npm
2. All pages share the same `style.css` and `script.js`
3. Test changes by opening the HTML file locally before pushing
4. Blog posts go in `blog/` as standalone HTML files
5. Check `docs/WEBSITE_REDESIGN_PLAN.md` before major changes

## Design: 01 Swiss Institutional (since 28/08/2026)

The whole site uses the swiss institutional skin (Gate 2 winner, matches the
capability statement). Spec: `docs/superpowers/specs/2026-08-28-swiss-restyle-design.md`.
Karan's ruling 28/08/2026 (evening): the register NUMBERING conceit is REMOVED — no
document/clause/plate/schedule numbers anywhere; small caps section labels, hairline
rules and the navy/paper palette stay. Header shows the monogram logo
(`Images/jkfm-monogram-nav.png`, transparent bg) + company name; footer is a compact
particulars block, logo on top. The old 9 phase plan (`docs/WEBSITE_REDESIGN_PLAN.md`)
is SUPERSEDED; leftovers live in `docs/FOLLOW-UPS.md`.

**Claims rule:** every factual statement must trace to
`~/Projects/company-resources/jkfm-profile.md`. The flagship building is
described as a 21 level tower (Karan's ruling 19/11/2026, replaces the 24 level override of
28/08 and 23/09): level counts only, never the breakdown (no B2/B1/ground/roof wording) on
public collateral. Testimonials only when named and approved in writing (ruling 20/10/2026, see profile rule 6). Hard bans include unapproved testimonials, photo evidence claims (ceiling:
"photographed where an issue warrants it"), plural client framing beyond the two named buildings, and "no lock in".
No hyphens or em dashes in visible copy (street ranges like 42-48 stay).

## Brand

- Colours: navy `#0f2440` (ink and surface), paper `#f4f1ea` (ground); tokens in style.css `:root`
- Type: Helvetica system stack — no Google Fonts, no webfont requests
- Lockup is typographic ("JKFM" + spaced small caps name); monogram PNG used for favicon/touch icon only
- Contact form target email: `enquiries@jkfacilitiesmanagement.com.au` (posts to `/api/enquiry` in `src/worker.js`, sent through Resend, at most 20 a day because the JKFM app shares the Resend account)

## Read on Entry

- `docs/superpowers/specs/2026-08-28-swiss-restyle-design.md` — design + claims spec, source of truth
- Memory: `project_website_redesign.md`, `reference_jkfm_website.md`

## Relevant Skills

| Skill | When |
|-------|------|
| `browse` / `gstack` | Test site at desktop + mobile viewports before pushing |
| `qa` | Full QA pass before each Netlify deploy — catches broken links, console errors |
| `design-review` | Visual polish on rendered pages — finds AI-slop patterns, hierarchy issues |
| `plan-design-review` | Before implementing Phase 1/4 visual changes — review plan first |
| `benchmark` | Phase 8 (performance) — establish baselines, track Core Web Vitals |
| `canary` | Post-Netlify-deploy verification |
| `pdf` | If brochures/flyers ship alongside the website |
