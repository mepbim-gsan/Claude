// SmartCaptureMemo 回帰テスト(Playwright)。使い方: node mock/test/run.js [テスト名の一部]
// 画面共有はダミーの会議画面(canvas)に差し替え。保存先フォルダの試験は OPFS を使うため http で配信して行う
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const FILE_URL = 'file://' + ROOT + '/index.html';
const OUT = path.join(require('os').tmpdir(), 'scm-test'); fs.mkdirSync(OUT, { recursive: true });

function initScript(){
  const SLIDES = [['前回の振り返り', '#2f6fed'], ['進捗報告', '#1f9254'], ['課題と対策', '#c2410c']];
  window.__slide = 0;
  window.__drawSlide = (g, i, x, y, w, h) => {
    const [t, c] = SLIDES[i % 3];
    g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.fillStyle = c; g.fillRect(x, y, w, h * 0.16);
    g.fillStyle = '#fff'; g.font = `bold ${h * 0.08}px sans-serif`; g.textBaseline = 'middle'; g.fillText(t, x + w * 0.05, y + h * 0.08);
    g.fillStyle = '#222'; g.font = `${h * 0.055}px sans-serif`; ['項目その1', '項目その2', '項目その3'].forEach((s, k) => g.fillText('・' + s + ' ' + i, x + w * 0.06, y + h * (0.3 + k * 0.13)));
  };
  const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 800;
  const draw = () => { const g = cv.getContext('2d'); g.fillStyle = '#1f1f1f'; g.fillRect(0, 0, 1280, 800); window.__drawSlide(g, window.__slide, 40, 80, 880, 495); ['#3b4a5c', '#5a3b4a', '#3b5a4a'].forEach((c, k) => { g.fillStyle = c; g.fillRect(960, 80 + k * 128, 280, 116); }); };
  setInterval(draw, 100); draw();
  navigator.mediaDevices.getDisplayMedia = async () => { draw(); return cv.captureStream(10); };
}

// ---------- 小さなテストの枠組み ----------
const tests = [];
const test = (name, fn, opts = {}) => tests.push({ name, fn, opts });
class Fail extends Error {}
const ok = (cond, msg) => { if(!cond) throw new Fail(msg); };
const eq = (a, b, msg) => { const A = JSON.stringify(a), B = JSON.stringify(b); if(A !== B) throw new Fail(`${msg}: ${A} ≠ ${B}`); };

async function openPage(browser, url = FILE_URL){
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(initScript);
  if(url.startsWith('http')) await ctx.addInitScript(() => { window.__SCM_PDFJS_BASE__ = location.origin + '/__pdfjs/'; });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if(m.type() === 'error' && !/保存先フォルダへの書き込みに失敗|書き込みの書き出しに失敗/.test(m.text())) errors.push(m.text()); });
  await page.goto(url); await page.waitForTimeout(400);
  page.errors = errors;
  return { ctx, page };
}
// 記録を直接入れて開き直す(rows: {m, h:false=メモ, s:スライド番号=画像})
async function seed(page, rows, extra = {}){
  await page.evaluate(async ({ rows, extra }) => {
    const mk = (i) => { const c = document.createElement('canvas'); c.width = 880; c.height = 495; window.__drawSlide(c.getContext('2d'), i, 0, 0, 880, 495); return c.toDataURL('image/jpeg', 0.9); };
    await new Promise((res) => { const r = indexedDB.open('smart-capture-memo-db', 3); r.onsuccess = () => { const db = r.result; const tx = db.transaction('captures', 'readwrite'); const st = tx.objectStore('captures'); st.clear();
      rows.forEach((x, i) => st.put({ id: i + 1, order: i, timestamp: Date.now() - (rows.length - i) * 60000, memo: x.m || '', ...(x.s != null ? { dataURL: mk(x.s) } : { heading: x.h !== false }) }));
      tx.oncomplete = () => { db.close(); res(); }; }; });
    localStorage.setItem('smart-capture-memo-tab', 'record');
    Object.entries(extra).forEach(([k, v]) => v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v));
  }, { rows, extra });
  await page.reload(); await page.waitForTimeout(500);
}
const list = (page) => page.evaluate(() => [...document.querySelectorAll('#captureList > .item')].map((d) => (d.querySelector('img') ? '[' : '') + d.querySelector('textarea').value + (d.querySelector('img') ? ']' : '')).join(','));
const dbAll = (page) => page.evaluate(() => new Promise((res) => { const r = indexedDB.open('smart-capture-memo-db', 3); r.onsuccess = () => { const q = r.result.transaction('captures').objectStore('captures').getAll(); q.onsuccess = () => res(q.result.sort((a, b) => a.order - b.order)); }; }));
const item = (id, sub = '') => `#captureList > .item[data-id="${id}"] ${sub}`.trim();
const maxId = (page) => page.evaluate(() => Math.max(...[...document.querySelectorAll('#captureList > .item')].map((d) => +d.dataset.id)));
async function shareAndFix(page){
  await page.evaluate(() => localStorage.setItem('smart-capture-memo-tab', 'range')); await page.reload(); await page.waitForTimeout(400);
  await page.click('#btnShareToggle'); await page.waitForTimeout(700);
  const vb = await page.locator('#video').boundingBox(); const k = Math.min(vb.width / 1280, vb.height / 800), ox = vb.x + (vb.width - 1280 * k) / 2, oy = vb.y + (vb.height - 800 * k) / 2;
  await page.mouse.dblclick(ox + 300 * k, oy + 400 * k); await page.waitForTimeout(400);
  await page.click('#btnFixRect'); await page.waitForTimeout(600);
}
async function exportHtml(page, name = 'out.html'){
  const dl = page.waitForEvent('download', { timeout: 8000 }); await page.click('#btnExport'); const d = await dl;
  const p = path.join(OUT, name); await d.saveAs(p); return p;
}
const exportData = (file) => { const h = fs.readFileSync(file, 'utf8'); return { data: JSON.parse(h.match(/var DATA = (\[.*?\]);\n/s)[1]), meta: JSON.parse(h.match(/var META = (\{.*?\});\n/s)[1]) }; };

// PDF.js(本番は使うときに CDN から読み込む)をテスト用に npm から取ってきて、内蔵サーバーから配る
function ensurePdfjs(){
  const dir = path.join(OUT, 'pdfjs', 'package', 'build');
  if(!fs.existsSync(path.join(dir, 'pdf.min.mjs'))){
    const { execSync } = require('child_process'); const d = path.join(OUT, 'pdfjs'); fs.mkdirSync(d, { recursive: true });
    execSync('npm pack pdfjs-dist@4.10.38 --silent', { cwd: d }); execSync('tar -xzf pdfjs-dist-4.10.38.tgz', { cwd: d });
  }
  return dir;
}

