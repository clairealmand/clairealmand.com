// Handles the "Send an owl" form. Everything else is served as static files.
// The destination inbox lives in the OWL_TO secret, so it never appears in this public repo or on the site.
import { EmailMessage } from 'cloudflare:email';

const FROM = 'owl@clairealmand.com';
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const oneLine = (s, max) => String(s || '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
// Header text with accents or emoji must be encoded (RFC 2047) or mail clients garble it.
const header = (s) => /^[\x20-\x7e]*$/.test(s) ? s
  : '=?UTF-8?B?' + btoa(String.fromCharCode(...new TextEncoder().encode(s))) + '?=';

// Spam guard, layer by layer (cheapest first):
// 1. A hidden "website" field that only bots fill in.
// 2. A signed stamp: the page asks GET /api/owl for one when it loads, and a POST must bring it back,
//    at least 3 seconds old. Bots that post the form straight from a script never get one.
// 3. A per-visitor rate limit (OWL_LIMIT binding), when Cloudflare provides it.
// 4. Cloudflare Turnstile, invisible unless a visitor looks suspicious. Off until the TURNSTILE_SITE_KEY and
//    TURNSTILE_SECRET secrets are set in the Cloudflare dashboard; no code change needed to switch it on.
// 5. Link-stuffed messages (3+ links, or forum link markup, or a link in the name) are dropped.
// Bot-shaped posts get a quiet "ok" so the bot learns nothing; a real visitor whose stamp went stale is told
// to retry, and the page does that by itself.
const MIN_AGE = 3000, MAX_AGE = 2 * 864e5;
const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));
// The signing key comes from a secret (OWL_STAMP_KEY if set, otherwise the already-secret OWL_TO), never the repo.
const stampKey = (env) => crypto.subtle.importKey('raw', enc.encode('owl-stamp:' + (env.OWL_STAMP_KEY || env.OWL_TO || '')),
  { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
async function makeStamp(env) {
  const t = String(Date.now());
  return t + '.' + b64url(await crypto.subtle.sign('HMAC', await stampKey(env), enc.encode(t)));
}
// Returns the stamp's age in ms, or -1 if it's missing or forged.
async function stampAge(env, stamp) {
  const m = /^(\d{13})\.([\w-]{43})$/.exec(String(stamp || ''));
  if (!m) return -1;
  const ok = await crypto.subtle.verify('HMAC', await stampKey(env), unb64url(m[2]), enc.encode(m[1]));
  return ok ? Date.now() - Number(m[1]) : -1;
}
async function turnstileOk(env, token, ip) {
  if (!token) return false;
  try {
    const body = new FormData();
    body.append('secret', env.TURNSTILE_SECRET); body.append('response', token); if (ip) body.append('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    return !!(await r.json()).success;
  } catch (e) {
    // If Cloudflare's checker itself is down, let the owl through rather than lose a real message.
    console.error('turnstile check failed', e && e.message);
    return true;
  }
}
const linkCount = (s) => (String(s).match(/https?:\/\/|www\.|\[url|<a\s/gi) || []).length;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/owl') return env.ASSETS.fetch(request);
    // The page fetches a fresh stamp (and the Turnstile site key, if one is set) before anyone types.
    if (request.method === 'GET') return json({ stamp: await makeStamp(env), sitekey: env.TURNSTILE_SITE_KEY || '' });
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

    let form;
    try { form = await request.formData(); } catch { return json({ ok: false, error: 'bad-form' }, 400); }

    // Bots fill the hidden field or submit instantly; pretend it worked and drop it.
    if (form.get('website')) return json({ ok: true });
    const age = await stampAge(env, form.get('t'));
    if (age >= 0 && age < MIN_AGE) return json({ ok: true });
    // No stamp, a forged one, or one from a tab left open for days: the page fetches a new one and retries.
    if (age < 0 || age > MAX_AGE) return json({ ok: false, error: 'stamp' }, 403);

    const ip = request.headers.get('cf-connecting-ip') || '';
    if (env.OWL_LIMIT && ip && !(await env.OWL_LIMIT.limit({ key: ip })).success) return json({ ok: false, error: 'busy' }, 429);
    if (env.TURNSTILE_SECRET && !(await turnstileOk(env, String(form.get('cf-turnstile-response') || ''), ip)))
      return json({ ok: false, error: 'challenge' }, 403);

    // A Spellbook signup only needs an email; it arrives as an owl so Claire can keep the list herself.
    const subscribe = form.get('topic') === 'subscribe';
    const email = oneLine(form.get('email'), 200);
    const name = subscribe ? oneLine(form.get('name'), 120) || email : oneLine(form.get('name'), 120);
    const from = oneLine(form.get('page'), 200);
    const message = subscribe
      ? `Please add me to the Spellbook email list.${from ? `\n\nSigned up on: ${from}` : ''}`
      : String(form.get('message') || '').trim().slice(0, 5000);
    const topics = { cmo: 'a CMO role', speaking: 'speaking', other: '' };
    const topic = topics[String(form.get('topic') || '')] || '';
    if (!name || !message || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return json({ ok: false, error: 'missing' }, 400);
    // Link-stuffed pitches: real visitors rarely send more than a link or two, and never put one in their name.
    if (linkCount(message) >= 3 || linkCount(name) || /\[url|<a\s/i.test(message)) return json({ ok: true });
    if (!env.OWL || !env.OWL_TO) return json({ ok: false, error: 'not-configured' }, 503);

    // A retry after a timeout carries the same id; if that owl already flew, don't send it twice.
    // Best effort: the edge cache is per location, which covers a visitor retrying from the same place.
    const id = /^[a-z0-9-]{8,64}$/i.test(String(form.get('id') || '')) ? String(form.get('id')) : '';
    const seenKey = id && new Request('https://owl.internal/sent/' + id);
    if (seenKey && await caches.default.match(seenKey)) return json({ ok: true, duplicate: true });

    const raw = [
      `From: "Owl from clairealmand.com" <${FROM}>`,
      `To: <${env.OWL_TO}>`,
      `Reply-To: ${header(name.replace(/["\\]/g, ''))} <${email}>`,
      `Subject: ${header(subscribe ? `New Spellbook subscriber: ${email}` : `Owl from ${name}${topic ? ` (${topic})` : ''}`)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@clairealmand.com>`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      subscribe ? `${email} signed up for new Spellbook posts on clairealmand.com:` : `${name} <${email}> sent an owl from clairealmand.com:`,
      '',
      message,
      '',
      '--',
      'Hit reply to answer them directly.',
    ].join('\r\n');

    try {
      await env.OWL.send(new EmailMessage(FROM, env.OWL_TO, raw));
      if (seenKey) await caches.default.put(seenKey, new Response('sent', { headers: { 'cache-control': 'max-age=86400' } }));
      return json({ ok: true });
    } catch (e) {
      console.error('owl send failed', e && e.message);
      return json({ ok: false, error: 'send-failed' }, 502);
    }
  },
};
