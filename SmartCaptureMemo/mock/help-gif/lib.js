const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs'), path = require('path');
const URL = 'file:///home/user/Claude/SmartCaptureMemo/index.html';
const VW = 1000, VH = 720;

// ページに入れるもの: ダミー会議画面の共有・疑似カーソル・PiP無効化・ライトテーマ
function initScript(){
  const SLIDES = [
    { t: '前回の振り返り', c: '#2f6fed', b: ['アクション項目 3件中 2件完了', '残り: 見積もりの取得', '次回の日程: 来週水曜'] },
    { t: '進捗報告', c: '#1f9254', b: ['設計: 80% 完了', '実装: 45% 完了', 'テスト計画: 作成中'] },
    { t: '課題と対策', c: '#c2410c', b: ['部材の納期遅延リスク', '代替品の比較検討を開始', '次回までに見積もりを取得'] },
  ];
  window.__SLIDES = SLIDES;
  window.__drawSlide = (g, i, x, y, w, h) => {
    const s = SLIDES[i % SLIDES.length];
    g.fillStyle = '#ffffff'; g.fillRect(x, y, w, h);
    g.fillStyle = s.c; g.fillRect(x, y, w, h * 0.16);
    g.fillStyle = '#fff'; g.font = `bold ${h * 0.08}px sans-serif`; g.textBaseline = 'middle'; g.fillText(s.t, x + w * 0.05, y + h * 0.08);
    g.fillStyle = '#222'; g.font = `${h * 0.055}px sans-serif`;
    s.b.forEach((t, k) => g.fillText('・' + t, x + w * 0.06, y + h * (0.3 + k * 0.13)));
    [0.8, 0.45, 0.25].forEach((v, k) => { g.fillStyle = '#e5e7eb'; g.fillRect(x + w * 0.66, y + h * (0.28 + k * 0.13), w * 0.28, h * 0.04); g.fillStyle = s.c; g.fillRect(x + w * 0.66, y + h * (0.28 + k * 0.13), w * 0.28 * v, h * 0.04); });
  };
  window.__slide = 0;
  const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 800;
  const draw = () => {
    const g = cv.getContext('2d');
    g.fillStyle = '#1f1f1f'; g.fillRect(0, 0, 1280, 800);
    g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, 1280, 40); g.fillStyle = '#bbb'; g.font = '16px sans-serif'; g.textBaseline = 'middle'; g.fillText('オンライン会議 — 画面共有中', 20, 20);
    window.__drawSlide(g, window.__slide, 40, 80, 880, 495);
    ['#3b4a5c', '#5a3b4a', '#3b5a4a', '#4a4a3b'].forEach((c, k) => { g.fillStyle = c; g.fillRect(960, 80 + k * 128, 280, 116); g.fillStyle = '#c9a27e'; g.beginPath(); g.arc(1100, 138 + k * 128, 30, 0, 7); g.fill(); });
    g.fillStyle = '#2a2a2a'; g.fillRect(40, 600, 880, 170); g.fillStyle = '#aaa'; g.font = '16px sans-serif';
    g.fillText('Aさん: 資料ありがとうございます', 60, 640); g.fillText('Bさん: 次のページお願いします', 60, 672);
  };
  setInterval(draw, 100); draw();
  navigator.mediaDevices.getDisplayMedia = async () => { draw(); const st = cv.captureStream(10); return st; };
  try{ delete window.documentPictureInPicture; }catch(e){}
  Object.defineProperty(window, 'documentPictureInPicture', { value: undefined, configurable: true });
  try{ localStorage.setItem('smart-capture-memo-theme', 'light'); }catch(e){}
  // 疑似カーソル(矢印)とクリックの波紋
  const addCursor = () => {
    if(document.getElementById('__cur')) return;
    const st = document.createElement('style');
    st.textContent = `#__cur{position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transform:translate(-2px,-1px)}
      .__rip{position:fixed;z-index:2147483646;pointer-events:none;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:3px solid rgba(239,68,68,.9);animation:__r .5s ease-out forwards}
      @keyframes __r{from{transform:scale(.3);opacity:1}to{transform:scale(1.3);opacity:0}}`;
    document.documentElement.appendChild(st);
    const c = document.createElement('div'); c.id = '__cur';
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M2 1 L2 18 L7 13.5 L10.5 21 L13.5 19.6 L10 12.3 L16.5 12.3 Z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    c.style.left = '-50px'; document.documentElement.appendChild(c);
    const mv = (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; };
    ['mousemove', 'pointermove', 'dragover', 'drag'].forEach((t) => window.addEventListener(t, (e) => { if(e.clientX || e.clientY) mv(e); }, true));
    window.addEventListener('pointerdown', (e) => { mv(e); const r = document.createElement('div'); r.className = '__rip'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.documentElement.appendChild(r); setTimeout(() => r.remove(), 600); }, true);
    window.__curTo = (x, y) => { c.style.left = x + 'px'; c.style.top = y + 'px'; };
    const kb = document.createElement('div'); kb.id = '__key';
    kb.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;background:rgba(17,17,17,.85);color:#fff;font:bold 20px sans-serif;padding:8px 18px;border-radius:10px;opacity:0;transition:opacity .15s';
    document.documentElement.appendChild(kb); let kt = null;
    window.__showKey = (t) => { kb.textContent = t; kb.style.opacity = '1'; clearTimeout(kt); kt = setTimeout(() => { kb.style.opacity = '0'; }, 1100); };
  };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addCursor); else addCursor();
}

