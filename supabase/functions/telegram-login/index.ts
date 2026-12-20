// Вхід через Telegram (OpenID Connect) -> сесія Supabase. Без зовнішніх залежностей.
// Розгортання:  supabase functions deploy telegram-login --no-verify-jwt
// Секрети:      supabase secrets set TG_CLIENT_ID=... TG_CLIENT_SECRET=... SITE_URL=https://natalia.zhuravel.win
//
// Кроки: код від Telegram -> id_token (з client secret і PKCE) -> перевірка підпису (JWKS), iss, aud, exp
//        -> користувач Supabase з app_metadata {tg_id, tg_username, phone} -> одноразовий токен входу для сайту.

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const CLIENT_ID = env("TG_CLIENT_ID");
const CLIENT_SECRET = env("TG_CLIENT_SECRET");
const BOT_TOKEN = env("TG_BOT_TOKEN"); // для класичного віджета входу (запасний шлях без redirect_uri)
const SITE_URL = env("SITE_URL").replace(/\/$/, "");
const ISSUER = env("TG_ISSUER", "https://oauth.telegram.org");
const TOKEN_URL = env("TG_TOKEN_URL", ISSUER + "/token");
const JWKS_URL = env("TG_JWKS_URL", ISSUER + "/.well-known/jwks.json");
const EMAIL_DOMAIN = env("TG_EMAIL_DOMAIN", "tg.zhuravel.win"); // службова адреса акаунта, листи туди не надсилаються
const SB_URL = env("SUPABASE_URL").replace(/\/$/, "");
// службовий ключ: у старих проєктах SUPABASE_SERVICE_ROLE_KEY, у нових ще й SUPABASE_SECRET_KEYS (JSON)
const SB_KEY = env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SECRET_KEY") || (() => {
  try { const o = JSON.parse(env("SUPABASE_SECRET_KEYS", "{}")); return String(o.default ?? Object.values(o)[0] ?? ""); } catch { return ""; }
})();

const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && SITE_URL && origin === new URL(SITE_URL).origin ? origin : (SITE_URL ? new URL(SITE_URL).origin : "*"),
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

/* ---------- перевірка id_token ---------- */
const b64uBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const b64uJson = (s: string) => JSON.parse(new TextDecoder().decode(b64uBytes(s)));
let jwksCache: { at: number; keys: JsonWebKey[] } | null = null;
async function jwks(force = false): Promise<(JsonWebKey & { kid?: string })[]> {
  if (!force && jwksCache && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const r = await fetch(JWKS_URL); if (!r.ok) throw new Error("jwks " + r.status);
  jwksCache = { at: Date.now(), keys: (await r.json()).keys || [] }; return jwksCache.keys;
}
const ALGS: Record<string, { imp: Algorithm | RsaHashedImportParams | EcKeyImportParams; ver: AlgorithmIdentifier | EcdsaParams }> = {
  RS256: { imp: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, ver: { name: "RSASSA-PKCS1-v1_5" } },
  ES256: { imp: { name: "ECDSA", namedCurve: "P-256" }, ver: { name: "ECDSA", hash: "SHA-256" } as EcdsaParams },
  EdDSA: { imp: { name: "Ed25519" }, ver: { name: "Ed25519" } },
};
async function verifyIdToken(tok: string): Promise<Record<string, unknown>> {
  const [h, p, s] = tok.split("."); if (!h || !p || !s) throw new Error("token format");
  const head = b64uJson(h), alg = ALGS[head.alg]; if (!alg) throw new Error("alg " + head.alg);
  let jwk = (await jwks()).find((k) => !head.kid || k.kid === head.kid);
  if (!jwk) jwk = (await jwks(true)).find((k) => !head.kid || k.kid === head.kid);
  if (!jwk) throw new Error("no key");
  const key = await crypto.subtle.importKey("jwk", { ...jwk, alg: undefined, use: undefined, key_ops: undefined } as JsonWebKey, alg.imp, false, ["verify"]);
  const ok = await crypto.subtle.verify(alg.ver, key, b64uBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new Error("bad signature");
  const c = b64uJson(p), now = Math.floor(Date.now() / 1000);
  if (c.iss !== ISSUER) throw new Error("iss");
  const aud = Array.isArray(c.aud) ? c.aud.map(String) : [String(c.aud)];
  if (!aud.includes(String(CLIENT_ID))) throw new Error("aud");
  if (typeof c.exp !== "number" || c.exp < now - 30) throw new Error("expired");
  return c;
}

/* ---------- класичний віджет Telegram: перевірка hash (HMAC-SHA256 з ключем SHA256(bot token)) ---------- */
async function verifyWidget(d: Record<string, unknown>): Promise<boolean> {
  if (!BOT_TOKEN || typeof d.hash !== "string") return false;
  const dcs = Object.keys(d).filter((k) => k !== "hash" && d[k] !== undefined && d[k] !== null).sort().map((k) => `${k}=${d[k]}`).join("\n");
  const secret = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(BOT_TOKEN));
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(dcs)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== d.hash.length) return false;
  let diff = 0; for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ (d.hash as string).toLowerCase().charCodeAt(i);
  const age = Date.now() / 1000 - Number(d.auth_date);
  return diff === 0 && age >= -300 && age < 86400;
}

