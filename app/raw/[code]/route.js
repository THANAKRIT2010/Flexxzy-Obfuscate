import { getVaultFast, incrViews, noteSeen } from '@/lib/db';
import { denied, tracker, origin, staged, stagedStub, needsKey, keyedStub, EXEC_HEADERS } from '@/lib/vault';
import { safe } from '@/lib/http';
import { banKickResponse } from '@/lib/bots';
import { clientIp } from '@/lib/net';
import { uaBind } from '@/lib/guard';
import { protectLoaderRequest, noteRawIssued } from '@/lib/loaderProtection';
export const dynamic='force-dynamic';
const T = (s) => ({ status:s, headers:EXEC_HEADERS });
export const GET = safe(async (req, { params }) => {
  const d = denied(req); if(d) return d; // AI/บอท/เบราว์เซอร์ ถูกตัดก่อนแม้แต่เช็คว่ามีลิงก์จริงไหม
  const limited = await protectLoaderRequest(req, '/raw'); if(limited) return limited; // แบน IP / จำกัดความถี่ (ระบบเดียวกับ /loader)
  const { code } = await params;
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{3,39}$/.test(code)) return new Response('-- [Flexozy] not found', T(404));
  const v = await getVaultFast(code);
  if(!v) return new Response('-- [Flexozy] not found', T(404));
  await noteSeen({ ip:clientIp(req), src:'raw', code });
  // ลิงก์ที่ต้องใช้ key: ส่งแค่ stub ที่ไม่มีความลับ — ต้องมี key+HWID ผ่าน /auth ถึงจะได้ซอส
  const ip = clientIp(req) || '';
  if(needsKey(v)) return new Response(keyedStub(await origin(), code, ip), T(200));
  if(staged()){
    if(await noteRawIssued(req)) return banKickResponse(); // ดึง stub รัว ๆ โดยไม่ตามไป /stage = พฤติกรรม dump
    return new Response(stagedStub(await origin(), code, ip, uaBind(req)), T(200)); // ขั้นที่ 1: stub ที่ซีล + token ผูก IP + โจทย์ proof (นับ views ที่ขั้นที่ 2)
  }
  await incrViews(code, v.owner_id);
  return new Response(tracker(await origin(), code, ip) + v.script, T(200));
});