// ---------- テスト ----------
test('起動: エラーなし・空の一覧・バージョン表記', async ({ page }) => {
  await seed(page, []);
  ok(/まだキャプチャがありません/.test(await page.textContent('#captureList')), '空の表示');
  ok(/^v\d\d_\d{4}-\d\d-\d\d/.test((await page.textContent('#verLabel')).trim()), 'バージョン表記');
});

test('範囲: 共有→スライド検出→範囲固定→記録タブ', async ({ page }) => {
  await shareAndFix(page);
  ok(await page.locator('#page-record.active').count() === 1, '記録タブへ移る');
  ok(/固定中/.test(await page.textContent('#shareChip')), 'チップが固定中: ' + await page.textContent('#shareChip'));
});

test('撮影: ボタン・Space で現在の見出しへ追加、行選択中はその直後', async ({ page }) => {
  await seed(page, [{ m: 'A' }, { m: 'B' }], { 'smart-capture-memo-current-section': '1' });
  await shareAndFix(page);
  await page.click('#btnCapture'); await page.waitForTimeout(700);
  eq(await list(page), 'A,[],B', 'ボタンで現在の見出し A の末尾');
  await page.keyboard.press('Space'); await page.waitForTimeout(700);
  eq(await list(page), 'A,[],[],B', 'Space で A の末尾');
  const id = await maxId(page); await page.click(item(id, '.memoPreview')); await page.keyboard.type('メモ1'); await page.keyboard.press('Control+Enter'); await page.waitForTimeout(300);
  await page.keyboard.press('Space'); await page.waitForTimeout(700);
  eq(await list(page), 'A,[],[メモ1],[],B', '行選択中は直後');
  const rec = await dbAll(page); ok(rec.filter((r) => r.dataURL).every((r) => r.dataURL.startsWith('data:image/jpeg')), '画像はJPEGで保存');
});

test('見出し: Enter で連続作成・空Enterで終了・複数行の貼り付けで分割', async ({ page }) => {
  await seed(page, []);
  await page.click('#btnAddNote'); await page.waitForTimeout(400); await page.keyboard.type('議題1'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  await page.keyboard.type('議題2'); await page.keyboard.press('Enter'); await page.waitForTimeout(200); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  eq(await list(page), '議題1,議題2', 'Enter で連続作成');
  await page.click('#btnAddNote'); await page.waitForTimeout(400);
  await page.evaluate(() => { const ta = document.activeElement; const dt = new DataTransfer(); dt.setData('text/plain', '議題3\n議題4\n議題5'); ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await page.waitForTimeout(500);
  eq(await list(page), '議題1,議題2,議題3,議題4,議題5', '貼り付けで分割');
});

test('メモ: 入力が保存され再読み込みで残る・Ctrl+Z で戻る', async ({ page }) => {
  await seed(page, [{ m: '見出し' }, { s: 0, m: '' }]);
  await page.click(item(2, '.memoPreview')); await page.keyboard.type('**太字**のメモ'); await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  ok(await page.locator(item(2, '.memoPreview b')).count() === 1, '太字で表示');
  await page.reload(); await page.waitForTimeout(500);
  eq(await page.inputValue(item(2, 'textarea')), '**太字**のメモ', '再読み込み後も残る');
});

test('メモの貼り付け: 色・太字などは残し、大きさ・フォントなどは捨てる', async ({ page }) => {
  await seed(page, [{ m: '見出し' }, { s: 0, m: '' }]);
  const paste = async (html) => {
    await page.click(item(2, '.memoPreview')); await page.waitForTimeout(150);
    await page.evaluate((html) => { const ta = document.activeElement; ta.value = ''; const dt = new DataTransfer(); dt.setData('text/html', html); dt.setData('text/plain', 'x'); ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, html);
    await page.waitForTimeout(150); const v = await page.inputValue(item(2, 'textarea')); await page.keyboard.press('Escape'); await page.waitForTimeout(300); return v;
  };
  eq(await paste('<p style="font-size:24px;font-family:Meiryo">通常<b>太字</b><span style="color:#c00000">赤字</span><span style="background:yellow">黄色</span><u>下線</u><s>消</s> <a href="https://example.com">リンク</a></p><p>2行目<span style="color:#0070c0;font-size:30px">青</span><span style="color:#808080">灰</span></p>'),
    '通常**太字**[赤字]{red}==黄色==__下線__~~消~~ [リンク](https://example.com)\n2行目[青]{blue}灰', 'Web/Word 風');
  ok(await page.locator(item(2, '.memoPreview b')).count() === 1 && await page.locator(item(2, '.memoPreview .memo-col-red')).count() === 1, '装飾つきで表示');
  ok(!(await page.innerHTML(item(2, '.memoPreview'))).includes('font-size'), '大きさは残らない');
  eq(await paste('<style>.xl1{color:#00B050;font-weight:700} .xl2{font-size:18pt}</style><table><tr><td class="xl1">緑太</td><td class="xl2">普通</td></tr></table>'), '[**緑太**]{green} 普通', 'class の装飾(Excel 風)');
  eq(await paste('<img src="x" onerror="window.__x=1"><script>window.__y=1<\/script><div onclick="1">テキスト</div>'), 'テキスト', '画像・スクリプトは捨てる');
  eq(await page.evaluate(() => [window.__x, window.__y]), [null, null], 'スクリプトが動かない');
  await page.click(item(2, '.memoPreview')); await page.waitForTimeout(150);
  await page.evaluate(() => { const ta = document.activeElement; ta.value = ''; ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true, bubbles: true }));
    const dt = new DataTransfer(); dt.setData('text/html', '<b>太字</b>'); dt.setData('text/plain', '太字'); const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); ta.dispatchEvent(ev); window.__plainDefault = !ev.defaultPrevented; });
  eq(await page.evaluate(() => window.__plainDefault), true, 'Ctrl+Shift+V は変換しない(ブラウザの文字だけ貼り付けに任せる)');
});

