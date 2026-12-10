import { getVaultFast, incrViews, claimNonce, traceRisk, logSec } from '@/lib/db';
import { decoyScript } from '@/lib/decoy';
import { uaBind, strike } from '@/lib/guard';
import { denied, readToken, stageProofOk, xorB64, needsKey, EXEC_HEADERS } from '@/lib/vault';
import { decoyResponse } from '@/lib/bots';
import { readKeyToken, keyStillValid } from '@/lib/keys';
import { protectLoaderRequest, noteRawRedeemed } from '@/lib/loaderProtection';
import { clientIp } from '@/lib/net';
import { safe } from '@/lib/http';
export const dynamic='force-dynamic';
const NF = () => new Response('!404', { status:404, headers:EXEC_HEADERS }); // ขึ้นต้นด้วย "!" = ข้อความผิดพลาด (ไม่ใช่ base64)
// ขั้นที่ 2: ต้องมี token (ลิงก์ปกติ: จาก /raw/CODE | ลิงก์ที่ต้องใช้ key: จาก /auth ผูก key+HWID) — หมดอายุ 60 วิ ใช้ได้ครั้งเดียว
// v11: ลิงก์ปกติ → token ต้องมาจาก IP เดียวกับที่ขอ /raw + ต้องแนบ p (ผลของโปรแกรม Lua ที่สุ่มใหม่ทุกครั้ง) ; ลิงก์ key → proof ถูกบังคับที่ /auth แล้ว
export const GET = safe(async (req, { params }) => {
  const d = denied(req); if(d) return d;
  const limited = await protectLoaderRequest(req, '/stage'); if(limited) return limited;
  const { code } = await params, sp = new URL(req.url).searchParams, t = sp.get('t'), ip = clientIp(req) || '';
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{3,39}$/.test(code)) return NF();
  const isKey = String(t||'').split('.').length === 4, kt = isKey ? readKeyToken('v:'+code, t) : null;
  const nonce = kt ? kt.nonce : readToken(code, t, ip, uaBind(req));
  if(!nonce){ if(!isKey) await strike(req, 'token_ip_mismatch', `stage/${code}: token ไม่ถูกต้อง/หมดอายุ/มาจาก IP-UA อื่น`); return NF(); }
  if(!kt && !stageProofOk(nonce, sp.get('p'))){ await strike(req, 'stage_no_proof', `stage/${code}: ไม่มีผลพิสูจน์การรัน Lua`); return decoyResponse(EXEC_HEADERS); }
  const v = await getVaultFast(code); if(!v) return NF();
  if(needsKey(v) && !kt) return NF(); // token แบบไม่มี key ใช้กับลิงก์ที่ต้องใช้ key ไม่ได้
  if(kt && !await keyStillValid(kt.kid, 'v:'+code)) return NF();
  if(!await claimNonce(nonce)){ if(!kt) await strike(req, 'token_replay', `stage/${code}: ใช้ token ซ้ำ`); return NF(); }
  if(!kt) await noteRawRedeemed(req);
  // v23: IP นี้เพิ่งไปแตะโค้ดของเจ้าของหลายคนต่างกันในเวลาสั้น ๆ (ผิดปกติกว่าผู้เล่นจริงมาก) — ส่งสคริปต์หลอกแทนของจริง
  // ไม่นับเป็นยอดรันจริง (ไม่ incrViews ให้เจ้าของลิงก์) แต่ token/nonce ถูกใช้ไปแล้วตามปกติ เพื่อไม่ให้ฝั่งนั้นรู้ว่าโดนจับได้
  if(await traceRisk(ip, code)){ await logSec('trace_suspect', ip, `stage/${code}: IP แตะหลายโค้ดต่างเจ้าของในเวลาสั้น ๆ → ส่งสคริปต์หลอกแทน`);
    return new Response(xorB64(decoyScript(), nonce), { status:200, headers:EXEC_HEADERS }); }
  await incrViews(code, v.owner_id);
  return new Response(xorB64(v.script, nonce), { status:200, headers:EXEC_HEADERS });
});
