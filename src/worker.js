/* ============================================================
   JKFM website: Cloudflare Worker in front of the static pages.
   1. Other addresses (www, jkfm.co) redirect to the main address
   2. POST /api/enquiry (or / from a page loaded before the move)
      passes the contact form to Resend
   3. Everything else is served from ./public, one address for each page
   ============================================================ */

import { DurableObject } from "cloudflare:workers";
/* Every published file, lower case address -> real address.
   Written by tools/build-public.sh on each build. */
import assetPaths from "../build/asset-paths.json";

/* The main address. The CANONICAL_HOST setting can override it; if that setting
   is ever missing the site must still know its own address. */
const MAIN_HOST = "jkfacilitiesmanagement.com.au";
const RESEND_URL = "https://api.resend.com/emails";
const CLAREMONT_SIGN_IN = "https://forms.cloud.microsoft/r/Afxu1CTQ7Y";
const HSTS = "max-age=31536000";
/* Room for a full length message in any script: one character can take up to
   12 bytes once the browser has encoded it. */
const MAX_BODY = 80000;

/* Most enquiries passed on in one day, from everyone together. The JKFM app sends
   its sign in codes from the same Resend account, and the free plan allows 100
   emails a day in all. This stops form spam from using up the app's share. */
const DAILY_LIMIT = 20;
/* Added to the day's last enquiry, so JKFM knows the form has closed itself. */
const LAST_PLACE_NOTE =
  "\n\n----\nNote from the website: this was enquiry " + DAILY_LIMIT + " of " + DAILY_LIMIT +
  " for the day. The form now asks visitors to call or email until 10am (11am in daylight saving).";

/* Shown as a plain page when the form is posted without the page script.
   Same wording as script.js. */
const SENT_TEXT = "Thank you. Your request has been sent and we will be in touch shortly.";
const FAILED_TEXT =
  "Something went wrong. Please call 0459 361 650 or email enquiries@jkfacilitiesmanagement.com.au.";

/* Longest value accepted for each form field. index.html and cleaning.html set the same limits. */
const FIELD_LIMITS = {
  firstName: 100,
  lastName: 100,
  email: 254,
  phone: 40,
  address: 200,
  lots: 20,
  message: 5000
};
/* The choices beside "What do you need?" on the form. Anything else is left out. */
const NEEDS = ["Building management", "Cleaning", "Both"];
const REQUIRED_FIELDS = ["firstName", "lastName", "email", "message"];
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const mainHost = env.CANONICAL_HOST || MAIN_HOST;

    /* SiteCheck was retired on 29/12/2026. An old poster may still carry its code,
       so its address goes to the contractor sign in form for 42-48 Claremont Street. */
    if (url.hostname === "sitecheck.jkfm.co") {
      return Response.redirect(CLAREMONT_SIGN_IN, 302);
    }

    /* ---------- 1. Other addresses go to the main one ---------- */
    const otherHosts = ["www." + mainHost, "jkfm.co", "www.jkfm.co"];
    if (otherHosts.includes(url.hostname)) {
      /* These addresses have only ever redirected, on Netlify too. They never show
         a page, so no form can be open on them. */
      return Response.redirect("https://" + mainHost + url.pathname + url.search, 301);
    }

    /* Always the secure address, as on Netlify. Done here, not with Cloudflare's
       zone setting, because that would change the app too.
       The local test server has no secure address. */
    const isLocal = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (url.protocol === "http:" && !isLocal) {
      return Response.redirect("https://" + url.host + url.pathname + url.search, 301);
    }

    /* ---------- 2. Contact form ---------- */
    /* A POST to / is the old script, still loaded in a visitor's browser. */
    const oldFormPost = request.method === "POST" && url.pathname === "/";
    if (url.pathname === "/api/enquiry" || oldFormPost) {
      return handleEnquiry(request, env, url);
    }

    /* ---------- 3. Static pages ---------- */
    return servePage(request, env, url, mainHost);
  }
};

/* ---------- Static pages ---------- */

/* The file names to try for an address, in order.
   /          -> /index.html
   /blog/     -> /blog/index.html
   /about     -> /about.html, then /about/index.html
   /about/, /about.html/ -> /about.html (servePage redirects there)
   /about.html, /style.css -> as asked */