test('メモの装飾: 改行をまたぐ装飾(==1行目〜2行目==)が一覧・書き出しHTMLとも行ごとに効く', async ({ page, ctx }) => {
  await seed(page, [{ m: '==AAA\nBBB==', h: false }, { m: '**太字\n続き**と普通', h: false }, { m: 'file__name\nx__y', h: false }]);
  const marks = await page.evaluate(() => [...document.querySelectorAll('#captureList .memoPreview')].map((d) => d.querySelectorAll('mark,b,u').length));
  eq(marks, [2, 2, 0], '一覧のプレビュー');
  const f = await exportHtml(page, 'ml.html');
  const p2 = await ctx.newPage(); const errs = []; p2.on('pageerror', (e) => errs.push(e.message));
  await p2.goto('file://' + f); await p2.waitForTimeout(500);
  const txt = await p2.evaluate(() => document.body.innerHTML);
  ok((txt.match(/<mark>AAA<\/mark>/g) || []).length >= 1 && (txt.match(/<mark>BBB<\/mark>/g) || []).length >= 1, '書き出しHTMLでもマーカー');
  ok(/<b>続き<\/b>/.test(txt), '書き出しHTMLでも太字'); eq(errs, [], '書き出しHTMLのエラー');
});

test('メモの装飾: ショートカット(Ctrl+B・Ctrl+Shift+H・Alt+1・Ctrl+\\)', async ({ page }) => {
  await seed(page, [{ m: '見出し' }, { s: 0, m: '' }]);
  await page.click(item(2, '.memoPreview')); await page.waitForTimeout(200);
  await page.keyboard.type('重要'); await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b'); await page.waitForTimeout(100);
  eq(await page.inputValue(item(2, 'textarea')), '**重要**', 'Ctrl+B で太字');
  await page.keyboard.press('Control+a'); await page.keyboard.press('Alt+1'); await page.waitForTimeout(100);
  eq(await page.inputValue(item(2, 'textarea')), '[**重要**]{red}', 'Alt+1 で赤');
  await page.keyboard.press('Control+a'); await page.keyboard.press('Control+Shift+H'); await page.waitForTimeout(100);
  eq(await page.inputValue(item(2, 'textarea')), '==[**重要**]{red}==', 'Ctrl+Shift+H でマーカー');
  await page.keyboard.press('Control+a'); await page.keyboard.press('Control+Backslash'); await page.waitForTimeout(100);
  eq(await page.inputValue(item(2, 'textarea')), '重要', 'Ctrl+\\ でクリア');
  ok(/\n⌨ ショートカット: Ctrl\+\\$/.test(await page.getAttribute(item(2, '[data-memo-action="clear"]'), 'title')), 'クリアの説明の次の行にキー');
  eq(await page.getAttribute(item(2, '[data-memo-action="bold"]'), 'title'), '太字\n⌨ ショートカット: Ctrl+B', '太字の説明');
});

test('並び替え: Shift+Alt(行・見出しはセクションごと・選択なしは現在の見出し)と Ctrl+Z', async ({ page }) => {
  await seed(page, [{ m: 'H1' }, { s: 0, m: 'a' }, { m: 'H2' }, { s: 1, m: 'b' }, { m: 'H3' }], { 'smart-capture-memo-current-section': '5' });
  await page.click(item(4, '.drag-handle')); await page.keyboard.press('Shift+Alt+ArrowUp'); await page.waitForTimeout(400);
  eq(await list(page), 'H1,[a],[b],H2,H3', '行を1つ上へ');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(400);
  eq(await list(page), 'H1,[a],H2,[b],H3', 'Ctrl+Z');
  await page.click(item(3, '.drag-handle')); await page.keyboard.press('Shift+Alt+ArrowUp'); await page.waitForTimeout(400);
  eq(await list(page), 'H2,[b],H1,[a],H3', '見出しはセクションごと');
  await page.click(item(1, '.meta')); await page.keyboard.press('Shift+Alt+ArrowDown'); await page.waitForTimeout(400);
  eq(await list(page), 'H2,[b],H3,H1,[a]', '余白クリックした見出しを動かす');
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('Shift+Alt+ArrowUp'); await page.waitForTimeout(400);
  eq(await list(page), 'H3,H2,[b],H1,[a]', '選択なしは現在の見出し(H3)');
  await page.reload(); await page.waitForTimeout(500);
  eq(await list(page), 'H3,H2,[b],H1,[a]', '再読み込みで保持');
});

test('並び替え: 見出しのドラッグ(一時的にたたむ)と目次のドラッグ', async ({ page }) => {
  await seed(page, [{ m: 'H1' }, { s: 0, m: 'a' }, { m: 'H2' }, { s: 1, m: 'b' }, { m: 'H3' }, { s: 2, m: 'c' }]);
  await page.click(item(3, '.btn-fold')); await page.waitForTimeout(300); // H2 を閉じておく
  const h = await page.locator(item(5, '.drag-handle')).boundingBox();
  await page.mouse.move(h.x + 5, h.y + 5); await page.mouse.down(); await page.mouse.move(h.x + 8, h.y - 5, { steps: 4 }); await page.waitForTimeout(400);
  const hidden = await page.evaluate(() => [...document.querySelectorAll('#captureList > .item')].filter((d) => d.hidden).length);
  eq(hidden, 3, 'ドラッグ中は中身が全部隠れる');
  const t = await page.locator(item(3)).boundingBox(); await page.mouse.move(t.x + 30, t.y + 4, { steps: 15 }); await page.mouse.move(t.x + 31, t.y + 3, { steps: 3 }); await page.waitForTimeout(300); await page.mouse.up(); await page.waitForTimeout(500);
  eq(await list(page), 'H1,[a],H3,[c],H2,[b]', 'H3 を H2 の前へ');
  const hid2 = await page.evaluate(() => [...document.querySelectorAll('#captureList > .item')].filter((d) => d.hidden).map((d) => d.querySelector('textarea').value));
  eq(hid2, ['b'], '開閉状態が元に戻る(H2 だけ閉じたまま)');
  const lb = await page.locator('#tocLines').boundingBox(); await page.mouse.move(lb.x + 8, lb.y + lb.height / 2); await page.waitForTimeout(300); // 右端の線に乗せて目次を開く
  const a = await page.locator('#tocList a[data-id="1"]').boundingBox(), l = await page.locator('#tocList a[data-id="3"]').boundingBox();
  await page.mouse.move(a.x + 20, a.y + 5); await page.mouse.down(); await page.mouse.move(a.x + 22, a.y + 9, { steps: 3 }); await page.mouse.move(l.x + 20, l.y + l.height - 3, { steps: 15 }); await page.mouse.move(l.x + 21, l.y + l.height - 2, { steps: 3 }); await page.waitForTimeout(300);
  ok(/「H1」を「H2」の後ろへ/.test(await page.textContent('#tocDropTip')) && await page.isVisible('#tocDropTip'), '移動先の吹き出し: ' + await page.textContent('#tocDropTip'));
  await page.mouse.up(); await page.waitForTimeout(500);
  eq(await list(page), 'H3,[c],H2,[b],H1,[a]', '目次で H1 を末尾へ');
});

