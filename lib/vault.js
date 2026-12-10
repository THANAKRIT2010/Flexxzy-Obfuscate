import crypto from 'crypto';
import { headers } from 'next/headers';
import { SECRET } from './secret';
import { BOT_RE, forbidden, lockPage } from './bots';
import { fxApiLua } from './keyLua';
import { seal, sealOn, doubleSeal } from './seal';
import { proofLua, proofOk, newChallenge } from './proof';
import { clientIp as _clientIp, primaryApiHost, allApiHosts, EXEC_HEADERS } from './net';
export { EXEC_HEADERS };
export const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const AB = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export const randomCode = (n=8) => Array.from(crypto.randomBytes(n), b => AB[b % AB.length]).join('');
export const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{3,39}$/;
export async function origin(){
  const h = await headers(); return `${h.get('x-forwarded-proto')||'http'}://${h.get('x-forwarded-host')||h.get('host')}`;
}
// ลิงก์รัน: https://api.flexozy.xyz/raw/CODE (ไม่มี vault ไม่มี password=)
export const apiHost = primaryApiHost;
// ใช้โดเมนเดียวกับที่ executor เรียกเข้ามา ถ้าเป็นโดเมน API (หลัก/สำรอง) — กรณี Cloudflare บล็อกโดเมนหลัก stub จะไม่วิ่งกลับไปโดเมนที่ถูกบล็อก
const base = (o) => { try{ const h = new URL(o).host.toLowerCase(); if(allApiHosts().includes(h)) return `https://${h}`; }catch{} return apiHost() ? `https://${apiHost()}` : o; };
export const rawUrl = (o, code) => `${base(o)}/raw/${code}`;
// โค้ดนับผู้เล่น: ถูกแปะหน้าสคริปต์ตอนรันผ่าน executor — ส่ง ping ทุก 10 นาที (ชื่อ/ไอดี/แมพ) — ห่าง ๆ เพื่อไม่ให้ KV เต็ม/โควตาหมด กลับมาที่ API
// v27: เพิ่ม Kick ฝั่งเกมกลับมา "เฉพาะตอนถูกแบนจริง" เท่านั้น (IP/HWID/Roblox ID ที่แบนไว้จากหลังบ้าน) — ใช้ HttpService:RequestAsync แทน game:HttpGet
// เพื่ออ่าน body ได้แม้ /ping ตอบ 403 (HttpGet ธรรมดาจะ error ทิ้งไปเฉย ๆ ถ้าไม่ใช่ 200) แล้วเช็คว่า body ตรงกับ "banned" (ดู app/ping/[code]/route.js) ก่อนเตะ
// การปฏิเสธแบบอื่น (บอท/จำกัดอัตรา/proof ผิด) ยังคงเป็น 403 ข้อความเดิมเหมือนเดิม ไม่ทำให้ถูกเตะ — กันเตะผิดคนจากเหตุชั่วคราว
// v25.12: ฝัง challenge + โปรแกรมพิสูจน์การรัน Lua (เหมือน /auth) ไว้ใน ping ด้วย — คำนวณ pf ครั้งเดียวก่อนลูป (ใช้ซ้ำได้จนกว่า challenge จะหมดอายุ ~6 ชม. เหมือน /auth)
// ของปลอม/บอทที่ยิง POST /ping ตรง ๆ (ไม่ได้รันผ่าน Lua จริง) จะไม่มี pf ที่ถูกต้องให้แนบมา
// v25.19: เช็คว่ารันอยู่ใน Roblox จริง ไม่ใช่ sandbox/เครื่องมือวิเคราะห์ที่จำลอง "game" ขึ้นมาหลอก ๆ —
// typeof() เป็น global เฉพาะของ Luau (Roblox) และ game/workspace จริงต้องเป็นชนิด "Instance" เท่านั้น
// sandbox ที่สร้างด้วย Lua ธรรมดามักไม่มี typeof() เลย หรือจำลอง game เป็นแค่ table (typeof จะได้ "table")
// ครอบด้วย pcall ทั้งหมดกันพังถ้า typeof/game ไม่มีอยู่จริง ๆ — ถ้าไม่ผ่านเช็ค: เตะแบบ best-effort (เผื่อ
// สภาพแวดล้อมที่จำลองไว้ดันรองรับ Kick) แล้วหยุดทำงานทันที ก่อนที่ logic จริงด้านล่างจะถูกเข้าถึง
const ANTI_SANDBOX = 'local __ok,__real=pcall(function()return typeof(game)=="Instance" and typeof(workspace)=="Instance" end)' +
  'if not(__ok and __real)then pcall(function()game:GetService("Players").LocalPlayer:Kick("This script has been deleted by Flexozy and is not runnable anymore.")end)while wait(1)do end return end\n';
