const { scene, seed } = require('./lib');
scene('gif-edit', async (page, h, start) => {
  await seed(page, [{ m: '課題と対策' }, { s: 2, m: '納期リスクは次回確認' }], 1);
  await page.reload(); await page.waitForTimeout(700);
  await page.mouse.move(600, 400); await start();
  await h.click('#captureList .item[data-id="2"] .btn-crop', { after: 1000 });
  const P = async (x, y) => page.evaluate(([x, y]) => { const c = document.getElementById('edCanvas'), r = c.getBoundingClientRect(); return [r.left + x * r.width / c.width, r.top + y * r.height / c.height]; }, [x, y]);
  // 矢印を引く
  await h.click('#edTools [data-tool="arrow"]', { after: 300 });
  await h.drag(await P(720, 420), await P(560, 170), { steps: 20, after: 600 });
  // 👆選択で矢印を選び、先端の●で長さを調整
  await h.click('#edTools [data-tool="select"]', { after: 300 });
  await h.click(null, { pos: await P(640, 295), after: 700 });
  await h.drag(await P(560, 170), await P(470, 165), { steps: 20, after: 700 });
  // 番号
  await h.click('#edTools [data-tool="num"]', { after: 300 });
  await h.click(null, { pos: await P(30, 150), after: 500 });
  // ぼかしで隠す
  await h.click('#edTools [data-tool="mosaic"]', { after: 300 });
  await h.drag(await P(45, 245), await P(400, 290), { steps: 20, after: 900 });
  await h.click('#edDone', { after: 1200 });
}).catch((e) => { console.error(e); process.exit(1); });