test('目次: 右端の線・マウスを乗せて開く・クリックで移動・📌で固定(状態を保持)', async ({ page }) => {
  await seed(page, [{ m: 'H1' }, { s: 0, m: 'a' }, { m: 'H2' }, { m: 'H3' }], { 'smart-capture-memo-toc-pinned': null, 'smart-capture-memo-current-section': '1' });
  eq(await page.locator('#tocLines i').count(), 3, '見出しの数だけ線');
  eq(await page.getAttribute('#tocLines i.active', 'data-id'), '1', '今の見出しの線が強調');
  ok(!(await page.isVisible('#tocList')), 'ふだんは目次の一覧は閉じている');
  const lb = await page.locator('#tocLines').boundingBox(); await page.mouse.move(lb.x + 8, lb.y + lb.height / 2); await page.waitForTimeout(300);
  ok(await page.isVisible('#tocList'), 'マウスを乗せると開く');
  await page.mouse.move(300, 400); await page.waitForTimeout(300); ok(!(await page.isVisible('#tocList')), '離れると閉じる');
  await page.mouse.move(lb.x + 8, lb.y + lb.height / 2); await page.waitForTimeout(300); await page.click('#tocList a[data-id="4"]'); await page.mouse.move(300, 400); await page.waitForTimeout(400);
  eq(await page.getAttribute('#tocLines i.active', 'data-id'), '4', '目次のクリックでその見出しが現在に(線も切り替わる)');
  await page.mouse.move(lb.x + 8, lb.y + lb.height / 2); await page.waitForTimeout(300); await page.click('#btnTocPin');
  await page.mouse.move(300, 400); await page.waitForTimeout(300); ok(await page.isVisible('#tocList'), '📌で開いたまま');
  await page.reload(); await page.waitForTimeout(400); ok(await page.isVisible('#tocList'), '再読み込み後も固定');
  await seed(page, [{ s: 0, m: 'a' }]); ok(!(await page.isVisible('#tocRail')), '見出しが無ければ目次を出さない');
});

test('複数選択: Ctrl/Shift クリック・見出しへ移動・まとめて削除・Ctrl+Z・クリックで解除', async ({ page }) => {
  await seed(page, [{ m: 'H1' }, { s: 0, m: 'a' }, { s: 1, m: 'b' }, { s: 2, m: 'c' }, { m: 'H2' }]);
  await page.click(item(2, '.meta')); await page.click(item(3, '.meta'), { modifiers: ['Control'] }); await page.waitForTimeout(200);
  eq(await page.textContent('#multiSelCount'), '2', '行選択中の行も含めて2件');
  await page.keyboard.press('Escape'); await page.click(item(2, '.meta')); await page.click(item(4, '.meta'), { modifiers: ['Shift'] }); await page.waitForTimeout(200);
  eq(await page.textContent('#multiSelCount'), '3', '行選択中の行から Shift で範囲');
  await page.selectOption('#multiSelMove', '5'); await page.waitForTimeout(500);
  eq(await list(page), 'H1,H2,[a],[b],[c]', '見出しへ移動');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(400);
  eq(await list(page), 'H1,[a],[b],[c],H2', 'Ctrl+Z');
  await page.click('#btnMultiSelDel'); await page.waitForTimeout(500);
  eq(await list(page), 'H1,H2', 'まとめて削除');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(500);
  eq(await list(page), 'H1,[a],[b],[c],H2', '削除を Ctrl+Z');
  await page.click(item(2, '.meta'), { modifiers: ['Control'] }); ok(await page.isVisible('#multiSelBar'), 'バー表示');
  await page.click('#exportTitle'); await page.waitForTimeout(200); ok(!(await page.isVisible('#multiSelBar')), '他をクリックで解除');
});

