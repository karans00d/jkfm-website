#!/usr/bin/env python3
"""Checks that a copy of the JKFM website behaves the way the live site does.

Run from the repo root, against any copy (local, the test address, the live address):
    python3 tools/check_hosting.py http://127.0.0.1:8795
    python3 tools/check_hosting.py https://example.workers.dev --form
    python3 tools/check_hosting.py https://example.workers.dev --form --send-test

--form       also checks that the form endpoint refuses bad requests (nothing is emailed)
--send-test  also posts one real, clearly labelled test enquiry (an email IS sent)

Standard library only. Exits 1 if any check fails.
"""
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAIN = "https://jkfacilitiesmanagement.com.au"

# Files that must never be reachable.
HIDDEN = [
    "/docs/FOLLOW-UPS.md", "/docs/", "/uniform-mockup/", "/uniform-mockup/index.html",
    "/DESIGN.md", "/netlify.toml", "/_redirects", "/wrangler.jsonc", "/src/worker.js",
    "/tools/build-public.sh", "/.gitignore", "/.dev.vars", "/.claude/CLAUDE.md", "/public/index.html",
]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def fetch(base, path, method="GET", data=None, headers=None):
    """Returns (status, headers, body) without following redirects."""
    req = urllib.request.Request(base + path, method=method, data=data, headers=headers or {})
    try:
        with OPENER.open(req, timeout=20) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()


def main():
    args = sys.argv[1:]
    if not args or args[0].startswith("-"):
        print(__doc__)
        return 1
    base = args[0].rstrip("/")
    fails = []

    def check(label, ok, detail=""):
        print(f"{'PASS' if ok else 'FAIL'}  {label}{'  ' + detail if detail and not ok else ''}")
        if not ok:
            fails.append(label)

    # 1. Every address in the sitemap answers 200.
    sitemap = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
    for loc in re.findall(r"<loc>([^<]+)</loc>", sitemap):
        path = loc.replace(MAIN, "") or "/"
        status, _, _ = fetch(base, path)
        check(f"sitemap {path}", status == 200, f"got {status}")

    # 2. Addresses the live site answers in a particular way.
    for path, want in [("/blog", 200), ("/about", 200), ("/about.html?x=1", 200),
                       ("/style.css", 200), ("/Images/jkfm-logo-lockup.png", 200),
                       ("/JKFM-Capability-Statement.pdf", 200), ("/robots.txt", 200),
                       ("/ABOUT.html", 200), ("/Blog/", 200), ("/images/jkfm-logo-lockup.png", 200),
                       ("/nope.html", 404), ("/blog/nope.html", 404)]:
        status, _, _ = fetch(base, path)
        check(f"{path} is {want}", status == want, f"got {status}")
    for path, target in [("/index.html", "/"), ("/blog/index.html", "/blog/"), ("/index.html?a=1", "/?a=1")]:
        status, headers, _ = fetch(base, path)
        location = urllib.parse.urlsplit(headers.get("Location") or "")
        got = location.path + ("?" + location.query if location.query else "")
        check(f"{path} redirects to {target}", status == 301 and got == target, f"got {status} {got}")

    # 3. Missing pages show the site's own 404 page; pages carry the security header.
    status, headers, body = fetch(base, "/nope.html")
    check("404 page is the site's own", b"Page Not Found" in body)
    status, headers, _ = fetch(base, "/about.html")
    check("security header present", "max-age=31536000" in (headers.get("Strict-Transport-Security") or ""))
    check("pages are served as HTML", "text/html" in (headers.get("Content-Type") or ""))
    # Only the main address may be indexed; a test address must say noindex.
    on_main = base == MAIN
    check("search engines: " + ("main address indexable" if on_main else "test address says noindex"),
          ("noindex" in (headers.get("X-Robots-Tag") or "")) != on_main)

    # 4. Internal files are not reachable.
    for path in HIDDEN:
        status, _, _ = fetch(base, path)
        check(f"hidden {path}", status == 404, f"got {status}")

    # 5. The home page form posts to the site's own endpoint.
    _, _, body = fetch(base, "/")
    check("form posts to /api/enquiry", b'action="/api/enquiry"' in body and b"data-netlify" not in body)

    # 6. Form endpoint refuses bad requests. Nothing here sends an email.
    if "--form" in args:
        good = {"firstName": "Trixie", "lastName": "Hosting check", "email": "enquiries@jkfacilitiesmanagement.com.au",
                "phone": "", "address": "", "bot-field": "",
                "message": "TEST. Hosting check of the website form. No action needed."}
        own = {"Origin": base, "Content-Type": "application/x-www-form-urlencoded"}

        def post(fields, headers=own):
            return fetch(base, "/api/enquiry", "POST", urllib.parse.urlencode(fields).encode(), headers)[0]

        # The real test goes first: the endpoint allows only 5 posts a minute from one visitor.
        if "--send-test" in args:
            check("form: real test enquiry accepted", post(good) == 200)
        check("form: GET refused", fetch(base, "/api/enquiry")[0] == 405)
        check("form: other site refused", post(good, dict(own, Origin="https://example.com")) == 403)
        check("form: no origin refused", post(good, {"Content-Type": own["Content-Type"]}) == 403)
        check("form: missing message refused", post(dict(good, message="")) == 400)
        check("form: bad email refused", post(dict(good, email="not-an-email")) == 400)
        check("form: over long name refused", post(dict(good, firstName="x" * 101)) == 400)
        check("form: oversize refused", post(dict(good, message="x" * 25000)) == 413)
        check("form: robot field accepted quietly", post(dict(good, **{"bot-field": "spam"})) == 200)
        # A browser posting without the page script is shown a page, not raw data.
        status, headers, body = fetch(base, "/api/enquiry", "POST", urllib.parse.urlencode(dict(good, message="")).encode(),
                                      dict(own, Accept="text/html"))
        check("form: plain browser post gets a page", status == 400 and b"Request not sent" in body)
        # A page loaded before the move still posts to / and must reach the form.
        status, _, _ = fetch(base, "/", "POST", urllib.parse.urlencode(dict(good, message="")).encode(), own)
        check("form: old page posting to / is handled", status == 400, f"got {status}")

    print(f"\n{len(fails)} failure(s)")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
