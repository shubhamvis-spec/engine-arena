import { json, cookie, getCookie, sha256, currentUser, publicUser } from '../_lib/auth.js';
export async function onRequestGet({request,env}) {
 const row=await currentUser(request,env);
 return row?json({user:publicUser(row)}):json({user:null},401);
}
export async function onRequestPut({request,env}) {
 const row=await currentUser(request,env); if(!row) return json({error:'Sign in to sync your profile.'},401);
 try {
  const body=await request.json();
  const displayName=String(body.displayName??row.display_name).trim().slice(0,28);
  const username=String(body.username??row.username).trim().toLowerCase();
  const avatar=String(body.avatar??row.avatar).slice(0,8);
  const theme=['forest','violet','ocean','ember'].includes(body.theme)?body.theme:row.theme;
  const puzzleStats=JSON.stringify(body.puzzleStats??JSON.parse(row.puzzle_stats||'{}')).slice(0,12000);
  if(displayName.length<2||!/^[a-z0-9_]{3,18}$/.test(username)) return json({error:'Check your display name and username.'},400);
  await env.DB.prepare('UPDATE users SET display_name=?,username=?,avatar=?,theme=? WHERE id=?').bind(displayName,username,avatar,theme,row.id).run();
  await env.DB.prepare('INSERT INTO player_data (user_id,puzzle_stats,updated_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET puzzle_stats=excluded.puzzle_stats,updated_at=CURRENT_TIMESTAMP').bind(row.id,puzzleStats).run();
  const updated=await env.DB.prepare('SELECT u.id,u.email,u.username,u.display_name,u.avatar,u.theme,p.puzzle_stats FROM users u LEFT JOIN player_data p ON p.user_id=u.id WHERE u.id=?').bind(row.id).first();
  return json({user:publicUser(updated)});
 } catch(e) {
  if(String(e?.message||'').includes('UNIQUE')) return json({error:'That username is already taken.'},409);
  return json({error:'Could not save your profile.'},500);
 }
}