function candidatePaths(pathname) {
  if (pathname.endsWith("/")) {
    const bare = pathname.slice(0, -1);
    return [pathname + "index.html", bare + ".html", bare];
  }
  const lastPart = pathname.slice(pathname.lastIndexOf("/") + 1);
  if (!lastPart.includes(".")) {
    return [pathname + ".html", pathname + "/index.html"];
  }
  return [pathname];
}

/* Finds the published file for an address, whatever its capitals: the live site
   has always answered /About.html and /images/... the same as the real names.
   Returns the file's real address, or null when nothing matches. */
function findAsset(pathname) {
  let wanted;
  try {
    wanted = decodeURIComponent(pathname).toLowerCase();
  } catch (err) {
    return null;
  }
  for (const candidate of candidatePaths(wanted)) {
    if (Object.hasOwn(assetPaths, candidate)) {
      return assetPaths[candidate];
    }
  }
  return null;
}

async function servePage(request, env, url, mainHost) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  /* One lookup: the file, or the site's own 404 page when there is none. */
  const found = findAsset(url.pathname);
  /* One address for each page: /index.html goes to /, /blog/index.html to /blog/,
     and /about/ to /about.html. Served in place, /about/ would look for its
     stylesheet and links inside a folder that does not exist. */
  const asked = url.pathname.toLowerCase();
  if (found && (asked.endsWith("/") || asked.endsWith("/index.html"))) {
    const proper = found.replace(/\/index\.html$/i, "/");
    if (proper.toLowerCase() !== asked) {
      return Response.redirect(url.origin + proper + url.search, 301);
    }
  }
  const assetUrl = new URL(url);
  let response;
  if (found) {
    assetUrl.pathname = found;
    response = await env.ASSETS.fetch(new Request(assetUrl, request));
  } else {
    assetUrl.pathname = "/404.html";
    assetUrl.search = "";
    const page = await env.ASSETS.fetch(new Request(assetUrl, { method: request.method }));
    response = new Response(page.body, { status: 404, headers: page.headers });
  }

  /* Same security header the site has always sent. */
  const withHeaders = new Response(response.body, response);
  withHeaders.headers.set("Strict-Transport-Security", HSTS);
  /* A test or preview address must never appear in search results. */
  if (url.hostname !== mainHost) {
    withHeaders.headers.set("X-Robots-Tag", "noindex");
  }
  return withHeaders;
}

/* ---------- Contact form ---------- */

/* The form's answer. The page script only reads the status. A browser posting
   the form without the script gets a small page it can show. */
function formAnswer(request, status) {
  const ok = status === 200;
  let body = JSON.stringify({ ok: ok });
  let type = "application/json; charset=utf-8";

  const wantsPage = (request.headers.get("Accept") || "").includes("text/html");
  if (wantsPage) {
    type = "text/html; charset=utf-8";
    body =
      '<!DOCTYPE html><html lang="en-AU"><head><meta charset="UTF-8" />' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0" />' +
      '<meta name="robots" content="noindex" />' +
      "<title>Enquiry | JK Facilities Management</title>" +
      '<link rel="stylesheet" href="/style.css" /></head><body><main id="main">' +
      '<section class="band"><div class="wrap">' +
      "<h1>" + (ok ? "Request sent" : "Request not sent") + "</h1>" +
      '<p class="body-max">' + (ok ? SENT_TEXT : FAILED_TEXT) + "</p>" +
      '<p class="body-max"><a class="xref" href="/">Back to the home page</a></p>' +
      "</div></section></main></body></html>";
  }

  return new Response(body, {
    status: status,
    headers: { "Content-Type": type, "Cache-Control": "no-store" }
  });
}

/* Returns the cleaned fields, or null if anything is missing, too long or malformed. */
function readEnquiry(params) {
  const fields = {};
  for (const name of Object.keys(FIELD_LIMITS)) {
    /* A line break counts as one character, as it does on the page. */
    let text = (params.get(name) || "").replace(/\r\n/g, "\n").trim();
    /* Only the message keeps its line breaks. */
    if (name !== "message") {
      text = text.replace(/[\r\n]+/g, " ");
    }
    if (text.length > FIELD_LIMITS[name]) {
      return null;
    }
    fields[name] = text;
  }
  for (const name of REQUIRED_FIELDS) {
    if (!fields[name]) {
      return null;
    }
  }
  if (!EMAIL_SHAPE.test(fields.email)) {
    return null;
  }
  const need = params.get("need");
  fields.need = NEEDS.includes(need) ? need : "Not chosen";
  return fields;
}

