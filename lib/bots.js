// รายชื่อ User-Agent ของ AI / crawler / เครื่องมือยิง HTTP ที่ไม่ใช่ executor — ใช้ร่วมกันทั้ง middleware และ route (ห้าม import อะไรที่เป็น Node-only)
// ไม่ใส่ okhttp / java / apache-httpclient เพราะ executor บนมือถือบางตัวอาจใช้ UA แบบนี้
export const BOT_RE = new RegExp([
  // AI
  'gptbot','chatgpt','oai-searchbot','openai','claudebot','claude-web','claude-user','claude-searchbot','anthropic',
  'perplexity','google-extended','googleother','google-cloudvertexbot','gemini','bard','copilot','cohere','mistral',
  'meta-external','meta-webindexer','facebookbot','facebookexternalhit','duckassistbot','youbot','diffbot','omgili',
  'timpibot','bytespider','bytedance','amazonbot','applebot','ccbot','imagesift','ai2bot','kagi','phind','brave',
  // search / SEO crawler
  'googlebot','bingbot','bingpreview','duckduckbot','yandex','baidu','slurp','petalbot','semrush','ahrefs','mj12bot','dotbot',
  'ia_archiver','archive\\.org','crawler','spider','scrapy','\\bbot\\b','bot/','-bot','bot;',
  // เครื่องมือ / headless
  'headless','puppeteer','playwright','selenium','phantomjs','python-requests','python-urllib','aiohttp','httpx',
  'curl','wget','libwww','go-http-client','axios','node-fetch','undici','postman','insomnia','guzzle','reqwest','lwp::',
  // เครื่องมือ HTTP / สคริปต์ / scraper เพิ่มเติม
  'python','urllib','requests','ruby','perl','php','deno','bun/','node-','nodejs','powershell','httpie','libcurl','mechanize',
  'jsdom','cheerio','htmlunit','lynx','w3m','colly','crawlee','apify','zyte','scraping','scraper','wkhtmltopdf','lighthouse',
  'prerender','feedfetcher','uptimerobot','pingdom','statuscake','site24x7',
  // สแกนเนอร์ช่องโหว่ / fuzz
  'nikto','sqlmap','nmap','masscan','zgrab','gobuster','dirbuster','ffuf','wfuzz','burp','nuclei','acunetix','nessus','openvas','wpscan','netsparker',
  // v12: บอท/เครื่องมือวิเคราะห์สคริปต์ (devirtualizer, deobfuscator, decompiler) ที่ดิสคอร์ดบอทบางตัวใช้ยิงลิงก์ตรง ๆ
  'devirtualiz','deobfuscat','decompil','deconstruct','syncrypt','luadec','unluac','ast.?explorer','obfuscation.?detect','script.?analy','webhook\\.site'
].join('|'), 'i');

// ===== ข้อความ 403 กลาง (ใช้ทุกจุดที่ปฏิเสธเครื่องมือเข้าถึงเว็บ) =====
export const FORBID_TEXT = 'Unable to complete\nThe server denied access to the file (HTTP 403).';
export const FORBID_HEADERS = { 'content-type':'text/plain; charset=utf-8', 'cache-control':'no-store, private', 'cdn-cache-control':'no-store', 'x-robots-tag':'noindex, nofollow, noarchive', 'x-content-type-options':'nosniff' };
export const forbidden = () => new Response(FORBID_TEXT, { status:403, headers:FORBID_HEADERS });
// v25.18: เหมือน forbidden() ทุกอย่าง (403, headers เดิม) แต่ body เป็น "banned" ตรง ๆ — เพื่อให้ฝั่ง Lua
// (FxApi.auth ใน lib/keyLua.js) แยกออกว่า "โดนแบนจริง" กับการถูกปฏิเสธด้วยเหตุผลอื่น (บอท/จำกัดอัตรา/
// key ผิด ฯลฯ) แล้วเตะผู้เล่นออกจากเกมพร้อมแจ้งสาเหตุ แทนที่จะแค่ warn() เงียบ ๆ แบบเดิม — ใช้ pattern
// เดียวกับที่ /ping/[code]/route.js ทำอยู่แล้ว (res.Body==="banned") ไม่ใช่ของใหม่ที่ไม่เคยมีมาก่อน
export const BANNED_TEXT = 'banned';
export const bannedResponse = () => new Response(BANNED_TEXT, { status:403, headers:FORBID_HEADERS });
// v25.22: ใช้ตอน proof-of-execution (lib/proof.js) ไม่ผ่าน — เช่น เครื่องมือ dump/devirtualizer ที่ยิง HTTP
// ตรงไม่ได้รัน Lua จริง แทนที่จะตอบ error/403 ธรรมดา (ซึ่งบอกเป็นนัยว่า "ถูกจับได้") ตอบเป็น 200 พร้อมสคริปต์
// Lua สั้น ๆ ที่ดูเหมือนดึงสำเร็จปกติแต่เนื้อหาบอกว่า "สคริปต์ถูกลบไปแล้ว" — บอทจะเข้าใจว่าสคริปต์หาย/เจ้าของ
// ลบเอง ไม่รู้ว่าระบบตรวจจับได้ ลดโอกาสที่คนจะพยายามปรับบอทให้หลบเลี่ยงการตรวจจับนี้โดยเฉพาะ
export const DECOY_LUA = 'game:GetService("Players").LocalPlayer:Kick("This script has been deleted by Flexozy and is not runnable anymore.")\nwhile wait(1) do end\n';
// ตัวสั้นสำหรับ IP ที่ถูกแบน — ทุกจุดที่ executor ดึงเข้ามาเช็คแบนเป็นอันดับแรก แล้วตอบ 200 พร้อมสคริปต์นี้แทนสคริปต์จริง (รันแล้วเตะทันที)
export const BAN_KICK_LUA = '-- If you are seeing this, the loadstring is no longer valid.\n\ngame:GetService("Players").LocalPlayer:Kick("This script has been deleted by its owner and is not runnable anymore.")\nwhile wait(1) do end;\n';
export const banKickResponse = () => new Response(BAN_KICK_LUA, { status:200, headers:FORBID_HEADERS });
export const decoyResponse = (headers) => new Response(DECOY_LUA, { status:200, headers:headers || FORBID_HEADERS });

