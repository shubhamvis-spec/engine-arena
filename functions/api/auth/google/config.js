import { json, randomB64, sha256 } from "../../../_lib/auth.js";

export async function onRequestGet({ env }) {
  if (!env.GOOGLE_CLIENT_ID) {
    return json({ configured: false, error: "Google sign-in is not configured yet." }, 503);
  }

  const nonce = randomB64(32);
  const nonceHash = await sha256(nonce);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM google_nonces WHERE expires_at <= ?").bind(now).run();
  await env.DB.prepare("INSERT INTO google_nonces (nonce_hash, expires_at) VALUES (?, ?)")
    .bind(nonceHash, now + 10 * 60).run();

  return json({ configured: true, clientId: env.GOOGLE_CLIENT_ID, nonce });
}