function enquiryText(fields) {
  return [
    "What they need:\n" + fields.need,
    "First name:\n" + fields.firstName,
    "Last name:\n" + fields.lastName,
    "Email:\n" + fields.email,
    "Phone:\n" + fields.phone,
    "Building address:\n" + fields.address,
    "Number of lots:\n" + fields.lots,
    "How can we help?\n" + fields.message
  ].join("\n\n");
}

/* Reads the posted body as text, stopping as soon as it passes MAX_BODY.
   Returns null when it is too big. */
async function readBody(request) {
  if (!request.body) {
    return "";
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/* Counts the enquiries passed on today. There is one counter for the whole site.
   Days are UTC, the same as Resend's daily allowance. */
export class DailyCounter extends DurableObject {
  /* Takes one place in today's allowance. Returns how many are left after it,
     or -1 when there was no place to take. */
  async take(limit) {
    const today = new Date().toISOString().slice(0, 10);
    const saved = await this.ctx.storage.get("count");
    const used = saved && saved.day === today ? saved.used : 0;
    if (used >= limit) {
      return -1;
    }
    await this.ctx.storage.put("count", { day: today, used: used + 1 });
    return limit - used - 1;
  }

  /* Gives a place back when Resend refused the email, so nothing was sent. */
  async giveBack() {
    const saved = await this.ctx.storage.get("count");
    if (saved && saved.used > 0) {
      await this.ctx.storage.put("count", { day: saved.day, used: saved.used - 1 });
    }
  }
}

async function handleEnquiry(request, env, url) {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
  }

  /* Only the site's own form may post here. */
  const origin = request.headers.get("Origin");
  if (origin !== url.origin) {
    return formAnswer(request, 403);
  }

  /* Refuse an oversize body: by its stated size first, then while reading it. */
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_BODY) {
    return formAnswer(request, 413);
  }
  const raw = await readBody(request);
  if (raw === null) {
    return formAnswer(request, 413);
  }
  const params = new URLSearchParams(raw);

  /* Hidden field a person never fills in. Robots do: say thanks and pass nothing on. */
  if ((params.get("bot-field") || "").trim()) {
    return formAnswer(request, 200);
  }

  const fields = readEnquiry(params);
  if (!fields) {
    return formAnswer(request, 400);
  }

  /* At most a few passed on enquiries a minute from one visitor. */
  if (env.ENQUIRY_LIMIT) {
    const visitor = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await env.ENQUIRY_LIMIT.limit({ key: visitor });
    if (!success) {
      return formAnswer(request, 429);
    }
  }

  if (!env.RESEND_API_KEY) {
    console.error("enquiry not passed on: RESEND_API_KEY is not set");
    return formAnswer(request, 503);
  }

  /* Hand the enquiry to Resend. Any failure is shown to the visitor, who is told to call or write. */
  try {
    /* No counter, no sending: the app's sign in codes come first. */
    const counter = env.DAILY_COUNTER.getByName("enquiries");
    const placesLeft = await counter.take(DAILY_LIMIT);
    if (placesLeft < 0) {
      console.error("enquiry not passed on: daily limit of " + DAILY_LIMIT + " reached");
      return formAnswer(request, 429);
    }

    const sent = await fetch(env.RESEND_URL || RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: env.ENQUIRY_FROM,
        to: [env.ENQUIRY_TO],
        reply_to: fields.email,
        subject: "Website enquiry from " + fields.firstName + " " + fields.lastName,
        text: enquiryText(fields) + (placesLeft === 0 ? LAST_PLACE_NOTE : "")
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!sent.ok) {
      console.error("enquiry not passed on: Resend answered " + sent.status);
      await counter.giveBack();
      return formAnswer(request, 502);
    }
  } catch (err) {
    console.error("enquiry not passed on: " + err.name);
    return formAnswer(request, 502);
  }

  return formAnswer(request, 200);
}