export const tracker = (o, code, ip = '') => { const ch = newChallenge(ip);
  return ANTI_SANDBOX + `task.spawn(function()pcall(function()local S=game:GetService("Players")local H=game:GetService("HttpService")local L=S.LocalPlayer while not L do task.wait(.3)L=S.LocalPlayer end local g=""pcall(function()g=game:GetService("MarketplaceService"):GetProductInfo(game.PlaceId).Name end)local h=""for _,f in ipairs({function()return gethwid()end,function()return syn.gethwid()end,function()return game:GetService("RbxAnalyticsService"):GetClientId()end})do local ok,v=pcall(f)if ok and type(v)=="string"and #v>7 then h=v break end end ${ch.lua}local FX_PF2=""pcall(function()FX_PF2=FX_PF(FX_SC:match("^(%x+)"))end)local function FX_PU()return "${base(o)}/ping/${code}?u="..L.UserId.."&n="..H:UrlEncode(L.Name).."&d="..H:UrlEncode(L.DisplayName).."&p="..game.PlaceId.."&g=".. H:UrlEncode(g).."&h="..H:UrlEncode(h).."&sc="..H:UrlEncode(FX_SC).."&pf="..FX_PF2.."&t="..os.time()end while true do local ok,res=pcall(function()return H:RequestAsync({Url=FX_PU(),Method="GET"})end)if ok and res and res.Body=="banned" then pcall(function()L:Kick("This script has been deleted by Flexozy and is not runnable anymore.")end)while wait(1)do end end task.wait(600)end end)end)\n`; };
