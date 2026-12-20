import { json, cookie, randomB64, passwordHash, createSession, publicUser } from '../../_lib/auth.js';
export async function onRequestPost({request,env}) {
 try {
  const body=await request.json();
  const email=String(body.email||'').trim().toLowerCase();
  const username=String(body.username||'').trim().toLowerCase();
  const displayName=String(body.displayName||'').trim().slice(0,28);
  const password=String(body.password||'');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({error:'Enter a valid email address.'},400);
  if(!/^[a-z0-9_]{3,18}$/.test(username)) return json({error:'Username must be 3–18 letters, numbers or underscores.'},400);
  if(displayName.length<2) return json({error:'Display name must be at least 2 characters.'},400);
  if(password.length<10) return json({error:'Use a password with at least 10 characters.'},400);
  const salt=randomB64(16), hash=await passwordHash(password,salt), id=crypto.randomUUID();
  await env.DB.prepare('INSERT INTO users (id,email,username,display_name,avatar,theme,password_salt,password_hash) VALUES (?,?,?,?,?,?,?,?)').bind(id,email,username,displayName,'♞','forest',salt,hash).run();
  await env.DB.prepare('INSERT INTO player_data (user_id,puzzle_stats) VALUES (?,?)').bind(id,'{}').run();
  const token=await createSession(env,id);
  const row=await env.DB.prepare('SELECT u.id,u.email,u.username,u.display_name,u.avatar,u.theme,p.puzzle_stats FROM users u LEFT JOIN player_data p ON p.user_id=u.id WHERE u.id=?').bind(id).first();
  return json({user:publicUser(row)},201,{'set-cookie':cookie(token)});
 } catch(e) {
  const message=String(e?.message||'');
  if(message.includes('UNIQUE')) return json({error:'That email or username is already registered.'},409);
  return json({error:'Could not create the account. Please try again.'},500);
 }
}