const { scene, seed } = require('./lib');
scene('gif-reorder', async (page, h, start) => {
  await seed(page, [{ m: '前回の振り返り' }, { s: 0, m: 'アクション項目は残り1件' }, { m: '進捗報告' }, { s: 1, m: '設計は予定どおり' }, { m: '課題と対策' }, { s: 2, m: '納期リスクは次回確認' }], 3);
  await page.reload(); await page.waitForTimeout(700);
  await page.evaluate(() => document.querySelector('#captureList .item[data-id="5"]').scrollIntoView({ block: 'center' }));
  await page.mouse.move(600, 400); await start();
  // 一覧の見出し「課題と対策」を「進捗報告」の前へ(ドラッグ中は一時的にたたまれる)
  const from = await h.center('#captureList .item[data-id="5"] .drag-handle');
  await h.move(...from); await h.wait(300); await page.mouse.down();
  await page.mouse.move(from[0] + 3, from[1] - 6, { steps: 4 }); await h.wait(900);
  const t = await page.locator('#captureList .item[data-id="3"]').boundingBox();
  await page.mouse.move(t.x + 30, t.y + 6, { steps: 45 }); await page.mouse.move(t.x + 31, t.y + 5, { steps: 3 }); await h.wait(700);
  await page.mouse.up(); await h.wait(1500);
  // 目次で「前回の振り返り」を一番下へ
  const rl = await page.locator('#tocLines').boundingBox(); await h.move(rl.x + 8, rl.y + rl.height / 2); await h.wait(700); // 右端の線に乗せて目次を開く
  const a = await h.center('#tocList a[data-id="1"]');
  const lb = await page.locator('#tocList a[data-id="3"]').boundingBox();
  await h.drag(a, [lb.x + 40, lb.y + lb.height - 3], { after: 1500, pause: 500 });
}).catch((e) => { console.error(e); process.exit(1); });