/* ---------- міні-додаток: перевірка initData (core.telegram.org/bots/webapps, «Validating data for Third-Party Use») ---------- */
// Підпис Ed25519 відкритим ключем Telegram; потрібен лише bot id (TG_CLIENT_ID), токен бота не потрібен.
const TG_PUBKEY = env("TG_WEBAPP_PUBKEY", "e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d"); // production
const INIT_MAX_AGE = Number(env("TG_INIT_MAX_AGE", "86400")); // секунд
const hexBytes = (h: string) => Uint8Array.from(h.match(/../g) || [], (b) => parseInt(b, 16));
async function verifyInitData(raw: string): Promise<Record<string, unknown>> {
  const p = new URLSearchParams(raw), sig = p.get("signature");
  if (!sig || !CLIENT_ID) throw new Error("no signature");
  const check = `${CLIENT_ID}:WebAppData\n` + [...p.entries()].filter(([k]) => k !== "hash" && k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
  const key = await crypto.subtle.importKey("raw", hexBytes(TG_PUBKEY), { name: "Ed25519" }, false, ["verify"]);
  if (!(await crypto.subtle.verify({ name: "Ed25519" }, key, b64uBytes(sig), new TextEncoder().encode(check)))) throw new Error("bad signature");
  const age = Math.floor(Date.now() / 1000) - Number(p.get("auth_date") || 0);
  if (!(age < INIT_MAX_AGE && age > -300)) throw new Error("init_data expired");
  const u = JSON.parse(p.get("user") || "null");
  if (!u || !u.id) throw new Error("no user");
  return u;
}

/* ---------- адмін-API Supabase Auth ---------- */
async function gotrue(path: string, method: string, body?: unknown) {
  const h: Record<string, string> = { apikey: SB_KEY, "Content-Type": "application/json" };
  if (SB_KEY.startsWith("ey")) h.Authorization = "Bearer " + SB_KEY;
  const r = await fetch(`${SB_URL}/auth/v1${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, d };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "method" }, 405, origin);
  if (!SITE_URL || !SB_URL || !SB_KEY || !(CLIENT_ID || BOT_TOKEN)) return json({ error: "not_configured" }, 500, origin);
  try {
    const body = await req.json().catch(() => ({}));
    let tgId = "", username = "", phone = "", name: string | null = null, keepPhone = false;
    if (body && typeof body.init_data === "string") {
      // міні-додаток Telegram: у initData немає телефону, тому збережений раніше телефон не чіпаємо
      let u: Record<string, unknown>;
      try { u = await verifyInitData(body.init_data); } catch (e) { console.warn("init_data", e instanceof Error ? e.message : e); return json({ error: "telegram_rejected" }, 401, origin); }
      tgId = String(u.id ?? "").replace(/[^0-9]/g, "").slice(0, 40);
      username = typeof u.username === "string" ? u.username.replace(/^@/, "").toLowerCase() : "";
      name = [u.first_name, u.last_name].filter((x) => typeof x === "string" && x).join(" ").slice(0, 120) || null;
      keepPhone = true;
    } else if (body && typeof body.widget === "object" && body.widget) {
      // запасний шлях: класичний віджет (дані користувача з підписом бота)
      const w = body.widget as Record<string, unknown>;
      if (!(await verifyWidget(w))) return json({ error: "telegram_rejected" }, 401, origin);
      tgId = String(w.id ?? "").replace(/[^0-9]/g, "").slice(0, 40);
      username = typeof w.username === "string" ? w.username.replace(/^@/, "").toLowerCase() : "";
      name = [w.first_name, w.last_name].filter((x) => typeof x === "string" && x).join(" ").slice(0, 120) || null;
    } else {
      const { code, verifier, redirect_uri } = body || {};
      if (!CLIENT_ID || !CLIENT_SECRET) return json({ error: "not_configured" }, 500, origin);
      if (typeof code !== "string" || typeof verifier !== "string" || typeof redirect_uri !== "string") return json({ error: "bad_request" }, 400, origin);
      if (!redirect_uri.startsWith(SITE_URL + "/")) return json({ error: "bad_redirect" }, 400, origin);

      // 1. код -> id_token
      const tr = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + btoa(`${CLIENT_ID}:${CLIENT_SECRET}`) },
        body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri, client_id: CLIENT_ID, code_verifier: verifier }),
      });
      const tok = await tr.json().catch(() => ({}));
      if (!tr.ok || !tok.id_token) { console.warn("token", tr.status, tok.error); return json({ error: "telegram_rejected" }, 401, origin); }

      // 2. перевірка токена
      const c = await verifyIdToken(tok.id_token);
      tgId = String(c.id ?? c.sub ?? "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 40);
      username = typeof c.preferred_username === "string" ? c.preferred_username.replace(/^@/, "").toLowerCase() : "";
      phone = typeof c.phone_number === "string" && c.phone_number_verified !== false ? c.phone_number.replace(/\D/g, "") : "";
      name = typeof c.name === "string" ? c.name.slice(0, 120) : null;
    }
    if (!tgId) return json({ error: "no_user" }, 401, origin);
    const meta: Record<string, string | null> = { tg_id: tgId, tg_username: username || null, tg_name: name };
    if (!keepPhone) meta.phone = phone || null;

    // 3. користувач Supabase + одноразовий токен входу
    const email = `tg-${tgId}@${EMAIL_DOMAIN}`;
    const cr = await gotrue("/admin/users", "POST", { email, email_confirm: true, app_metadata: meta, user_metadata: { name: meta.tg_name } });
    if (!cr.ok && cr.status !== 422) throw new Error("create " + cr.status + " " + JSON.stringify(cr.d));
    const gl = await gotrue("/admin/generate_link", "POST", { type: "magiclink", email });
    const hashed = gl.d.hashed_token ?? gl.d.properties?.hashed_token, uid = gl.d.id ?? gl.d.user?.id;
    if (!gl.ok || !hashed || !uid) throw new Error("link " + gl.status);
    const up = await gotrue(`/admin/users/${uid}`, "PUT", { app_metadata: meta }); // @username і телефон можуть змінитися
    if (!up.ok) throw new Error("update " + up.status);
    // привʼязуємо доступи, видані за @username чи телефоном, до id в Telegram (щоб зміна @username їх не забрала)
    const or = [username && `tg_username.eq.${username}`, phone && `phone.eq.${phone}`].filter(Boolean).join(",");
    if (or) {
      const h: Record<string, string> = { apikey: SB_KEY, "Content-Type": "application/json", Prefer: "return=minimal" };
      if (SB_KEY.startsWith("ey")) h.Authorization = "Bearer " + SB_KEY;
      const br = await fetch(`${SB_URL}/rest/v1/grants?tg_id=is.null&or=(${or})`, { method: "PATCH", headers: h, body: JSON.stringify({ tg_id: tgId }) });
      if (!br.ok) console.warn("bind grants", br.status, await br.text());
    }
    return json({ token_hash: hashed }, 200, origin);
  } catch (e) {
    console.error("telegram-login", e instanceof Error ? e.message : e);
    return json({ error: "failed" }, 500, origin);
  }
});
