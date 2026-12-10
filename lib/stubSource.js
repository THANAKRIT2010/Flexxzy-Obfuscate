import { stubGamesLua } from './games';
import { hostsLua } from './keyLua';
import { seal, sealOn, doubleSeal } from './seal';
import { obfuscate } from './obf/pipeline';
import { proofLua } from './proof';
// ตัวสั้นที่ /loader ส่งให้ executor: ระบุเกม → ดึงตัวหลักจาก /bootstrap-source ด้วย token ที่ /loader เพิ่งออกให้ (ใช้ได้ครั้งเดียว 2 นาที)
// มี failover: โดเมนหลักถูก Cloudflare บล็อก (ได้ HTML/ว่าง/ล่ม) → ลองโดเมนสำรองเอง
// v25.19: เช็คว่ารันอยู่ใน Roblox จริง ไม่ใช่ sandbox/เครื่องมือวิเคราะห์ที่จำลอง "game" ขึ้นมาหลอก ๆ —
// รายละเอียดเดียวกับที่ใช้ใน lib/vault.js (ANTI_SANDBOX) — ดูคอมเมนต์ที่นั่นประกอบ
const STUB = String.raw`local __ok,__real=pcall(function()return typeof(game)=="Instance" and typeof(workspace)=="Instance" end)
if not(__ok and __real)then pcall(function()game:GetService("Players").LocalPlayer:Kick("This script has been deleted by Flexozy and is not runnable anymore.")end)while wait(1)do end return end
local HttpService = game:GetService("HttpService")
local MarketplaceService = game:GetService("MarketplaceService")
local env = getgenv()
local HOSTS = --@@HOSTS@@
local BOOT = "--@@BOOT@@"
--@@PROOF@@
local function get(path)
    for _, h in ipairs(HOSTS) do
        local ok, s = pcall(function() return game:HttpGet(h .. path) end)
        if ok and type(s) == "string" and #s > 0 and s:byte(1) ~= 60 then return s end -- 60 = "<" → หน้า HTML ของ Cloudflare
    end
end
local games = {
--@@GAMES@@
}
local scriptId = games[game.GameId] or games[game.PlaceId]
if not scriptId then
    local gameName = tostring(game.Name or "")
    pcall(function()
        local info = MarketplaceService:GetProductInfo(game.PlaceId)
        if info and info.Name then gameName = info.Name end
    end)
    local body = get(string.format("/bootstrap-info?universeId=%s&placeId=%s&gameName=%s",
        HttpService:UrlEncode(tostring(game.GameId)), HttpService:UrlEncode(tostring(game.PlaceId)), HttpService:UrlEncode(gameName)))
    local ok, info = pcall(function() return HttpService:JSONDecode(body) end)
    scriptId = ok and type(info) == "table" and info.scriptId or "default"
end
if not scriptId or scriptId == "" then return end
env.FlexozyScriptId = scriptId
env.FlexozyScriptVersion = "1.1.0"
local src = get("/bootstrap-source?t=" .. BOOT .. "&p=" .. FX_BOOT_PF(BOOT:match("^(%x+)")))
if not src then warn("[Flexozy] cannot reach server (blocked?)") return end
local fn, err = loadstring(src)
if not fn then warn("[Flexozy] " .. tostring(err)) return end
fn()
`;
// ส่งออก: stub ที่ถูกซีล — print(HttpGet('/loader')) จะเห็นแค่ตัวถอดรหัส + ข้อมูลที่ถูกสลับ (ปิดซีลด้วย ANTI_DUMP_SEAL=0)
// v14: ไม่มี Guard ฝั่งเกม (ไม่เตะผู้เล่น) — ซีลทั้งก้อนเหมือนเดิม การปฏิเสธทำที่เซิร์ฟเวอร์ (lib/guard.js)
export const buildStub = async (bootToken) => {
  const rows = await stubGamesLua();
  // v25.22: ฝังโปรแกรมพิสูจน์การรัน Lua จริง (เหมือนที่ /auth, /stage ใช้มานานแล้ว) ผูกกับ nonce เดียวกับ
  // boot token นี้ (ตัวอักษร hex ตัวหน้าของ token) — /bootstrap-source เช็คคำตอบนี้ก่อนส่งเนื้อหาจริงกลับ
  const nonce = String(bootToken).split('.')[0];
  const body = STUB.replace('--@@HOSTS@@', () => hostsLua()).replace('--@@BOOT@@', () => bootToken)
    .replace('--@@PROOF@@', () => proofLua(nonce, 'FX_BOOT_PF')).replace('--@@GAMES@@', () => rows);
  let full = body;
  // v25.16: รันผ่าน obfuscate() ของสตูดิโอก่อน seal() อีกชั้น — เดิม seal() ซ่อนแค่โดเมน/token จากการ
  // print(HttpGet(...)) ตรง ๆ แต่ logic ทั้งหมดยังเป็น Lua อ่านง่ายอยู่ ชั้นนี้เพิ่มการแปลงเป็น VM bytecode
  // จริงก่อน แล้วค่อยซีลทับอีกที ใช้ preset FAST (รอบเดียว ไม่ลอง 3 รอบแบบ DEFAULT ที่สตูดิโอใช้) เพราะ
  // endpoint นี้ถูกเรียกทุกครั้งที่มีคนเข้าเกมจริง ต้องเร็ว ไม่ใช่งานที่ผู้ใช้กดครั้งเดียวแบบในสตูดิโอที่เน้นคุณภาพสูงสุด
  // ถ้า obfuscate() พังด้วยเหตุผลใดก็ตาม (ไม่ควรเกิดกับ template ของเราเอง) fallback กลับไปใช้ full เดิม
  // แทน ไม่ให้ /loader ทั้งระบบล่มเพราะบั๊กของชั้นป้องกันเสริมที่เพิ่งเพิ่มเข้ามา
  try{
    full = obfuscate(full, undefined, 'FAST');
  }catch(e){
    console.error('[stubSource] obfuscate(stub) failed, falling back to unobfuscated stub:', e?.message || e);
  }
  // v13: ซีลซ้อน 2 ชั้น (DOUBLE_SEAL) — เพิ่มรอบที่ต้องถอดก่อนเจอ Lua จริง เครื่องมือวิเคราะห์อัตโนมัติต้องรู้จักรูปแบบและถอดสองรอบติดกัน
  //   ไม่ใช่การเข้ารหัสที่ถอดไม่ได้ (คนที่เข้าใจอัลกอริทึมยังเขียนลูปถอดเองได้) แค่เพิ่มต้นทุนให้เครื่องมือสแกนอัตโนมัติที่มองหาแพทเทิร์นเดียว
  if(!sealOn()) return full;
  return doubleSeal() ? seal(seal(full)) : seal(full);
};