// เบราว์เซอร์เปิดหน้าเว็บ = ไม่ให้เห็นโค้ด / executor (HttpGet) = ได้โค้ด
export function isBrowser(req){
  const h = req.headers, ua = (h.get('user-agent')||'').toLowerCase();
  // executor ไม่เคยส่ง Origin / Sec-Fetch-* — มีแปลว่ามาจากเบราว์เซอร์/สคริปต์หน้าเว็บ (EXEC_ALLOW_BROWSER_HEADERS=1 เพื่อปิดเช็คนี้)
  if(process.env.EXEC_ALLOW_BROWSER_HEADERS !== '1' && (h.get('origin') || h.get('sec-fetch-mode') || h.get('sec-fetch-site') || h.get('sec-fetch-dest'))) return true;
  // EXEC_STRICT=1: executor/game:HttpGet จริงไม่ส่ง Referer / Cookie / X-Requested-With — ถ้าเจอ = เครื่องมือเว็บ/สคริปต์ดึงข้อมูล → 403 (ค่าเริ่มต้นปิด เพื่อไม่ให้ executor บางตัวที่แปลกถูกบล็อก)
  if(process.env.EXEC_STRICT === '1' && (h.get('referer') || h.get('cookie') || h.get('x-requested-with') || h.get('upgrade-insecure-requests'))) return true;
  if(ua.includes('roblox')) return false;
  return h.get('sec-fetch-dest')==='document' || h.get('sec-fetch-mode')==='navigate' || (h.get('accept')||'').includes('text/html');
}
// AI / crawler / เครื่องมือยิง HTTP / เบราว์เซอร์ → 403 (ข้อความเดียวกันทั้งหมด), executor → null (ผ่าน)
export const isBot = (req) => BOT_RE.test(req.headers.get('user-agent')||'');
// ENV ที่ช่วยปิดช่อง "บอทแกล้งทำเป็น executor":
//   LOG_EXEC=1        → log (Vercel Logs) ทุกคำขอที่ผ่านด่านเข้า /raw /stage ด้วย UA/IP/ชื่อ header → ดูว่าบอทใช้ UA อะไร แล้วเอาไปใส่ BOT_RE
//   BLOCK_IPS=1.2.3.4,34.12.*   → IP (ตรงตัว หรือขึ้นต้นด้วยแล้วปิดท้าย *) ที่ได้ 403 ทันที (ใส่ IP ของบอทที่เห็นใน log)
//   BLOCK_UA=regex              → UA ที่ได้ 403 ทันที (เพิ่มได้โดยไม่ต้อง deploy โค้ดใหม่)
//   EXEC_UA_ALLOW=... → regex ของ UA ที่อนุญาตเท่านั้น เช่น 'roblox|wininet' (ไม่ตรง = 403) — ตั้งหลังดู log แล้ว
export function denied(req){
  // เปิดตรงในเบราว์เซอร์ = หน้าล็อก (ภาพ ASCII เปล่า ๆ ไม่มีคำใบ้) · บอท/เครื่องมืออื่น ๆ = ข้อความสั้นแบบเดิม
  if(isBrowser(req)) return lockPage();
  if(isBot(req)) return forbidden();
  const h = req.headers, ua = h.get('user-agent')||'', al = process.env.EXEC_UA_ALLOW, ip = _clientIp(req); // cf-connecting-ip เชื่อเฉพาะเมื่อมาจาก IP ของ Cloudflare จริง (ดู lib/net.js)
  const bi = (process.env.BLOCK_IPS||'').split(',').map(x=>x.trim()).filter(Boolean);
  if(ip && bi.some(x => x.endsWith('*') ? ip.startsWith(x.slice(0,-1)) : ip===x)) return forbidden();
  if(process.env.BLOCK_UA){ try{ if(new RegExp(process.env.BLOCK_UA,'i').test(ua)) return forbidden() }catch{} }
  if(al){ let ok=false; try{ ok = new RegExp(al,'i').test(ua) }catch{} if(!ok) return forbidden(); }
  // v25.20: log fingerprint เสมอ (ไม่ต้องตั้ง LOG_EXEC) — การเช็คแค่ชื่อ UA (allowlist/blocklist) ไม่พอ
  // กันเครื่องมือที่ตั้งใจปลอม UA เป็น "Roblox/WinInet" ให้เหมือน Roblox จริงได้เป๊ะ ๆ (ทำได้ง่าย) ต้องมี
  // ข้อมูลจริงของ request ที่น่าสงสัยมาเทียบก่อน ถึงจะสร้างกฎจาก header-set/pattern ที่แม่นยำได้ (ไม่ใช่เดา)
  if(process.env.LOG_EXEC!=='0') console.log('[exec]', JSON.stringify({ path:new URL(req.url).pathname, ua, ip,
    accept:h.get('accept'), enc:h.get('accept-encoding'), lang:h.get('accept-language'), hdrs:[...h.keys()].sort().join(',') }));
  return null;
}
export const clientIp = _clientIp;
// ลิงก์ที่ต้องใช้ key: ตั้งต่อลิงก์ (v.needs_key) หรือบังคับทุกลิงก์ด้วย ENV KEY_ALL_LINKS=1
export const needsKey = (v) => !!v?.needs_key || process.env.KEY_ALL_LINKS === '1';
// stub ของลิงก์ที่ต้องใช้ key: ไม่มีความลับ/ไม่มี token ใด ๆ — บอทที่ดึงลิงก์ได้แค่นี้ ต้องมี key ถึงจะไปต่อได้
// v11: ลิงก์ทั่วไปใช้ระบบเดียวกับ /loader — ซีล (print(HttpGet) ไม่เห็นโดเมน/token/ตัวถอดรหัสที่อ่านง่าย) ; ปิดซีลด้วย ANTI_DUMP_SEAL=0
// v12: ซีลทั้งก้อน — ไม่มี Lua อ่านได้หลงเหลือส่งออกไปเลย
const wrapStub = (body) => {
  const full = body;
  if(!sealOn()) return full;
  return doubleSeal() ? seal(seal(full)) : seal(full);
};
export function keyedStub(o, code, ip = ''){
  return wrapStub(tracker(o, code, ip) + fxApiLua(ip) + String.raw`do
local s,e=FxApi.fetch("v:${code}","stage/${code}")
if not s then
if e=="banned" then pcall(function()game:GetService("Players").LocalPlayer:Kick("This script has been deleted by Flexozy and is not runnable anymore.")end)while wait(1)do end
else warn("[Flexozy] "..tostring(e)) end
return end
local f,er=loadstring(s)if not f then warn("[Flexozy] "..tostring(er))return end
f() end
`);
}
export const checkPw = (v, pw) => { if(!v.hash) return true; if(!pw) return false;
  const a=Buffer.from(hash(String(pw), v.salt)), b=Buffer.from(v.hash); return a.length===b.length && crypto.timingSafeEqual(a,b); };