test('画像の編集: 矢印・端点の調整・ぼかし・トリミング・完了で保存・一覧の Ctrl+Z', async ({ page }) => {
  await seed(page, [{ m: 'H' }, { s: 2, m: 'x' }]);
  await page.click(item(2, '.btn-crop')); await page.waitForTimeout(600);
  const P = (x, y) => page.evaluate(([x, y]) => { const c = document.getElementById('edCanvas'), r = c.getBoundingClientRect(); return [r.left + x * r.width / c.width, r.top + y * r.height / c.height]; }, [x, y]);
  const drag = async (a, b) => { await page.mouse.move(...await P(...a)); await page.mouse.down(); await page.mouse.move(...await P(...b), { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(150); };
  await page.click('#edTools [data-tool="arrow"]'); await drag([600, 400], [500, 200]);
  await page.click('#edTools [data-tool="select"]'); await page.mouse.click(...await P(550, 300)); await page.waitForTimeout(150);
  await drag([500, 200], [400, 200]); // 先端を動かす
  await page.click('#edTools [data-tool="mosaic"]'); await drag([40, 140], [300, 180]);
  await page.click('#edTools [data-tool="crop"]'); await drag([20, 20], [860, 470]);
  await page.click('#edDone'); await page.waitForTimeout(800);
  let r = (await dbAll(page))[1];
  eq(r.annots.map((a) => a.type), ['arrow', 'mosaic'], '書き込み2つ');
  eq([Math.round(r.annots[0].x2), Math.round(r.annots[0].y2)], [400, 200], '端点の調整が保存');
  ok(r.cropRect && r.cropRect.w > 800 && r.originalDataURL, 'トリミングと元画像');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(600);
  r = (await dbAll(page))[1]; eq((r.annots || []).length, 0, '一覧の Ctrl+Z で編集を取り消し');
});

test('画像の編集: 回転(枠・文字・ぼかし)・回転したまま大きさ変更・当たり判定', async ({ page }) => {
  await seed(page, [{ m: 'H' }, { s: 1, m: 'x' }]);
  await page.click(item(2, '.btn-crop')); await page.waitForTimeout(600);
  const P = (x, y) => page.evaluate(([x, y]) => { const c = document.getElementById('edCanvas'), r = c.getBoundingClientRect(); return [r.left + x * r.width / c.width, r.top + y * r.height / c.height]; }, [x, y]);
  const k = await page.evaluate(() => { const c = document.getElementById('edCanvas'); return c.width / c.getBoundingClientRect().width; });
  const drag = async (a, b, mod) => { await page.mouse.move(...await P(...a)); if(mod) await page.keyboard.down(mod); await page.mouse.down(); await page.mouse.move(...await P(...b), { steps: 10 }); await page.mouse.up(); if(mod) await page.keyboard.up(mod); await page.waitForTimeout(150); };
  await page.click('#edTools [data-tool="rect"]'); await drag([300, 200], [500, 300]); // 中心 (400,250)、200×100
  await page.click('#edTools [data-tool="select"]'); await page.mouse.click(...await P(400, 200)); await page.waitForTimeout(150);
  // 回転のつまみは上辺中央の 26px 上。右へ回して Shift で 90°
  await drag([400, 200 - 26 * k], [520, 250], 'Shift');
  await page.click('#edDone'); await page.waitForTimeout(700);
  let a = (await dbAll(page))[1].annots[0];
  eq(a.r, 90, '90°に回転(Shift で15°刻み)');
  eq([Math.round(a.x + a.w2 / 2), Math.round(a.y + a.h2 / 2)], [400, 250], '中心は動かない');
  await page.click(item(2, '.btn-crop')); await page.waitForTimeout(600);
  await page.click('#edTools [data-tool="select"]');
  // 回転後は縦長(幅100×高さ200)。元の上辺(回転後は右辺)の中央 (450,250) で選べ、元の左上の外 (310,210) では選べない
  await page.mouse.click(...await P(310, 210)); await page.waitForTimeout(150);
  await page.keyboard.press('Delete'); await page.waitForTimeout(150);
  await page.mouse.click(...await P(450, 250)); await page.waitForTimeout(150);
  // 右下の角(元の向きの右下=回転後の左下 (350,350))を外へ引くと大きくなり、反対の角 (450,150) は動かない
  await drag([350, 350], [330, 380]);
  await page.click('#edTools [data-tool="text"]'); await page.mouse.click(...await P(100, 400)); await page.waitForTimeout(300); await page.keyboard.type('回転'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  await page.click('#edTools [data-tool="mosaic"]'); await drag([600, 100], [800, 160]);
  await page.click('#edTools [data-tool="select"]'); await page.mouse.click(...await P(700, 130)); await page.waitForTimeout(150);
  await drag([700, 100 - 26 * k], [800, 130], 'Shift');
  await page.click('#edDone'); await page.waitForTimeout(700);
  const all = (await dbAll(page))[1].annots;
  eq(all.length, 3, '何も無い所のクリック+Delete では消えない(当たり判定)');
  a = all[0];
  const corner = (a) => { const t = a.r * Math.PI / 180, cx = a.x + a.w2 / 2, cy = a.y + a.h2 / 2, dx = -a.w2 / 2, dy = -a.h2 / 2; return [Math.round(cx + dx * Math.cos(t) - dy * Math.sin(t)), Math.round(cy + dx * Math.sin(t) + dy * Math.cos(t))]; };
  eq(corner(a), [450, 150], '回転したまま大きさを変えても反対の角(元の左上)は動かない');
  ok(a.w2 > 200 && a.r === 90, '大きくなり回転は保持');
  eq(all[1].text, '回転', '文字');
  eq(all[2].type + ':' + all[2].r, 'mosaic:90', 'ぼかしも回転');
  const f = await exportHtml(page, 'rot.html'); ok(exportData(f).data.length === 2, '回転を含めて書き出せる');
});

test('画像の編集: 描いた直後の調整・キーで道具・Ctrl で一時選択・右クリックで切り替え', async ({ page }) => {
  await seed(page, [{ m: 'H' }, { s: 1, m: 'x' }]);
  await page.click(item(2, '.btn-crop')); await page.waitForTimeout(600);
  const P = (x, y) => page.evaluate(([x, y]) => { const c = document.getElementById('edCanvas'), r = c.getBoundingClientRect(); return [r.left + x * r.width / c.width, r.top + y * r.height / c.height]; }, [x, y]);
  const drag = async (a, b) => { await page.mouse.move(...await P(...a)); await page.mouse.down(); await page.mouse.move(...await P(...b), { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(150); };
  const tool = () => page.evaluate(() => document.querySelector('#edTools [data-tool].on').dataset.tool);
  await page.keyboard.press('a'); eq(await tool(), 'arrow', 'A キーで矢印');
  await drag([200, 300], [400, 200]);
  await drag([400, 200], [450, 150]); // 道具は矢印のまま、先端の●で調整
  await drag([500, 400], [650, 350]); // ●以外は次の矢印
  await page.keyboard.press('r'); eq(await tool(), 'rect', 'R キーで枠');
  await drag([100, 100], [180, 160]);
  await page.keyboard.down('Control'); await page.mouse.click(...await P(300, 250)); await page.keyboard.up('Control'); await page.waitForTimeout(150); // Ctrl で1本目を選ぶ
  await page.keyboard.press('Delete'); await page.waitForTimeout(150);
  eq(await tool(), 'rect', 'Ctrl を離せば元の道具のまま');
  await page.mouse.click(...await P(600, 450), { button: 'right' }); await page.waitForTimeout(150);
  eq(await tool(), 'select', '右クリックで選択へ');
  await page.mouse.click(...await P(600, 450), { button: 'right' }); await page.waitForTimeout(150);
  eq(await tool(), 'rect', 'もう一度右クリックで直前の道具へ');
  await page.click('#edDone'); await page.waitForTimeout(700);
  const an = (await dbAll(page))[1].annots;
  eq(an.map((a) => a.type), ['arrow', 'rect'], '1本目は Ctrl 選択+Delete で削除、2本目と枠が残る');
  eq([an[0].x1, an[0].y1], [500, 400], '残った矢印は2本目');
});

test('画像の編集: 描いた直後の調整(先端を動かす)', async ({ page }) => {
  await seed(page, [{ m: 'H' }, { s: 1, m: 'x' }]);
  await page.click(item(2, '.btn-crop')); await page.waitForTimeout(600);
  const P = (x, y) => page.evaluate(([x, y]) => { const c = document.getElementById('edCanvas'), r = c.getBoundingClientRect(); return [r.left + x * r.width / c.width, r.top + y * r.height / c.height]; }, [x, y]);
  const drag = async (a, b) => { await page.mouse.move(...await P(...a)); await page.mouse.down(); await page.mouse.move(...await P(...b), { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(150); };
  await page.keyboard.press('l'); await drag([200, 300], [400, 200]); await drag([400, 200], [450, 150]);
  await page.click('#edDone'); await page.waitForTimeout(700);
  const an = (await dbAll(page))[1].annots;
  eq(an.length, 1, '線は1本だけ'); eq([Math.round(an[0].x2), Math.round(an[0].y2)], [450, 150], '先端が動いた');
});

test('書き出し: 内容・メタ・ぼかしとトリミングの焼き込み・書き出しHTMLが動く', async ({ page, ctx }) => {
  await seed(page, [{ m: '議題' }, { s: 0, m: 'メモ' }, { s: 1, m: '' }, { m: 'メモ行', h: false }], { 'smart-capture-memo-export-title': '定例_週次', 'smart-capture-memo-export-date': '2026-12-01' });
  await page.evaluate(async () => { const r = await new Promise((res) => { const q = indexedDB.open('smart-capture-memo-db', 3); q.onsuccess = () => res(q.result); });
    const st = r.transaction('captures', 'readwrite').objectStore('captures'); await new Promise((res) => { const g = st.get(2); g.onsuccess = () => { const x = g.result; x.originalDataURL = x.dataURL; x.cropRect = { x: 100, y: 50, w: 600, h: 300 }; x.annots = [{ type: 'mosaic', x: 120, y: 60, w2: 100, h2: 40, color: '#111111', w: 2 }, { type: 'arrow', x1: 300, y1: 300, x2: 400, y2: 200, color: '#ef4444', w: 2 }]; st.put(x).onsuccess = res; }; }); });
  await page.reload(); await page.waitForTimeout(500);
  const f = await exportHtml(page); ok(path.basename(f) === 'out.html', 'ダウンロード');
  const { data, meta } = exportData(f);
  eq(meta, { title: '定例_週次', date: '2026-12-01' }, 'メタ');
  eq(data.length, 4, '件数'); eq([data[0].h, data[3].h], [true, false], '見出し/メモの種別');
  ok(data[1].o && data[1].c === null && data[1].a.length === 1 && data[1].a[0].type === 'arrow', 'ぼかしは焼き込み・矢印だけ残る');
  eq([data[1].a[0].x1, data[1].a[0].y1], [200, 250], '矢印の座標をトリミング分ずらす');
  const dims = await page.evaluate((u) => new Promise((res) => { const im = new Image(); im.onload = () => res([im.width, im.height]); im.src = u; }), data[1].o);
  eq(dims, [600, 300], 'o はトリミング後の大きさ');
  const p2 = await ctx.newPage(); const errs = []; p2.on('pageerror', (e) => errs.push(e.message));
  await p2.goto('file://' + f); await p2.waitForTimeout(500);
  ok(await p2.locator('img').count() >= 2, '書き出しHTMLに画像'); ok(await p2.isVisible('#btnAnnot'), '書き込み ON/OFF ボタン');
  await p2.click('#btnAnnot'); await p2.waitForTimeout(300);
  eq(errs, [], '書き出しHTMLのエラー');
});

test('読み込み: 書き出したHTMLを空の一覧へ戻す(保存済み扱い)', async ({ page }) => {
  await seed(page, [{ m: '議題' }, { s: 0, m: 'メモ' }], { 'smart-capture-memo-export-title': 'T' });
  const f = await exportHtml(page, 'imp.html');
  await page.click('#btnMore'); await page.click('#btnClearAll'); await page.click('#btnMsgOk'); await page.waitForTimeout(400);
  eq(await page.inputValue('#exportTitle'), '', '全削除でタイトルもリセット');
  const fc = page.waitForEvent('filechooser'); await page.click('#btnMore'); await page.click('#btnImport'); await (await fc).setFiles(f);
  await page.waitForTimeout(300); await page.click('#btnMsgOk'); await page.waitForTimeout(1200);
  eq(await list(page), '議題,[メモ]', '記録が戻る'); eq(await page.inputValue('#exportTitle'), 'T', 'タイトルも戻る');
  ok(/保存済み/.test(await page.textContent('#docSaveState')), '保存済み表示');
});

test('保存状態: 未保存/保存済みの切り替え・タブ名の●・全削除の警告', async ({ page }) => {
  await seed(page, [{ m: '議題' }]);
  await page.waitForTimeout(500);
  ok(/未保存/.test(await page.textContent('#docSaveState')), '保存前は未保存'); ok((await page.title()).startsWith('● '), 'タブ名に●');
  await exportHtml(page); await page.waitForTimeout(500);
  ok(/保存済み/.test(await page.textContent('#docSaveState')), '保存後は保存済み'); ok(!(await page.title()).startsWith('●'), 'タブ名の●が消える');
  await page.click('#btnFoldAll'); await page.waitForTimeout(500); ok(/保存済み/.test(await page.textContent('#docSaveState')), '折りたたみは対象外');
  await page.fill('#exportTitle', 'X'); await page.dispatchEvent('#exportTitle', 'input'); await page.waitForTimeout(500);
  ok(/未保存/.test(await page.textContent('#docSaveState')), 'タイトル変更で未保存');
  await page.click('#btnMore'); await page.click('#btnClearAll'); await page.waitForTimeout(200);
  ok(/まだ HTML保存していない/.test(await page.textContent('#msgText')), '全削除の警告'); await page.click('#btnMsgCancel');
});

test('日付: 未指定なら最初の記録の日で固定・全削除で開いた日', async ({ page }) => {
  await seed(page, [{ m: '議題' }], { 'smart-capture-memo-export-date': null });
  await page.evaluate(async () => { const r = await new Promise((res) => { const q = indexedDB.open('smart-capture-memo-db', 3); q.onsuccess = () => res(q.result); }); const st = r.transaction('captures', 'readwrite').objectStore('captures'); await new Promise((res) => { const g = st.get(1); g.onsuccess = () => { g.result.timestamp = new Date(2026, 10, 3, 10).getTime(); st.put(g.result).onsuccess = res; }; }); localStorage.removeItem('smart-capture-memo-export-date'); });
  await page.reload(); await page.waitForTimeout(500);
  eq(await page.inputValue('#exportDate'), '2026-11-03', '最初の記録の日');
  await page.click('#btnMore'); await page.click('#btnClearAll'); await page.click('#btnMsgOk'); await page.waitForTimeout(400);
  const t = new Date(), p = (n) => String(n).padStart(2, '0');
  eq(await page.inputValue('#exportDate'), `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`, '全削除で開いた日');
});

test('保存先フォルダ: フォルダへ保存・フォルダが消えたら通常ダウンロード+案内', async ({ page }) => {
  await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); for await (const k of root.keys()) await root.removeEntry(k, { recursive: true }); });
  await seed(page, [{ m: '議題' }]);
  await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('save', { create: true });
    await new Promise((res) => { const r = indexedDB.open('smart-capture-memo-db', 3); r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ key: 'saveDirHandle', value: d }); tx.oncomplete = res; }; }); });
  await page.reload(); await page.waitForTimeout(500);
  await page.click('#btnExport'); await page.waitForTimeout(1500);
  ok(/に保存しました/.test(await page.textContent('#exportStatusMsg')), 'フォルダへ保存: ' + await page.textContent('#exportStatusMsg'));
  const files = await page.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('save'); const a = []; for await (const k of d.keys()) a.push(k); return a.sort(); });
  ok(files.some((n) => n.endsWith('.html')) && files.includes('smart-capture-memo-history.json'), 'HTMLと履歴JSON: ' + files);
  await page.evaluate(async () => { await (await navigator.storage.getDirectory()).removeEntry('save', { recursive: true }); });
  const dl = page.waitForEvent('download', { timeout: 8000 }); await page.click('#btnExport'); await dl; await page.waitForTimeout(500);
  ok(/見つかりません/.test(await page.textContent('#msgText')), 'フォルダが無い案内');
}, { http: true });

