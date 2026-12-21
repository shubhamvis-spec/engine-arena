import { json, cookie, createSession, publicUser, randomB64, sha256 } from "../../_lib/auth.js";

const encoder = new TextEncoder();
const selectUser = "SELECT u.id,u.email,u.username,u.display_name,u.avatar,u.theme,u.google_sub,p.puzzle_stats FROM users u LEFT JOIN player_data p ON p.user_id=u.id";

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function decodeJsonSegment(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function verifyGoogleCredential(token, nonce, clientId) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Google returned an invalid credential.");

  const header = decodeJsonSegment(parts[0]);
  const claims = decodeJsonSegment(parts[1]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("Google credential algorithm is not supported.");

  const now = Math.floor(Date.now() / 1000);
  const audienceMatches = claims.aud === clientId || (Array.isArray(claims.aud) && claims.aud.includes(clientId));
  if (!audienceMatches || (claims.azp && claims.azp !== clientId)) throw new Error("Google credential was issued for a different app.");
  if (!["accounts.google.com", "https://accounts.google.com"].includes(claims.iss)) throw new Error("Google credential issuer is invalid.");
  if (!claims.sub || !claims.email || !(claims.email_verified === true || claims.email_verified === "true")) throw new Error("Use a Google account with a verified email address.");
  if (!claims.exp || claims.exp <= now || (claims.iat && claims.iat > now + 60) || (claims.nbf && claims.nbf > now + 60)) throw new Error("Google credential has expired.");
  if (!claims.nonce || claims.nonce !== nonce) throw new Error("Google sign-in expired. Refresh the page and try again.");

  const keyResponse = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!keyResponse.ok) throw new Error("Could not verify Google's signing keys.");
  const keySet = await keyResponse.json();
  const jwk = keySet.keys?.find(key => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) throw new Error("Google signing key was not found.");

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    decodeBase64Url(parts[2]),
    encoder.encode(parts[0] + "." + parts[1])
  );
  if (!valid) throw new Error("Google credential signature is invalid.");
  return claims;
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.GOOGLE_CLIENT_ID) return json({ error: "Google sign-in is not configured yet." }, 503);
    const origin = request.headers.get("Origin");
    if (origin && origin !== new URL(request.url).origin) return json({ error: "Invalid request origin." }, 403);

    const body = await request.json();
    const credential = String(body.credential || "");
    const nonce = String(body.nonce || "");
    if (!credential || !nonce) return json({ error: "Google sign-in response is incomplete." }, 400);

    const claims = await verifyGoogleCredential(credential, nonce, env.GOOGLE_CLIENT_ID);
    const now = Math.floor(Date.now() / 1000);
    const nonceHash = await sha256(nonce);
    const consumed = await env.DB.prepare(
      "DELETE FROM google_nonces WHERE nonce_hash = ? AND expires_at > ? RETURNING nonce_hash"
    ).bind(nonceHash, now).first();
    if (!consumed) return json({ error: "This Google sign-in request has already expired. Please try again." }, 401);

    let row = await env.DB.prepare(selectUser + " WHERE u.google_sub = ?").bind(claims.sub).first();
    const email = String(claims.email).trim().toLowerCase();
    const displayName = String(claims.name || email.split("@")[0]).trim().slice(0, 28) || "Chess Player";

    if (!row) {
      const existingEmail = await env.DB.prepare(selectUser + " WHERE u.email = ?").bind(email).first();
      if (existingEmail) {
        const linked = await env.DB.prepare(
          "UPDATE users SET google_sub = ?, display_name = ? WHERE id = ? AND (google_sub IS NULL OR google_sub = ?)"
        ).bind(claims.sub, displayName, existingEmail.id, claims.sub).run();
        if (!linked.meta?.changes) return json({ error: "This email is linked to a different Google account." }, 409);
        row = await env.DB.prepare(selectUser + " WHERE u.id = ?").bind(existingEmail.id).first();
      } else {
        const id = crypto.randomUUID();
        const base = email.split("@")[0].toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 8) || "player";
        const suffix = String(claims.sub).slice(-8);
        const username = (base + "_" + suffix).slice(0, 18);
        const passwordSalt = randomB64(16);
        const unusablePasswordHash = randomB64(32);
        await env.DB.prepare(
          "INSERT INTO users (id,email,username,display_name,avatar,theme,password_salt,password_hash,google_sub) VALUES (?,?,?,?,?,'forest',?,?,?)"
        ).bind(id, email, username, displayName, "♞", passwordSalt, unusablePasswordHash, claims.sub).run();
        await env.DB.prepare("INSERT OR IGNORE INTO player_data (user_id,puzzle_stats) VALUES (?, '{}')").bind(id).run();
        row = await env.DB.prepare(selectUser + " WHERE u.id = ?").bind(id).first();
      }
    }

    if (!row) return json({ error: "Could not create your player profile." }, 500);
    await env.DB.prepare("INSERT OR IGNORE INTO player_data (user_id,puzzle_stats) VALUES (?, '{}')").bind(row.id).run();
    const fresh = await env.DB.prepare(selectUser + " WHERE u.id = ?").bind(row.id).first();
    const session = await createSession(env, fresh.id);
    return json({ user: publicUser(fresh) }, 200, { "set-cookie": cookie(session) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = /credential|issuer|verified email|sign-in expired|signing key was not found|signature is invalid|different app|algorithm is not supported/i.test(message) ? 401 : 500;
    return json({ error: status === 401 ? message : "Google sign-in could not be completed. Please try again." }, status);
  }
}
