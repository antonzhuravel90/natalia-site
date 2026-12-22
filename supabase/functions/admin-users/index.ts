// Керування клієнтами з адмінки: створити акаунт, задати новий пароль, підтвердити пошту, видалити, дати чи забрати права адміна.
// Викликати може лише адмін (перевірка за його сесією і таблицею admins). Без зовнішніх залежностей.
// Розгортання: supabase functions deploy admin-users --no-verify-jwt   (сесію перевіряємо самі)
// Секрети: SITE_URL (вже є для telegram-login).

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const SITE_URL = env("SITE_URL").replace(/\/$/, "");
const SB_URL = env("SUPABASE_URL").replace(/\/$/, "");
const SB_KEY = env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SECRET_KEY") || (() => {
  try { const o = JSON.parse(env("SUPABASE_SECRET_KEYS", "{}")); return String(o.default ?? Object.values(o)[0] ?? ""); } catch { return ""; }
})();
const PUB_KEY = env("SUPABASE_ANON_KEY") || (() => {
  try { const o = JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS", "{}")); return String(o.default ?? Object.values(o)[0] ?? ""); } catch { return ""; }
})();

const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && SITE_URL && origin === new URL(SITE_URL).origin ? origin : (SITE_URL ? new URL(SITE_URL).origin : "*"),
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

const svcHeaders = () => {
  const h: Record<string, string> = { apikey: SB_KEY, "Content-Type": "application/json" };
  if (SB_KEY.startsWith("ey")) h.Authorization = "Bearer " + SB_KEY;
  return h;
};
async function gotrue(path: string, method: string, body?: unknown) {
  const r = await fetch(`${SB_URL}/auth/v1${path}`, { method, headers: svcHeaders(), body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, d };
}
/* хто викликає: користувач за його токеном, і чи він адмін */
async function caller(req: Request): Promise<string | null> {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok || tok.split(".").length !== 3) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: PUB_KEY || SB_KEY, Authorization: "Bearer " + tok } });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  if (!u?.id) return null;
  const a = await fetch(`${SB_URL}/rest/v1/admins?select=user_id&user_id=eq.${encodeURIComponent(u.id)}`, { headers: svcHeaders() });
  const rows = a.ok ? await a.json().catch(() => []) : [];
  return Array.isArray(rows) && rows.length ? u.id : null;
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f-]{36}$/i;
function genPassword() {
  const abc = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(b, (x) => abc[x % abc.length]).join("");
}
const okPassword = (p: unknown) => typeof p === "string" && p.length >= 8 && p.length <= 72;

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "method" }, 405, origin);
  if (!SB_URL || !SB_KEY) return json({ error: "not_configured" }, 500, origin);
  try {
    const me = await caller(req);
    if (!me) return json({ error: "forbidden" }, 403, origin);
    const b = await req.json().catch(() => ({}));
    const action = String(b.action || "");

    if (action === "create") {
      const email = String(b.email || "").trim().toLowerCase();
      if (!EMAIL.test(email) || email.endsWith("@tg.zhuravel.win")) return json({ error: "bad_email" }, 400, origin);
      const password = b.password ? String(b.password) : genPassword();
      if (!okPassword(password)) return json({ error: "weak_password" }, 400, origin);
      const name = typeof b.name === "string" ? b.name.trim().slice(0, 120) : "";
      const r = await gotrue("/admin/users", "POST", { email, password, email_confirm: true, user_metadata: name ? { name } : {} });
      if (r.status === 422 || /already/i.test(JSON.stringify(r.d))) return json({ error: "exists" }, 409, origin);
      if (!r.ok) throw new Error("create " + r.status + " " + JSON.stringify(r.d));
      return json({ id: r.d.id, email, password }, 200, origin);
    }

    const id = String(b.user_id || "");
    if (!UUID.test(id)) return json({ error: "bad_user" }, 400, origin);

    if (action === "set_password") {
      const password = b.password ? String(b.password) : genPassword();
      if (!okPassword(password)) return json({ error: "weak_password" }, 400, origin);
      const r = await gotrue(`/admin/users/${id}`, "PUT", { password, email_confirm: true });
      if (!r.ok) throw new Error("password " + r.status);
      return json({ id, email: r.d.email, password }, 200, origin);
    }
    if (action === "confirm") {
      const r = await gotrue(`/admin/users/${id}`, "PUT", { email_confirm: true });
      if (!r.ok) throw new Error("confirm " + r.status);
      return json({ id, ok: true }, 200, origin);
    }
    if (action === "delete") {
      if (id === me) return json({ error: "self" }, 400, origin);
      const a = await fetch(`${SB_URL}/rest/v1/admins?select=user_id&user_id=eq.${id}`, { headers: svcHeaders() });
      if (a.ok && (await a.json()).length) return json({ error: "is_admin" }, 400, origin);
      const r = await gotrue(`/admin/users/${id}`, "DELETE");
      if (!r.ok) throw new Error("delete " + r.status);
      return json({ id, ok: true }, 200, origin);
    }
    if (action === "set_admin") {
      const on = b.admin === true;
      if (!on && id === me) return json({ error: "self" }, 400, origin);
      if (on) {
        const u = await gotrue(`/admin/users/${id}`, "GET");
        if (!u.ok || !u.d?.id) return json({ error: "bad_user" }, 400, origin);
        if (u.d.app_metadata?.tg_id) return json({ error: "tg_admin" }, 400, origin);
        const r = await fetch(`${SB_URL}/rest/v1/admins`, { method: "POST", headers: { ...svcHeaders(), Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify({ user_id: id }) });
        if (!r.ok) throw new Error("admin add " + r.status);
      } else {
        const r = await fetch(`${SB_URL}/rest/v1/admins?user_id=eq.${id}`, { method: "DELETE", headers: svcHeaders() });
        if (!r.ok) throw new Error("admin rm " + r.status);
      }
      return json({ id, admin: on }, 200, origin);
    }
    return json({ error: "bad_action" }, 400, origin);
  } catch (e) {
    console.error("admin-users", e instanceof Error ? e.message : e);
    return json({ error: "failed" }, 500, origin);
  }
});
