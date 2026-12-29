/* ============================================================
   JKFM website: Cloudflare Worker in front of the static pages.
   1. Other addresses (www, jkfm.co) redirect to the main address
   2. POST /api/enquiry (or / from a page loaded before the move)
      passes the contact form to Resend
   3. Duplicate index addresses redirect to the short form
   4. Everything else is served from ./public
   ============================================================ */

const DEFAULT_HOST = "jkfacilitiesmanagement.com.au";
const RESEND_URL = "https://api.resend.com/emails";
const HSTS = "max-age=31536000";
const MAX_BODY = 20000;

/* Shown as a plain page when the form is posted without the page script.
   Same wording as script.js. */
const SENT_TEXT = "Thank you. Your request has been sent and we will be in touch shortly.";
const FAILED_TEXT =
  "Something went wrong. Please call 0459 361 650 or email enquiries@jkfacilitiesmanagement.com.au.";

/* Longest value accepted for each form field. */
const FIELD_LIMITS = {
  firstName: 100,
  lastName: 100,
  email: 254,
  phone: 40,
  address: 200,
  message: 5000
};
const REQUIRED_FIELDS = ["firstName", "lastName", "email", "message"];
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const mainHost = env.CANONICAL_HOST || DEFAULT_HOST;

    /* ---------- 1. Other addresses go to the main one ---------- */
    const otherHosts = ["www." + mainHost, "jkfm.co", "www.jkfm.co"];
    if (otherHosts.includes(url.hostname)) {
      /* 308 keeps a POST a POST; pages get the usual 301. */
      const isRead = request.method === "GET" || request.method === "HEAD";
      return redirect("https://" + mainHost + url.pathname + url.search, isRead ? 301 : 308);
    }

    /* ---------- 2. Contact form ---------- */
    /* A POST to / is the old script, still loaded in a visitor's browser. */
    const oldFormPost = request.method === "POST" && url.pathname === "/";
    if (url.pathname === "/api/enquiry" || oldFormPost) {
      return handleEnquiry(request, env, url);
    }

    /* ---------- 3. One address for each index page ---------- */
    if (url.pathname === "/index.html") {
      return redirect(url.origin + "/" + url.search);
    }
    if (url.pathname === "/blog/index.html") {
      return redirect(url.origin + "/blog/" + url.search);
    }

    /* ---------- 4. Static pages ---------- */
    return servePage(request, env, url, mainHost);
  }
};

function redirect(location, status = 301) {
  return new Response(null, { status: status, headers: { Location: location } });
}

/* ---------- Static pages ---------- */

/* The file names to try for an address, in order.
   /          -> /index.html
   /blog/     -> /blog/index.html
   /about     -> /about.html, then /about/index.html
   /about.html, /style.css -> as asked */
function candidatePaths(pathname) {
  if (pathname.endsWith("/")) {
    return [pathname + "index.html"];
  }
  const lastPart = pathname.slice(pathname.lastIndexOf("/") + 1);
  if (!lastPart.includes(".")) {
    return [pathname + ".html", pathname + "/index.html"];
  }
  return [pathname];
}

/* The live site has always answered addresses whatever their capitals
   (/About.html, /images/...). Files here are case sensitive, so try those too. */
function spellings(pathname) {
  const lower = pathname.toLowerCase();
  const withImagesFolder = lower.replace(/^\/images\//, "/Images/");
  return [...new Set([pathname, lower, withImagesFolder])];
}

async function servePage(request, env, url, mainHost) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const paths = spellings(url.pathname).flatMap(candidatePaths);
  let response;
  for (const path of paths) {
    const assetUrl = new URL(path + url.search, url.origin);
    response = await env.ASSETS.fetch(new Request(assetUrl, request));
    if (response.status !== 404) {
      break;
    }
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

/* The form's answer. The page script gets JSON. A browser posting the form
   without the script gets a small page it can show. */
function formAnswer(request, status) {
  const ok = status === 200;
  const wantsPage = (request.headers.get("Accept") || "").includes("text/html");
  if (!wantsPage) {
    return new Response(JSON.stringify({ ok: ok }), {
      status: status,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
    });
  }
  const page =
    '<!DOCTYPE html><html lang="en-AU"><head><meta charset="UTF-8" />' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />' +
    '<meta name="robots" content="noindex" />' +
    "<title>Enquiry | JK Facilities Management</title>" +
    '<link rel="stylesheet" href="/style.css" /></head><body><main id="main">' +
    '<section class="section"><div class="wrap">' +
    "<h1>" + (ok ? "Request sent" : "Request not sent") + "</h1>" +
    '<p class="body-max">' + (ok ? SENT_TEXT : FAILED_TEXT) + "</p>" +
    '<p class="body-max"><a class="xref" href="/">Back to the home page</a></p>' +
    "</div></section></main></body></html>";
  return new Response(page, {
    status: status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
  });
}

/* Trims a field and, for single line fields, removes line breaks. */
function cleanField(value, singleLine) {
  let text = (value || "").trim();
  if (singleLine) {
    text = text.replace(/[\r\n]+/g, " ");
  }
  return text;
}

/* Returns the cleaned fields, or null if anything is missing, too long or malformed. */
function readEnquiry(params) {
  const fields = {};
  for (const name of Object.keys(FIELD_LIMITS)) {
    fields[name] = cleanField(params.get(name), name !== "message");
    if (fields[name].length > FIELD_LIMITS[name]) {
      return null;
    }
  }
  for (const name of REQUIRED_FIELDS) {
    if (!fields[name]) {
      return null;
    }
  }
  if (!EMAIL_SHAPE.test(fields.email)) {
    return null;
  }
  return fields;
}

function enquiryText(fields) {
  return [
    "First name:\n" + fields.firstName,
    "Last name:\n" + fields.lastName,
    "Email:\n" + fields.email,
    "Phone:\n" + fields.phone,
    "Building address:\n" + fields.address,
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
        text: enquiryText(fields)
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!sent.ok) {
      console.error("enquiry not passed on: Resend answered " + sent.status);
      return formAnswer(request, 502);
    }
  } catch (err) {
    console.error("enquiry not passed on: " + err.name);
    return formAnswer(request, 502);
  }

  return formAnswer(request, 200);
}
