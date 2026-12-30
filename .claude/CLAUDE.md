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

## Design: "The building" (30/12/2026)

Karan picked it from three previews and said "Build it" on 30/12/2026. It replaces the navy
"Swiss institutional" look of 28/08/2026. Deep green, pale green and white, gold as a small
mark, sentence case labels, rounded corners. No document, clause or plate numbers anywhere
(his ruling of 28/08/2026 still stands).

- Home and Cleaning: the cutaway building (`Images/apartment-building-cutaway.svg`) with one
  button for each area. The words for every area are in the page; `script.js` shows one at a time.
  A button's `--top` and `--tall` are its room's position and height, as a share of the drawing's height.
  Every page starts with `class="no-script"`; a line in the head clears it, and a failed `script.js` puts it back.
- The pictures must show the work or the building (his words: "it's showing you someone
  pressure washing the floor. So that makes sense"). No benches, planters or bare floors.
- The enquiry form is on both pages. Its field limits and choices must match `src/worker.js`;
  `tools/check_hosting.py` checks that.
- Other pages keep the label on the left and the words on the right.

**Claims rule:** every factual statement must trace to
`~/Projects/company-resources/jkfm-profile.md`. The flagship building is
described as a 21 level tower (Karan's ruling 19/11/2026, replaces the 24 level override of
28/08 and 23/09): level counts only, never the breakdown (no B2/B1/ground/roof wording) on
public collateral. Testimonials only when named and approved in writing (ruling 20/10/2026, see profile rule 6). Hard bans include unapproved testimonials, photo evidence claims (ceiling:
"photographed where an issue warrants it"), plural client framing beyond the two named buildings, and "no lock in".
No hyphens or em dashes in visible copy (street ranges like 42-48 stay).

## Brand

- Colours: deep green `#12301f`, action green `#1b5e3b`, pale green `#e4eee6`, gold `#c4a34d`; all in style.css `:root`
- Type: Helvetica system stack — no Google Fonts, no webfont requests
- Logo: `Images/jkfm-logo-lockup.png` in the header and footer, never recoloured
- Contact form target email: `enquiries@jkfacilitiesmanagement.com.au` (posts to `/api/enquiry` in `src/worker.js`, sent through Resend, at most 20 a day because the JKFM app shares the Resend account)

## Read on Entry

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
