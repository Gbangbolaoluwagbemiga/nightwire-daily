// Renders the caption overlays (transparent PNGs), the stage background and the closing card at 1920x1080.
const { chromium } = require('/Users/mac/.npm/_npx/8922b7802a35a3dc/node_modules/playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const DIR = __dirname;
const L = JSON.parse(fs.readFileSync(path.join(DIR, 'lines.json'), 'utf8'));
const FONTS = 'file:///Users/mac/Projects/nightwire-daily/public/fonts';
const PHONE = { x: 300, y: 50, w: 452, h: 980 }; // where the phone video sits
const head = `<meta charset="utf-8"><style>
@font-face{font-family:'Black Ops One';src:url(${FONTS}/black-ops-one-latin-400-normal.woff2)}
@font-face{font-family:'JetBrains Mono';font-weight:800;src:url(${FONTS}/jetbrains-mono-latin-800-normal.woff2)}
@font-face{font-family:'Space Grotesk';font-weight:500;src:url(${FONTS}/space-grotesk-latin-500-normal.woff2)}
@font-face{font-family:'Space Grotesk';font-weight:700;src:url(${FONTS}/space-grotesk-latin-700-normal.woff2)}
*{box-sizing:border-box}html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:transparent;color:#e8eef7;font-family:'Space Grotesk',sans-serif}
.lbl{font-family:'JetBrains Mono',monospace;font-weight:800;letter-spacing:.24em;color:#ffd27a}
.lbl i{display:inline-block;width:10px;height:10px;border-radius:50%;background:#ff4d4d;box-shadow:0 0 12px #ff4d4d;margin-right:14px;vertical-align:2px}
</style>`;
const esc = (s) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);
const dots = (id) => { const n = L.filter((l) => l.scene !== 'close'); return `<div class="dots">${n.map((l) => `<span class="${l.id === id ? 'on' : l.id < id ? 'done' : ''}"></span>`).join('')}</div>`; };

// background behind the phone: night sky, a horizon glow, faint grid
const bg = `${head}<body style="background:#04070d"><canvas id="c" width="1920" height="1080"></canvas><script>
const c=document.getElementById('c'),g=c.getContext('2d');
let gr=g.createLinearGradient(0,0,0,1080);gr.addColorStop(0,'#03060c');gr.addColorStop(.62,'#0a1222');gr.addColorStop(1,'#1d1306');g.fillStyle=gr;g.fillRect(0,0,1920,1080);
let rg=g.createRadialGradient(526,1080,40,526,1080,900);rg.addColorStop(0,'rgba(255,150,40,.22)');rg.addColorStop(1,'rgba(255,150,40,0)');g.fillStyle=rg;g.fillRect(0,0,1920,1080);
let rg2=g.createRadialGradient(1380,300,20,1380,300,900);rg2.addColorStop(0,'rgba(80,120,255,.10)');rg2.addColorStop(1,'rgba(80,120,255,0)');g.fillStyle=rg2;g.fillRect(0,0,1920,1080);
g.strokeStyle='rgba(148,178,214,.05)';g.lineWidth=1;for(let x=0;x<1920;x+=48){g.beginPath();g.moveTo(x,0);g.lineTo(x,1080);g.stroke()}for(let y=0;y<1080;y+=48){g.beginPath();g.moveTo(0,y);g.lineTo(1920,y);g.stroke()}
let s=7;const r=()=>(s=(s*16807)%2147483647)/2147483647;for(let i=0;i<220;i++){g.globalAlpha=.2+r()*.6;g.fillStyle='#cfe0ff';const z=r()*1.8+.4;g.fillRect(r()*1920,r()*700,z,z)}
</script></body>`;