// ===== ส่งแบบ 2 ขั้น (STAGED=0 ใน ENV = ปิด กลับไปส่งซอสตรง ๆ แบบเดิม) =====
// /raw/CODE ส่งแค่ stub + token (อายุ 60 วิ ใช้ได้ครั้งเดียว) → stub ไปขอ /stage/CODE → ได้สคริปต์ที่ XOR+base64 → ถอดแล้วรัน
export const staged = () => process.env.STAGED !== '0';
// v11: token ผูก IP ผู้ขอ (เหมือน /bootstrap-source) — BOOT_BIND_IP=0 เพื่อไม่ผูก
const bindIp = () => process.env.BOOT_BIND_IP !== '0';
const mac = (code, nonce, exp, ip, ua) => crypto.createHmac('sha256', 'stage:'+SECRET()).update(`${code}|${nonce}|${exp}|${bindIp() ? ip : ''}|${ua}`).digest('base64url').slice(0,22);
export const makeToken = (code, ip = '', ua = '') => { const nonce = crypto.randomBytes(8).toString('hex'), exp = Date.now()+60000; return `${nonce}.${exp}.${mac(code,nonce,exp,ip,ua)}`; };
export function readToken(code, t, ip = '', ua = ''){
  const m = /^([0-9a-f]{16})\.(\d{13})\.([A-Za-z0-9_-]{22})$/.exec(String(t||'')); if(!m) return null;
  const [, nonce, exp, sig] = m; if(Number(exp) < Date.now()) return null;
  const a = Buffer.from(sig), b = Buffer.from(mac(code,nonce,exp,ip,ua));
  return a.length===b.length && crypto.timingSafeEqual(a,b) ? nonce : null;
}
// v11: คำตอบ proof-of-execution ของ /stage (คำนวณจาก nonce ของ token — ต้องรัน Lua ถึงได้)
export const stageProofOk = (nonce, pf) => proofOk(nonce, pf);
export const xorB64 = (text, key) => { const buf = Buffer.from(String(text),'utf8'); for(let i=0;i<buf.length;i++) buf[i]^=key.charCodeAt(i%key.length); return buf.toString('base64url'); };
export function stagedStub(o, code, ip = '', ua = ''){
  const t = makeToken(code, ip, ua), nonce = t.split('.')[0];
  return wrapStub(tracker(o, code, ip) + proofLua(nonce, '__fxpf') + `do local K="${nonce}" local A="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_" local m={}for i=1,64 do m[A:byte(i)]=i-1 end
local ok,s=pcall(function()return game:HttpGet("${base(o)}/stage/${code}?t=${t}&p="..__fxpf(K))end)
if not ok or type(s)~="string" or #s==0 then warn("[Flexozy] 404")return end
if s:byte(1)==33 then warn("[Flexozy] "..s:sub(2))return end
local out,n,b,c,kl={},0,0,0,#K
for i=1,#s do local v=m[s:byte(i)]if v then b=bit32.bor(bit32.lshift(b,6),v)c=c+6 if c>=8 then c=c-8 local x=bit32.rshift(b,c)b=bit32.band(b,bit32.lshift(1,c)-1)n=n+1 out[n]=string.char(bit32.bxor(x,K:byte((n-1)%kl+1)))end end end
local f,e=loadstring(table.concat(out))if not f then warn("[Flexozy] "..tostring(e))return end
f() end
`);
}