test('履歴: 消した履歴が他の端末から書き戻されても復活しない(🧹・行の🗑)', async ({ page }) => {
  await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); for await (const k of root.keys()) await root.removeEntry(k, { recursive: true }); });
  await seed(page, [{ m: '議題' }], { 'smart-capture-memo-history-range': 'all', 'smart-capture-memo-history-deleted': null });
  await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('save', { create: true });
    await new Promise((res) => { const r = indexedDB.open('smart-capture-memo-db', 3); r.onsuccess = () => { const tx = r.result.transaction(['kv', 'exportHistory'], 'readwrite'); tx.objectStore('kv').put({ key: 'saveDirHandle', value: d }); tx.objectStore('exportHistory').clear(); tx.oncomplete = res; }; }); });
  await page.reload(); await page.waitForTimeout(500);
  const save = async (title) => { await page.fill('#exportTitle', title); await page.dispatchEvent('#exportTitle', 'input'); await page.click('#btnExport'); await page.waitForTimeout(1200); };
  await save('A'); await save('B'); await save('C');
  const fsread = (name) => page.evaluate(async (name) => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('save'); try{ return await (await (await d.getFileHandle(name)).getFile()).text(); }catch(e){ return null; } }, name);
  const fswrite = (name, text) => page.evaluate(async ([name, text]) => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('save'); const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); }, [name, text]);
  const stale = await fsread('smart-capture-memo-history.json'); // 他の端末が持っている古い履歴(A・B・C)
  const files = await page.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('save'); const a = []; for await (const k of d.keys()) a.push(k); return a; });
  const fileA = files.find((n) => n.endsWith('_A.html'));
  await page.evaluate(async (n) => { await (await (await navigator.storage.getDirectory()).getDirectoryHandle('save')).removeEntry(n); }, fileA);
  await page.click('.tabBtn[data-tab="history"]'); await page.waitForTimeout(300);
  await page.click('#btnExportHistorySync'); await page.waitForTimeout(800);
  await page.click('#btnHistoryPurge'); await page.waitForTimeout(500); await page.click('#btnMsgOk'); await page.waitForTimeout(800);
  const names = () => page.evaluate(() => [...document.querySelectorAll('#exportHistoryList li')].map((li) => li.textContent).join('|'));
  ok(!/_A/.test(await names()), '🧹で A を削除');
  // 行の🗑で B を消す(許可済みならすぐフォルダにも反映)
  await page.evaluate(() => { const li = [...document.querySelectorAll('#exportHistoryList li')].find((l) => /_B/.test(l.textContent)); li.querySelector('.hist-del').click(); });
  await page.waitForTimeout(1200);
  ok(!/_B/.test(await names()), '行の🗑で B を削除');
  const del = JSON.parse(await fsread('smart-capture-memo-history-deleted.json'));
  eq(Object.keys(del).length, 2, '削除の記録が2件フォルダに残る');
  // 他の端末(旧版)が古い履歴 JSON を書き戻した状態 → 同期しても復活しない
  await fswrite('smart-capture-memo-history.json', stale);
  await page.click('#btnExportHistorySync'); await page.waitForTimeout(1000);
  const after = await names(); ok(!/_A/.test(after) && !/_B/.test(after) && /_C/.test(after), '同期しても A・B は復活しない: ' + after);
  // 別の端末: ローカルに A・B が残っている(削除の記録を知らない)→ 同期でこちらからも消える
  await page.evaluate(async (stale) => { localStorage.removeItem('smart-capture-memo-history-deleted');
    const rows = JSON.parse(stale); await new Promise((res) => { const r = indexedDB.open('smart-capture-memo-db', 3); r.onsuccess = () => { const tx = r.result.transaction('exportHistory', 'readwrite'); const st = tx.objectStore('exportHistory'); st.clear(); rows.forEach((x) => st.add(x)); tx.oncomplete = res; }; }); }, stale);
  await page.reload(); await page.waitForTimeout(500); await page.click('.tabBtn[data-tab="history"]'); await page.waitForTimeout(300);
  await page.click('#btnExportHistorySync'); await page.waitForTimeout(1000);
  const other = await names(); ok(!/_A/.test(other) && !/_B/.test(other) && /_C/.test(other), '別の端末でも同期で消える: ' + other);
  const json = JSON.parse(await fsread('smart-capture-memo-history.json'));
  eq(json.map((e) => e.title).sort(), ['C'], '履歴JSONにも残らない');
}, { http: true });

