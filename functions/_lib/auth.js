const encoder = new TextEncoder();

export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});

export const cookie = (token, maxAge = 60 * 60 * 24 * 30) =>
  `ea_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;

export function getCookie(request) {
  const raw = request.headers.get("Cookie") || "";
  const item = raw.split(";").map(x => x.trim()).find(x => x.startsWith("ea_session="));
  return item ? decodeURIComponent(item.slice("ea_session=".length)) : "";
}

export async function sha256(value) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
}

const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));

export async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt: Uint8Array.from(atob(salt), c => c.charCodeAt(0)),
    iterations: 150000,
    hash: "SHA-256"
  }, key, 256);
  return b64(bits);
}

export function randomB64(size = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return btoa(String.fromCharCode(...bytes));
}

export async function createSession(env, userId) {
  const token = randomB64(32);
  const hash = await sha256(token);
  const expires = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(hash, userId, expires).run();
  return token;
}

export async function currentUser(request, env) {
  const token = getCookie(request);
  if (!token) return null;
  const hash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    "SELECT u.id,u.email,u.username,u.display_name,u.avatar,u.theme,p.puzzle_stats FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN player_data p ON p.user_id=u.id WHERE s.token_hash=? AND s.expires_at>?"
  ).bind(hash, now).first();
  return row || null;
}

export function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    avatar: row.avatar,
    theme: row.theme,
    puzzleStats: JSON.parse(row.puzzle_stats || "{}")
  };
}
