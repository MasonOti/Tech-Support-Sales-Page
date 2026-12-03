// Vercel serverless function for the website chat.
//
// The chat widget in index.html posts each customer message here. This code checks
// and trims it, forwards it to a Make webhook, and hands Make's reply back to the page.
// The Make address lives only in the Vercel environment variable MAKE_CHAT_WEBHOOK_URL,
// so visitors can never read it from the page. No AI key is ever needed in the website.
//
// What Make receives and what it should answer is written down in README.md
// under "Chat widget".

const MAX_MESSAGE = 1000; // characters in one customer message
const MAX_HISTORY = 20; // earlier messages passed along for context
const MAX_REPLY = 2000; // characters accepted back from Make
const MAKE_TIMEOUT_MS = 25000;

// Best-effort limit per visitor address. Serverless instances come and go, so this only
// slows down a flood; it is not a guarantee. It is still worth having.
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 20;
const hits = new Map();

function tooMany(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 500) {
    for (const [key, times] of hits) if (!times.some((t) => now - t < RATE_WINDOW_MS)) hits.delete(key);
  }
  return recent.length > RATE_MAX;
}

function text(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function reply(res, status, body) {
  return res.status(status).json(body);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return reply(res, 405, { ok: false, code: "method", message: "Method not allowed." });
  }

  const webhookUrl = process.env.MAKE_CHAT_WEBHOOK_URL;
  if (!webhookUrl) {
    // The page shows a polite "chat is offline" message and points to the enquiry form.
    return reply(res, 503, { ok: false, code: "not_configured", message: "The chat service is not connected yet." });
  }

  const body = typeof req.body === "string" ? safeParse(req.body) : req.body;
  if (!body || typeof body !== "object") {
    return reply(res, 400, { ok: false, code: "bad_request", message: "Invalid request." });
  }

  const ip = text((req.headers["x-forwarded-for"] || "").split(",")[0] || req.socket?.remoteAddress || "unknown", 80);
  if (tooMany(ip)) {
    return reply(res, 429, { ok: false, code: "rate_limited", message: "Too many messages. Please wait a moment." });
  }

  const sessionId = text(body.sessionId, 64);
  const message = text(body.message, MAX_MESSAGE);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(sessionId) || !message) {
    return reply(res, 400, { ok: false, code: "bad_request", message: "Invalid request." });
  }

  // Earlier turns, so the AI agent in Make has context. Only the two known roles are kept.
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: text(m.content, MAX_MESSAGE) }));

  // Contact details are required. The chat window asks for name, phone and email before the
  // visitor can type, and sends them with every message. They must pass the same checks as
  // the enquiry form. This check is the real gate, because anyone can call this endpoint directly.
  if (!body.contact || typeof body.contact !== "object") {
    return reply(res, 400, { ok: false, code: "contact_required", message: "Please give your name, phone number and email first." });
  }
  const contact = {
    name: text(body.contact.name, 120),
    email: text(body.contact.email, 160),
    phone: text(body.contact.phone, 40),
  };
  const validContact =
    contact.name &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email) &&
    /^[+()\d\s-]{7,20}$/.test(contact.phone);
  if (!validContact) {
    return reply(res, 400, { ok: false, code: "bad_contact", message: "Please check your name, email and phone number." });
  }

  const payload = {
    "Session ID": sessionId,
    "Message": message,
    "History": history,
    // The same conversation as plain text, which is easier to drop into an AI prompt in Make.
    "Conversation": history.map((m) => (m.role === "user" ? "Customer: " : "Assistant: ") + m.content).join("\n"),
    "Customer Name": contact.name,
    "Email": contact.email,
    "Phone": contact.phone,
    "Contact Shared": true, // always true now; kept so existing Make mappings do not break
    // The server sets these, so the browser cannot fake them.
    "Lead Source": "Website Chat",
    "Submission Date": new Date().toISOString(),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MAKE_TIMEOUT_MS);
  try {
    const makeRes = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      // Other non-ASCII characters are sent as \uXXXX codes.
      // Make turns the naira sign into "?", so "₦" is sent as "NGN ". Replies to the page keep ₦.
      body: JSON.stringify(payload).replace(/₦\s*/g, "NGN ").replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")),
      signal: controller.signal,
    });
    if (!makeRes.ok) {
      return reply(res, 502, { ok: false, code: "upstream", message: "The chat service did not accept the message." });
    }

    // Make answers with JSON only when the scenario ends with a Webhook response module.
    // Until that is built, Make replies with the plain word "Accepted" and there is nothing to show.
    const raw = await makeRes.text();
    const data = safeParse(raw);
    // Only a real text reply counts. An object or number here means the Make mapping is wrong.
    const answer = data && typeof data === "object" && typeof data.reply === "string" ? text(data.reply, MAX_REPLY) : "";
    if (!answer) {
      return reply(res, 200, { ok: false, code: "no_reply", message: "The chat service did not send a reply." });
    }

    return reply(res, 200, {
      ok: true,
      reply: answer,
      // Optional hint from the agent. The page decides how to show it.
      products: (Array.isArray(data.products) ? data.products : []).filter((p) => typeof p === "string").slice(0, 3).map((p) => text(p, 80)).filter(Boolean),
    });
  } catch (err) {
    const timedOut = err && err.name === "AbortError";
    return reply(res, 504, {
      ok: false,
      code: timedOut ? "timeout" : "unreachable",
      message: timedOut ? "The chat service took too long to answer." : "Could not reach the chat service.",
    });
  } finally {
    clearTimeout(timer);
  }
};

function safeParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