// v22: "หน้าล็อก" สำหรับคนที่เปิดลิงก์ตรง ๆ ในเบราว์เซอร์ (ไม่ใช่ executor) — เนื้อหาเป็นภาพ ASCII เท่านั้น ไม่มีคำใบ้ใด ๆ
// เกี่ยวกับระบบ/โดเมน/โครงสร้างไฟล์ ใช้แทน forbidden() เฉพาะจุดที่ isBrowser(req) เป็นจริง (ดู lib/vault.js: denied())
// บอท/เครื่องมือ/IP-UA ที่ถูกบล็อกยังได้ FORBID_TEXT แบบเดิม (สั้น ไม่เปลืองทราฟฟิก ไม่ต้องให้ดูพิเศษ)
export const LOCK_ART = `⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⣠⣶⣿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠿⠶⠶⠶⠶⠶⢶⣶⣶⣶⣤⣤⣤⣤⣀⣀⣀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⣴⣿⠟⠉⠀⠀⠀⠀⠀⠀⠀⣀⣤⠖⠒⠋⠉⠉⠁⠀⠀⠈⠉⠉⠀⠀⠀⠒⠒⠒⠒⠀⠀⠀⠈⠙⠛⠛⠛⠿⢿⣷⣶⣤⡀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⢠⣾⡟⠁⠀⠀⠀⠀⠀⣀⡤⠚⠋⣁⡤⠤⠒⠒⠒⠋⠉⠉⠉⠉⠉⠑⠒⠒⠒⠢⠤⠤⠤⠤⠤⠤⠤⠐⠚⠛⠒⠒⠲⠄⠉⠛⠿⣷⣦⡀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⣰⣿⠏⠀⠀⠀⠀⣀⡴⠊⢁⡤⠖⢋⣡⠴⠖⠚⠛⠉⠉⠉⠉⠙⢿⠀⠀⠀⠀⠀⠀⠀⠀⢀⣀⣠⡤⠤⠶⠶⠶⠦⣄⠀⠀⠀⠀⠀⠈⠙⣿⣦⡀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⣰⣿⠃⠀⠀⠀⠠⠞⠁⢀⡴⢋⣠⠞⠉⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢳⠀⠀⠀⠀⠀⠀⠀⠈⢀⡴⠁⠀⠀⠀⠀⠀⠀⠙⢦⠀⠀⠀⠀⠀⠈⣿⡇⠀⠀⠀⠀
⠀⠀⠀⠀⣤⣤⣴⣿⣧⣤⣤⣤⣤⣦⣤⣴⣧⣴⣾⣥⣤⣤⣤⣤⣤⣤⣤⣤⣤⣤⣤⣤⣤⣼⣦⣤⣤⣤⣤⣤⣤⣤⣾⣤⣤⣤⣤⣤⣤⣤⣤⣤⣼⣧⣤⣤⣤⣤⣤⣿⣷⡀⠀⠀⠀
⢠⣶⣶⣶⣿⣿⣿⠋⠉⣉⠉⠉⠉⠉⠉⣿⣿⣿⣿⠉⢹⣿⡏⠉⢹⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⠉⠉⣿⡏⠉⢹⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⡟⢿⣷⣄⠀⠀
⠈⠉⣩⣿⢿⡿⠟⠛⠛⠒⠒⠀⠀⠀⠘⠛⢉⣿⣿⣶⡞⠉⢱⣶⡎⠉⢹⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⡏⠉⢩⣭⣿⣿⣶⣶⠋⢱⣶⡎⠉⢻⣿⣿⣿⣿⣿⣿⣿⠛⠻⣄⠙⢿⣷⣄
⢀⣾⡿⢣⠟⠀⢀⣴⣾⡿⠿⠿⠿⣿⣶⣤⣀⡈⠉⣿⣿⣶⡏⠉⢹⣾⡏⠉⢹⣿⣿⣿⣿⣿⣿⣿⠉⠁⠀⠀⠉⢻⣿⣿⣿⣶⣾⣿⣿⣶⣿⣿⣿⣿⣿⣿⡉⠉⠘⠶⣌⠛⢆⢹⣿
⣾⡿⠁⡏⠀⢠⣾⡟⠁⠀⠀⣰⣇⠀⠉⠙⠛⠿⠿⠿⢿⣿⣿⣶⣾⣿⣷⣶⣾⣿⣿⣿⣿⣿⠉⠉⠀⠀⠀⠀⠀⢸⣿⡍⠉⠉⠉⠉⠉⣯⣭⣉⣭⣿⡿⠛⠛⠻⢿⣦⠘⡆⠈⡆⣿
⣿⠃⠀⡇⠀⣾⡟⠀⠀⢀⣰⣿⣿⣷⣤⣀⡀⠀⠀⠀⠀⠁⠀⠀⠀⠀⠀⠈⠉⡍⢉⣩⣭⣭⡄⠀⠀⠀⠀⠀⠀⠀⠻⣿⣦⣄⠀⠀⠀⠙⠛⠛⠛⠛⠀⣴⡄⠀⠀⠀⠀⡇⠀⡇⣿
⣿⡇⠀⣇⠀⢿⣷⠐⠾⠿⢿⣿⡄⠈⠙⠻⢿⣷⣦⣤⡀⠀⠀⠐⠒⠒⠒⠒⠊⢁⣿⠟⠉⠉⠀⡀⠀⠀⠀⠀⠀⠀⠀⠀⢹⣿⣿⣦⡀⠀⠀⠀⠀⠀⢀⣿⣷⡀⠀⣠⠞⠁⣼⣸⣿
⢻⣿⡄⠸⡄⠈⢿⡇⠀⠀⠀⣿⣷⣄⡀⠀⠀⠈⢻⣿⠿⢿⣶⣦⣤⣀⣀⠀⠀⠈⣿⣧⠀⠿⠟⠛⠛⠛⠀⠀⠀⠀⢀⣴⣿⠟⠛⠋⠉⠓⠦⡄⠀⣀⣾⣿⣿⣇⢀⡤⠴⠚⣱⣿⠃
⠀⠻⣿⣆⠙⠳⢤⡀⠀⠀⠀⠙⢿⣿⣿⣶⣤⣀⢸⣿⣄⠀⠀⠉⠙⠛⠿⢿⣷⣶⣦⣭⣀⡀⠀⠀⠀⠀⠀⠘⢿⣷⣿⠟⠁⠀⠀⠀⠀⢀⣀⣴⣾⣿⡿⣿⣾⣿⠀⠀⠀⢰⣿⠃⠀
⠀⠀⠘⢿⣿⣖⠂⠀⠀⠀⠀⠀⠀⢻⣷⡍⠛⠻⣿⣿⣿⣶⣤⣀⡀⠀⠀⠀⣽⡟⠉⠛⠛⠻⠿⢿⣷⣶⣶⣶⣶⣶⣶⣦⣤⣶⣶⣶⣿⣿⡟⠋⠙⣿⡇⢹⣿⣿⠀⠀⠀⣿⡏⠀⠀
⠀⠀⠀⠀⠙⢿⣧⡀⠀⠀⠀⠀⠀⠀⠹⣿⣦⠀⠸⣿⠛⠿⢿⣿⣿⣿⣦⣴⣿⣃⠀⠀⠀⠀⠀⠀⢹⣿⠀⠀⠀⠉⢹⣿⠉⠁⠀⠀⠈⢿⣧⠀⢠⣿⣧⣾⣿⣿⠀⠀⠀⣿⡇⠀⠀
⠀⠀⠀⠀⠀⠈⢿⣷⡀⠀⠀⠀⠀⠀⠀⠈⠻⣷⣾⡿⠀⠀⠀⠈⠙⠛⢿⣿⣿⣿⣿⣿⣶⣶⣶⣶⣾⣿⣶⣶⣶⣶⣾⣿⣷⣶⣶⣶⣶⣿⣿⣾⣿⣿⣿⣿⣿⣿⠀⠀⠀⣿⡇⠀⠀
⠀⠀⠀⠀⠀⠀⠈⢿⣷⡀⠀⠀⠀⠀⠀⠀⠀⠉⠻⣷⣦⡀⠀⠀⠀⠀⢠⣿⡇⠉⠙⠛⠿⠿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⡿⠀⠀⠀⣿⡇⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠻⣿⣦⡀⠀⠀⠀⠀⠀⠀⠀⠈⠛⢿⣷⣄⡀⢀⣾⡟⠀⠀⠀⠀⠀⠀⠀⣿⡏⠉⠉⠛⠛⠻⣿⣿⠿⠿⢿⣿⡿⠿⢻⣿⡟⣹⣿⢣⣿⠇⠀⠀⠀⣿⡇⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠻⣿⣦⡀⠢⣄⡀⠀⠢⣄⡀⠀⠉⠛⠿⣿⣿⣥⣀⡀⠀⠀⠀⠀⠀⣿⡇⠀⠀⠀⠀⢰⣿⠃⠀⠀⣸⣿⠁⠀⣾⡟⢀⣛⣿⣿⠏⠀⠀⠀⠀⣿⡇⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠻⣿⣶⣄⡉⠳⢤⣀⠉⠓⠦⣄⡀⠀⠉⠛⠛⠿⠿⣷⣶⣦⣴⣿⣧⣤⣀⣀⣠⣼⣿⣄⣤⣼⣿⣷⣴⣾⣿⡿⠿⠟⠋⠀⠀⠀⠀⠀⠀⣿⡇⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠙⠻⢿⣶⣤⣈⠉⠓⠦⣄⣉⠑⠲⢤⣄⡀⠀⠀⠀⠀⠀⠉⠉⠉⠉⠉⠉⠉⠉⠉⠉⠉⠉⠉⠀⠀⠀⠀⠀⠀⣠⠆⠀⠀⡄⠀⠀⢹⡇⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠛⠿⣷⣶⣤⣀⠉⠑⠒⠤⢬⣉⣓⠲⠤⠤⣀⣀⣀⣀⣀⣀⣀⣀⠀⠀⠀⠀⠀⠀⠀⢀⣀⣠⠴⠚⠁⠀⠀⣠⡇⠀⠀⢸⣇⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠙⠿⢿⣷⣦⣄⠀⠀⠈⠉⠉⠓⠲⠶⠤⢤⣤⣄⣈⣉⡉⠉⠉⠉⠉⠉⠉⠉⠀⠀⠀⠀⣀⡴⠚⠁⠀⠀⠀⢸⣿⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠙⠻⢿⣶⣦⣄⡀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠉⠉⠉⠉⠉⠉⠉⠉⠉⠉⠉⠁⠀⠀⠀⠀⠀⣠⣿⠏⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠙⠻⠿⣿⣶⣦⣤⣤⣀⣀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣠⣾⡿⠋⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠉⠙⠛⠻⠿⢿⣶⣶⣦⣤⣤⣤⣀⣀⣀⣀⣀⣠⣤⣤⣶⣿⣟⠋⠀⠀⠀⠀⠀`;
export const lockPage = () => new Response(LOCK_ART, { status:403, headers:FORBID_HEADERS });

// พฤติกรรมไม่เหมือนเบราว์เซอร์จริง (ใช้กับ "หน้าเว็บ" และ /api ฝั่งเว็บเท่านั้น ไม่ใช้กับ executor)
// - เบราว์เซอร์จริงขึ้นต้น UA ด้วย Mozilla/ และส่ง Accept-Language เสมอ
// - Chrome (บน https) ส่ง Sec-Fetch-* ทุกคำขอ เครื่องมือที่ปลอม UA เป็น Chrome มักไม่ส่ง
export function looksAutomated(req){
  const h = req.headers, ua = h.get('user-agent')||'';
  if(!/^mozilla\//i.test(ua)) return true;
  if(!h.get('accept-language')) return true;
  if(process.env.NODE_ENV==='production' && /chrome\//i.test(ua) && !h.get('sec-fetch-mode')) return true;
  return false;
}