async function seed(page, rows, current){
  await page.evaluate(async ({ rows, current }) => {
    const mk = (i) => { const c = document.createElement('canvas'); c.width = 880; c.height = 495; window.__drawSlide(c.getContext('2d'), i, 0, 0, 880, 495); return c.toDataURL('image/jpeg', 0.9); };
    await new Promise((res) => { const r = indexedDB.open('smart-capture-memo-db', 3); r.onsuccess = () => { const db = r.result; const tx = db.transaction('captures', 'readwrite'); const st = tx.objectStore('captures'); st.clear();
      rows.forEach((x, i) => st.put({ id: i + 1, order: i, timestamp: Date.now() - (rows.length - i) * 60000, memo: x.m || '', ...(x.s != null ? { dataURL: mk(x.s) } : { heading: x.h !== false }) }));
      tx.oncomplete = () => { db.close(); res(); }; }; });
    localStorage.setItem('smart-capture-memo-tab', 'record');
    localStorage.setItem('smart-capture-memo-export-title', '定例会議');
    if(current) localStorage.setItem('smart-capture-memo-current-section', String(current)); else localStorage.removeItem('smart-capture-memo-current-section');
  }, { rows, current });
}

async function scene(name, fn, opts = {}){
  const dir = path.join(__dirname, 'vid', name); fs.rmSync(dir, { recursive: true, force: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, recordVideo: { dir, size: { width: VW, height: VH } } });
  await ctx.addInitScript(initScript);
  const page = await ctx.newPage(); const t0 = Date.now(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(URL); await page.waitForTimeout(400);
  let tStart = 0;
  const start = async () => { await page.waitForTimeout(300); tStart = Date.now(); };
  const h = helpers(page);
  await fn(page, h, start);
  await page.waitForTimeout(1200);
  const tEnd = Date.now();
  await ctx.close(); await b.close();
  const webm = fs.readdirSync(dir).find((f) => f.endsWith('.webm'));
  const ss = (tStart - t0) / 1000, dur = (tEnd - tStart) / 1000;
  const out = `/home/user/Claude/SmartCaptureMemo/help-images/${name}.gif`;
  const w = opts.width || 800;
  execSync(`ffmpeg -y -loglevel error -ss ${ss} -t ${dur} -i ${dir}/${webm} -vf "fps=10,scale=${w}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" ${out}`);
  console.log(name, 'errors', errs, 'size', (fs.statSync(out).size / 1024 | 0) + 'KB', 'dur', dur.toFixed(1));
}

function helpers(page){
  const center = async (sel) => { const bb = await page.locator(sel).first().boundingBox(); return [bb.x + bb.width / 2, bb.y + bb.height / 2]; };
  const move = async (x, y, steps = 15) => { await page.mouse.move(x, y, { steps }); };
  return {
    center, move,
    wait: (ms) => page.waitForTimeout(ms),
    show: (t) => page.evaluate((t) => window.__showKey(t), t),
    click: async (sel, opt = {}) => { const [x, y] = opt.pos || await center(sel); await move(x, y); await page.waitForTimeout(150); if(opt.label) await page.evaluate((t) => window.__showKey(t), opt.label); if(opt.mod) await page.keyboard.down(opt.mod); await page.mouse.click(x, y, { clickCount: opt.count || 1 }); if(opt.mod) await page.keyboard.up(opt.mod); await page.waitForTimeout(opt.after ?? 400); },
    drag: async (from, to, opt = {}) => { await move(...from); await page.waitForTimeout(150); await page.mouse.down(); await page.mouse.move(from[0] + 4, from[1] + 6, { steps: 3 }); await page.waitForTimeout(opt.hold ?? 200); await page.mouse.move(...to, { steps: opt.steps || 25 }); await page.mouse.move(to[0] + 1, to[1] + 1, { steps: 3 }); await page.waitForTimeout(opt.pause ?? 300); await page.mouse.up(); await page.waitForTimeout(opt.after ?? 500); },
    type: async (t) => { await page.keyboard.type(t, { delay: 90 }); },
    key: async (k, after = 400, label) => { await page.evaluate((t) => window.__showKey(t), label || k.replace('Control', 'Ctrl')); await page.waitForTimeout(250); await page.keyboard.press(k); await page.waitForTimeout(after); },
  };
}
module.exports = { scene, seed };