// phone scenes: bezel with a screen hole + the caption column on the right
function phoneCard(l) {
  const { x, y, w, h } = PHONE, b = 14;
  return `${head}<style>
  .bezel{position:absolute;left:${x - b}px;top:${y - b}px;width:${w + 2 * b}px;height:${h + 2 * b}px;border-radius:58px;
    box-shadow:0 0 0 2px #2b3446 inset, 0 0 0 ${b}px #0b0f17 inset, 0 40px 120px rgba(0,0,0,.65), 0 0 0 1px rgba(255,210,94,.18);}
  .mask{position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:44px;box-shadow:0 0 0 40px #0b0f17;}
  .col{position:absolute;left:880px;top:0;width:900px;height:1080px;display:flex;flex-direction:column;justify-content:center}
  .lbl{font-size:22px;margin-bottom:26px}
  .txt{font-size:50px;line-height:1.22;font-weight:700;letter-spacing:-.01em;text-wrap:balance}
  .dots{display:flex;gap:10px;margin-top:46px}.dots span{width:34px;height:5px;border-radius:9px;background:rgba(255,255,255,.12)}.dots .done{background:rgba(255,210,94,.45)}.dots .on{background:#ffd27a;box-shadow:0 0 12px rgba(255,210,94,.6)}
  .foot{position:absolute;left:880px;bottom:58px;font-family:'JetBrains Mono',monospace;font-weight:800;font-size:16px;letter-spacing:.18em;color:#8b9bb2}
  .foot b{color:#e8eef7}
  </style><body><div class="mask"></div><div class="bezel"></div>
  <div class="col"><div class="lbl"><i></i>${esc(l.label)}</div><div class="txt">${esc(l.text)}</div>${dots(l.id)}</div>
  <div class="foot"><b>NIGHTWIRE DAILY</b> · A DAILY GAME FOR THE WHOLE SUBREDDIT</div></body>`;
}
// full-screen scenes: a caption band at the bottom
function bandCard(l) {
  return `${head}<style>
  .side{position:absolute;left:0;top:0;bottom:0;width:860px;background:linear-gradient(90deg,rgba(3,6,12,.78),rgba(3,6,12,.55) 70%,rgba(3,6,12,0))}
  .in{position:absolute;left:96px;top:0;bottom:0;width:640px;display:flex;flex-direction:column;justify-content:center}
  .lbl{font-size:20px;margin-bottom:24px}
  .txt{font-size:46px;line-height:1.22;font-weight:700;text-wrap:balance;text-shadow:0 2px 18px rgba(0,0,0,.8)}
  .dots{display:flex;gap:10px;margin-top:40px}.dots span{width:30px;height:5px;border-radius:9px;background:rgba(255,255,255,.14)}.dots .done{background:rgba(255,210,94,.45)}.dots .on{background:#ffd27a;box-shadow:0 0 12px rgba(255,210,94,.6)}
  </style><body><div class="side"></div><div class="in"><div class="lbl"><i></i>${esc(l.label)}</div><div class="txt">${esc(l.text)}</div>${dots(l.id)}</div></body>`;
}
function closeCard() {
  return `${head}<style>
  body{background:radial-gradient(70% 70% at 50% 45%,#13213a,#04070d 70%)}
  .w{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
  h1{margin:0;font-family:'Black Ops One',monospace;font-weight:400;font-size:150px;letter-spacing:.06em;line-height:1;background:linear-gradient(180deg,#fff,#8ea3bb);-webkit-background-clip:text;background-clip:text;color:transparent}
  .tag{margin-top:22px;font-family:'JetBrains Mono',monospace;font-weight:800;font-size:30px;letter-spacing:.34em;color:#ffd27a;text-shadow:0 0 22px rgba(255,170,60,.5)}
  .p{margin-top:70px;font-size:40px;font-weight:500;color:#c9d4e3;max-width:1300px}
  .p b{color:#fff}
  .ty{margin-top:70px;font-size:34px;font-weight:700;letter-spacing:.02em}
  .rule{width:120px;height:3px;background:#ffd27a;margin-top:60px;box-shadow:0 0 14px rgba(255,210,94,.6)}
  </style><body><div class="w"><h1>NIGHTWIRE</h1><div class="tag">MATCH BY DAY // FIGHT BY NIGHT</div>
  <div class="p">It turns a game you play alone into <b>a daily squad for the whole subreddit.</b></div><div class="rule"></div><div class="ty">Thank you for watching.</div></div></body>`;
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/Users/mac/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell' });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const shot = async (html, out, transparent) => {
    const f = path.join(DIR, 'cap', '_tmp.html'); fs.writeFileSync(f, html);
    await page.goto('file://' + f); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(DIR, 'cap', out), omitBackground: transparent });
  };
  await shot(bg, 'bg.png', false);
  for (const l of L) {
    if (l.scene === 'close') await shot(closeCard(), `${l.id}.png`, false);
    else if (l.scene.startsWith('splash')) await shot(bandCard(l), `${l.id}.png`, true);
    else await shot(phoneCard(l), `${l.id}.png`, true);
  }
  await browser.close();
  fs.writeFileSync(path.join(DIR, 'phone.json'), JSON.stringify(PHONE));
  console.log('cards done');
})();