test('PDF/画像を読み込む: メニュー(画像は名前順・PDF はページを選ぶ)とドラッグ&ドロップ', async ({ page, ctx }) => {
  // テスト用の PDF(3ページ)と画像2枚を作る
  const pg = await ctx.newPage();
  await pg.setContent('<style>@page{size:A4 landscape;margin:0}div{height:150mm;font:80px sans-serif;display:flex;align-items:center;justify-content:center}div+div{break-before:page}</style><div>Page 1</div><div>Page 2</div><div>Page 3</div>');
  await pg.pdf({ path: path.join(OUT, 'test.pdf'), landscape: true, format: 'A4' }); await pg.close();
  const mkPng = async (name, color) => { const b64 = await page.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 400, 300); return cv.toDataURL('image/png').split(',')[1]; }, color); fs.writeFileSync(path.join(OUT, name), Buffer.from(b64, 'base64')); };
  await mkPng('b.png', '#00f'); await mkPng('a.png', '#f00');
  await seed(page, [{ m: 'H1' }, { m: 'H2' }], { 'smart-capture-memo-current-section': '1' });
  const fc = page.waitForEvent('filechooser'); await page.click('#btnMore'); await page.click('#btnImportMedia');
  await (await fc).setFiles([path.join(OUT, 'test.pdf'), path.join(OUT, 'b.png'), path.join(OUT, 'a.png')]);
  await page.waitForSelector('#pdfPicker:not([hidden])', { timeout: 15000 });
  eq(await page.textContent('#pdfInfo'), '全3ページ', 'ページ数');
  await page.waitForSelector('.pdfThumb[data-page="3"] canvas', { timeout: 15000 });
  await page.click('.pdfThumb[data-page="1"]'); await page.click('.pdfThumb[data-page="3"]', { modifiers: ['Shift'] });
  eq(await page.textContent('#pdfAdd'), '3ページを追加', 'Shift で範囲選択');
  if(process.env.SHOT) await page.screenshot({ path: path.join(OUT, 'pdfpicker.png') });
  await page.click('.pdfThumb[data-page="2"]'); // 2ページ目を外す
  await page.keyboard.press('Space'); await page.waitForTimeout(200); // 選択画面の間は撮影しない
  await page.click('#pdfAdd'); await page.waitForTimeout(2500);
  eq(await list(page), 'H1,[],[],[],[],H2', '画像2枚+PDF 2ページが現在の見出し H1 へ');
  const rec = await dbAll(page);
  const dims = await page.evaluate((us) => Promise.all(us.map((u) => new Promise((r) => { const im = new Image(); im.onload = () => r([im.width, im.height]); im.src = u; }))), rec.filter((r) => r.dataURL).map((r) => r.dataURL));
  eq(dims.slice(0, 2), [[400, 300], [400, 300]], '画像は元の大きさ');
  ok(dims[2][0] === 1920 && dims[3][0] === 1920, 'PDF のページは長辺1920px: ' + JSON.stringify(dims));
  ok(rec.filter((r) => r.dataURL).every((r) => r.memo === '' && r.dataURL.startsWith('data:image/jpeg')), 'メモは空・JPEG');
  const colors = await page.evaluate((us) => Promise.all(us.map((u) => new Promise((r) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = 4; c.height = 4; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 4, 4); const d = g.getImageData(1, 1, 1, 1).data; r(d[0] > 200 ? 'red' : d[2] > 200 ? 'blue' : 'other'); }; im.src = u; }))), rec.filter((r) => r.dataURL).slice(0, 2).map((r) => r.dataURL));
  eq(colors, ['red', 'blue'], 'ファイル名の順(a→b)');
  // ドラッグ&ドロップ: H2 の行の上へ PDF を落とし、2ページ目だけ追加 → H2 の直後
  await page.evaluate(async () => { const b = await (await fetch('/__out/test.pdf')).blob(); const dt = new DataTransfer(); dt.items.add(new File([b], 'drop.pdf', { type: 'application/pdf' }));
    const row = document.querySelector('#captureList > .item[data-id="2"]'); ['dragenter', 'dragover', 'drop'].forEach((t) => row.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }))); });
  await page.waitForSelector('#pdfPicker:not([hidden])', { timeout: 15000 });
  await page.click('.pdfThumb[data-page="2"]'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  eq(await list(page), 'H1,[],[],[],[],H2,[]', 'ドロップした行の直後に追加');
  // Esc でキャンセル
  await page.evaluate(async () => { const b = await (await fetch('/__out/test.pdf')).blob(); const dt = new DataTransfer(); dt.items.add(new File([b], 'x.pdf', { type: 'application/pdf' })); document.getElementById('captureList').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); });
  await page.waitForSelector('#pdfPicker:not([hidden])', { timeout: 15000 }); await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  ok(await page.locator('#pdfPicker[hidden]').count() === 1, 'Esc で閉じる'); eq(await list(page), 'H1,[],[],[],[],H2,[]', 'キャンセルでは追加しない');
}, { http: true, pdfjs: true });

