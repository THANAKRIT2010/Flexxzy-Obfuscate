import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { setCookie, readCookie, clearCookie, setUser } from './session';
const site = (req) => (process.env.FRONTEND_URL || new URL(req.url).origin).replace(/\/+$/,'');
const safeBot = (t) => String(t||'').replace(/[\r\n]/g,'');
export async function discordLogin(req){
  const state = crypto.randomBytes(16).toString('hex');
  // v25.14: จำโดเมนที่กดล็อกอินมา (origin ของ req ตอนนี้) ไว้ใน state cookie แทนที่จะเด้งไป APP_URL
  // ตรงๆ เสมอหลังล็อกอินเสร็จ — กดล็อกอินจากเว็บหลักก็กลับเว็บหลัก กดจากโดเมนแอปของมันเองก็กลับโดเมนแอป
  const origin = req ? new URL(req.url).origin : '';
  await setCookie('oauth_state', { state, origin }, 600);
  const q = new URLSearchParams({ client_id:process.env.DISCORD_CLIENT_ID, response_type:'code',
    redirect_uri:process.env.DISCORD_REDIRECT_URI, scope: (process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_GUILD_ID) ? 'identify guilds.join' : 'identify', state });
  return NextResponse.redirect('https://discord.com/oauth2/authorize?'+q);
}
export async function discordCallback(req){
  const sp = new URL(req.url).searchParams, code = sp.get('code'), st = await readCookie('oauth_state');
  const eq = (a,b) => { a=Buffer.from(String(a)); b=Buffer.from(String(b)); return a.length===b.length && crypto.timingSafeEqual(a,b); };
  if(!code || code.length>512 || !st || !eq(st.state, sp.get('state')||'')) return new Response('Invalid OAuth state — ลองล็อกอินใหม่อีกครั้ง',{status:400});
  await clearCookie('oauth_state');
  try{
    const tr = await fetch('https://discord.com/api/oauth2/token',{ method:'POST', body:new URLSearchParams({
      client_id:process.env.DISCORD_CLIENT_ID, client_secret:process.env.DISCORD_CLIENT_SECRET, grant_type:'authorization_code',
      code, redirect_uri:process.env.DISCORD_REDIRECT_URI }) });
    const tok = await tr.json(); if(!tok.access_token) throw new Error('token');
    const u = await (await fetch('https://discord.com/api/users/@me',{ headers:{Authorization:'Bearer '+tok.access_token} })).json();
    if(!u.id) throw new Error('user');
    // auto-join เซิร์ฟเวอร์ (ถ้าตั้งบอท+guild ไว้) — ล้มเหลวไม่ทำให้ login ล้ม
    if(process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_GUILD_ID && process.env.DISCORD_AUTO_JOIN !== '0'){ // v25.13: DISCORD_AUTO_JOIN=0 = ไม่ดึงเข้าเซิร์ฟเวอร์ให้เอง (จะได้เช็กการเข้าร่วมของจริงได้)
      fetch(`https://discord.com/api/guilds/${process.env.DISCORD_GUILD_ID}/members/${u.id}`,{ method:'PUT',
        headers:{Authorization:'Bot '+process.env.DISCORD_BOT_TOKEN,'Content-Type':'application/json'},
        body:JSON.stringify({access_token:tok.access_token}) }).catch(()=>{});
    }
    const name = u.global_name || u.username, avatar = u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : '';
    await setUser({ id:u.id, username:name, avatar });
    // v25.3: ไม่ออกคีย์ให้อัตโนมัติตอนล็อกอินแล้ว — ผู้ใช้ต้องไปกดติดตาม YouTube + เข้าร่วม Discord ก่อน แล้วค่อยกด "รับคีย์" เอง
    // ที่หน้า "คีย์ของคุณ" ในแดชบอร์ด (ดู POST /api/me/key ซึ่งตรวจการเข้าร่วม Discord จริงผ่านบอทก่อนออกคีย์ให้)
    // v25.5: ล็อกอิน Discord เสร็จที่โดเมนหลัก (ตาม DISCORD_REDIRECT_URI ที่ตั้งไว้ใน Discord Developer Portal) เสมอ
    // v25.15: เด้งกลับโดเมนที่ "กดล็อกอินมา" (เก็บไว้ใน state cookie ตอน discordLogin) แทนที่จะบังคับไป APP_URL
    // ทุกครั้ง — กดล็อกอินจากเว็บหลักกลับเว็บหลัก กดจากลิงก์ของโดเมนแอปเองก็กลับโดเมนแอปเอง ไม่มีการบังคับข้ามโดเมน
    // ให้ fallback เป็นเว็บหลัก (site(req)) เสมอถ้าหาไม่เจอ (เช่น cookie หมดอายุ/ไม่มี origin เก่าบันทึกไว้)
    return NextResponse.redirect((st.origin || site(req)).replace(/\/+$/,'')+'/');
  }catch{ return new Response('เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',{status:500}); }
}
// กัน logout CSRF: เว็บอื่นฝังลิงก์/รูปให้เบราว์เซอร์ยิงมา (Sec-Fetch-Site: cross-site) จะไม่ถูกล็อกเอาต์
export async function doLogout(req){
  if(req.headers.get('sec-fetch-site') !== 'cross-site') await clearCookie('session');
  return NextResponse.redirect(site(req)+'/', 303);
}
