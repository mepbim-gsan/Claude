const { scene, seed } = require('./lib'); const { shareAndFix, maxId } = require('./common');
scene('gif-record', async (page, h, start) => {
  await seed(page, [{ m: '前回の振り返り' }, { s: 0, m: 'アクション項目は残り1件' }, { m: '進捗報告' }, { m: '課題と対策' }], 3);
  await shareAndFix(page);
  await page.evaluate(() => { window.__slide = 1; }); await page.waitForTimeout(500);
  await start();
  await h.click('#btnCapture', { after: 900 });
  let id = await maxId(page);
  await h.click(`#captureList .item[data-id="${id}"] .memoPreview`, { after: 400 });
  await h.type('設計は予定どおり');
  await h.key('Control+Enter', 700);
  await page.evaluate(() => { window.__slide = 2; }); await h.wait(600);
  await h.key('Space', 900);
  await h.key('Enter', 400);
  await h.type('納期リスクは次回確認');
  await h.key('Control+Enter', 900);
}).catch((e) => { console.error(e); process.exit(1); });