test('htmlpreview 互換: script を書き換えた状態でも動く', async ({ browser }) => {
  let s = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  s = s.replace(/<script(\s|>)/gi, '<script type="text/htmlpreview"$1');
  const i = s.lastIndexOf('</body>');
  s = s.slice(0, i) + `<script>setTimeout(function(){document.querySelectorAll('script[type="text/htmlpreview"]').forEach(function(o){var n=document.createElement('script');n.text=o.innerHTML;document.body.appendChild(n);});},0);</script>` + s.slice(i);
  const f = path.join(ROOT, '__hp_test.html'); fs.writeFileSync(f, s);
  try{
    const { ctx, page } = await openPage(browser, 'file://' + f);
    await seed(page, [{ m: '議題' }, { s: 0, m: 'x' }]);
    eq(await list(page), '議題,[x]', '一覧の表示');
    const out = await exportHtml(page, 'hp.html'); eq(exportData(out).data.length, 2, '書き出し');
    eq(page.errors, [], 'エラーなし'); await ctx.close();
  }finally{ fs.unlinkSync(f); }
}, { raw: true });

// ---------- 実行 ----------
(async () => {
  const filter = process.argv[2];
  let server = null, base = null;
  const need = tests.filter((t) => !filter || t.name.includes(filter));
  if(need.some((t) => t.opts.http)){
    const pdfjsDir = ensurePdfjs();
    server = http.createServer((req, res) => { const u = decodeURIComponent(req.url.split('?')[0]);
      const p = u.startsWith('/__pdfjs/') ? path.join(pdfjsDir, u.slice(9)) : u.startsWith('/__out/') ? path.join(OUT, u.slice(7)) : path.join(ROOT, u); fs.readFile(p, (e, d) => { if(e){ res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : /\.m?js$/.test(p) ? 'text/javascript' : p.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream' }); res.end(d); }); });
    await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}/index.html`;
  }
  const browser = await chromium.launch(); let pass = 0; const fails = []; const t0 = Date.now();
  for(const t of need){
    const s = Date.now(); let ctx;
    try{
      if(t.opts.raw){ await t.fn({ browser }); }
      else{ const o = await openPage(browser, t.opts.http ? base : FILE_URL); ctx = o.ctx; await t.fn({ page: o.page, ctx, browser }); eq(o.page.errors, [], 'ページのエラー'); }
      pass++; console.log(`✅ ${t.name} (${((Date.now() - s) / 1000).toFixed(1)}s)`);
    }catch(e){ fails.push(t.name); console.log(`❌ ${t.name}\n   ${e instanceof Fail ? e.message : e.stack.split('\n').slice(0, 3).join('\n   ')}`); }
    finally{ if(ctx) await ctx.close(); }
  }
  await browser.close(); if(server) server.close();
  console.log(`\n${pass}/${need.length} 合格 (${((Date.now() - t0) / 1000).toFixed(0)}s)` + (fails.length ? `\n失敗: ${fails.join(' / ')}` : ''));
  process.exit(fails.length ? 1 : 0);
})();
