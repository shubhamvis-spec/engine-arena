import { json, cookie, passwordHash, createSession, publicUser } from '../../_lib/auth.js';
export async function onRequestPost({request,env}) {
 try {
  const body=await request.json(); const email=String(body.email||'').trim().toLowerCase(); const password=String(body.password||'');
  const row=await env.DB.prepare('SELECT u.id,u.email,u.username,u.display_name,u.avatar,u.theme,u.password_salt,u.password_hash,u.google_sub,p.puzzle_stats FROM users u LEFT JOIN player_data p ON p.user_id=u.id WHERE u.email=?').bind(email).first();
  if(!row || row.google_sub || !row.password_salt || !row.password_hash) return json({error:'Email or password is incorrect.'},401);
  const actual=await passwordHash(password,row.password_salt);
  if(actual!==row.password_hash) return json({error:'Email or password is incorrect.'},401);
  const token=await createSession(env,row.id);
  return json({user:publicUser(row)},200,{'set-cookie':cookie(token)});
 } catch { return json({error:'Could not sign in. Please try again.'},500); }
}