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
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAIN = "https://jkfacilitiesmanagement.com.au"

# Addresses that must never be reachable, on top of every tracked file the build leaves out.
ALSO_HIDDEN = ["/docs/", "/uniform-mockup/", "/.dev.vars", "/public/index.html",
               "/build/asset-paths.json", "/build/files.txt"]


def file_lists():
    """Returns (published, hidden) addresses: what the build copies, and every other tracked file."""
    built = ROOT / "build" / "files.txt"
    if not built.exists():
        sys.exit("build/files.txt is missing: run  sh tools/build-public.sh  first")
    published = ["/" + line for line in built.read_text(encoding="utf-8").splitlines() if line]
    tracked = subprocess.run(["git", "-c", "core.quotepath=off", "ls-files"], cwd=ROOT,
                             capture_output=True, text=True, check=True).stdout.splitlines()
    hidden = sorted({"/" + f for f in tracked} - set(published)) + ALSO_HIDDEN
    return published, hidden


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def fetch(base, path, method="GET", data=None, headers=None):
    """Returns (status, headers, body) without following redirects."""
    # Cloudflare refuses Python's default name with a 403.
    headers = {"User-Agent": "Mozilla/5.0 (JKFM hosting check)", **(headers or {})}
    req = urllib.request.Request(base + path, method=method, data=data, headers=headers)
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
                       ("/Blog/", 200),
                       ("/nope.html", 404), ("/nope/", 404), ("/blog/nope.html", 404)]:
        status, _, _ = fetch(base, path)
        check(f"{path} is {want}", status == want, f"got {status}")
    for path, target in [("/index.html", "/"), ("/blog/index.html", "/blog/"), ("/index.html?a=1", "/?a=1"),
                         ("/index.html/", "/"), ("/index/", "/"), ("/about/", "/about.html"), ("/about.html/", "/about.html"),
                         ("/blog/risk-led-oversight/", "/blog/risk-led-oversight.html")]:
        status, headers, _ = fetch(base, path)
        location = urllib.parse.urlsplit(headers.get("Location") or "")
        got = location.path + ("?" + location.query if location.query else "")
        check(f"{path} redirects to {target}", status == 301 and got == target, f"got {status} {got}")

    # Plain http always moves to https. The local test server has no https.
    if base.startswith("https://"):
        status, headers, _ = fetch(base.replace("https://", "http://"), "/about.html?x=1")
        got = headers.get("Location") or ""
        check("http moves to https", status == 301 and got == base + "/about.html?x=1", f"got {status} {got}")

    # 3. Missing pages show the site's own 404 page; pages carry the security header.
    _, _, body = fetch(base, "/nope.html")
    check("404 page is the site's own", b"Page Not Found" in body)
    status, headers, _ = fetch(base, "/about.html")
    check("security header present", "max-age=31536000" in (headers.get("Strict-Transport-Security") or ""))
    check("pages are served as HTML", "text/html" in (headers.get("Content-Type") or ""))
    # Only the main address may be indexed; a test address must say noindex.
    on_main = base == MAIN
    check("search engines: " + ("main address indexable" if on_main else "test address says noindex"),
          ("noindex" in (headers.get("X-Robots-Tag") or "")) != on_main)

    # 4. Every published file is reachable, in its own capitals and in any other.
    #    Index files are left out here: they redirect (checked above).
    published, hidden = file_lists()
    for path in published:
        if path.endswith("/index.html"):
            continue
        for spelling in (path, path.upper()):
            status, _, _ = fetch(base, urllib.parse.quote(spelling))
            check(f"published {spelling}", status == 200, f"got {status}")

    # 5. Nothing else in the repo is reachable.
    for path in hidden:
        status, _, _ = fetch(base, urllib.parse.quote(path))
        check(f"hidden {path}", status == 404, f"got {status}")

    # 6. The forms on the home and cleaning pages post to the site's own endpoint and agree with it.
    source = (ROOT / "src" / "worker.js").read_text(encoding="utf-8")
    table = re.search(r"FIELD_LIMITS = \{(.*?)\}", source, re.S).group(1)
    limits = dict(re.findall(r"(\w+): (\d+)", table))
    needs = re.findall(r'"([^"]+)"', re.search(r"NEEDS = \[(.*?)\]", source).group(1))
    # The rule for a valid email address (the page's version needs no ^ and $).
    rule = re.search(r"EMAIL_SHAPE = /\^(.*?)\$/;", source).group(1)
    for path in ("/", "/cleaning.html"):
        body = fetch(base, path)[2].decode("utf-8")
        check(f"form on {path} posts to /api/enquiry", 'action="/api/enquiry"' in body and "data-netlify" not in body)
        on_page = dict(re.findall(r'name="(\w+)" maxlength="(\d+)"', body))
        check(f"form on {path}: length limits match the endpoint", on_page == limits, f"page {on_page}, endpoint {limits}")
        check(f"form on {path}: email rule matches the endpoint", f'pattern="{rule}"' in body)
        check(f"form on {path}: choices match the endpoint", re.findall(r'name="need" value="([^"]+)"', body) == needs)

    # 7. Form endpoint refuses bad requests. Nothing here sends an email.
    if "--form" in args:
        good = {"firstName": "Trixie", "lastName": "Hosting check", "email": "enquiries@jkfacilitiesmanagement.com.au",
                "phone": "", "address": "", "bot-field": "",
                "message": "TEST. Hosting check of the website form. No action needed."}
        own = {"Origin": base, "Content-Type": "application/x-www-form-urlencoded"}

        no_message = dict(good, message="")

        def post(fields, headers=own, path="/api/enquiry"):
            """Posts the form fields. Returns (status, headers, body)."""
            return fetch(base, path, "POST", urllib.parse.urlencode(fields).encode(), headers)

        # The real test goes first: the endpoint allows only 5 posts a minute from one visitor.
        if "--send-test" in args:
            check("form: real test enquiry accepted", post(good)[0] == 200)
        check("form: GET refused", fetch(base, "/api/enquiry")[0] == 405)
        check("form: other site refused", post(good, dict(own, Origin="https://example.com"))[0] == 403)
        check("form: no origin refused", post(good, {"Content-Type": own["Content-Type"]})[0] == 403)
        check("form: missing message refused", post(no_message)[0] == 400)
        check("form: bad email refused", post(dict(good, email="not-an-email"))[0] == 400)
        check("form: over long name refused", post(dict(good, firstName="x" * 101))[0] == 400)
        check("form: oversize refused", post(dict(good, message="x" * 90000))[0] == 413)
        # Full length message in another script, sent as a robot so nothing is emailed: must not be "too big".
        check("form: long message in another script fits",
              post(dict(good, message="\u6e05" * 5000, **{"bot-field": "spam"}))[0] == 200)
        check("form: robot field accepted quietly", post(dict(good, **{"bot-field": "spam"}))[0] == 200)
        # A browser posting without the page script is shown a page, not raw data.
        status, _, body = post(no_message, dict(own, Accept="text/html"))
        check("form: plain browser post gets a page", status == 400 and b"Request not sent" in body)
        # A page loaded before the move still posts to / and must reach the form.
        status, _, _ = post(no_message, path="/")
        check("form: old page posting to / is handled", status == 400, f"got {status}")

    print(f"\n{len(fails)} failure(s)")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
