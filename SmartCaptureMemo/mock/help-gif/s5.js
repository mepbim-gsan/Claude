const { scene, seed } = require('./lib');
scene('gif-multiselect', async (page, h, start) => {
  await seed(page, [{ m: '前回の振り返り' }, { s: 0, m: 'アクション項目は残り1件' }, { m: '進捗報告' }, { s: 1, m: '設計は予定どおり' }, { s: 2, m: '納期リスク' }, { s: 2, m: '見積もりは次回' }, { m: '課題と対策' }], 3);
  await page.reload(); await page.waitForTimeout(700);
  await page.evaluate(() => document.querySelector('#captureList .item[data-id="4"]').scrollIntoView({ block: 'start' }));
  await page.evaluate(() => window.scrollBy(0, -90));
  await page.mouse.move(600, 400); await start();
  await h.click('#captureList .item[data-id="5"] .meta', { mod: 'Control', label: 'Ctrl+クリック', after: 700 });
  await h.click('#captureList .item[data-id="6"] .meta', { mod: 'Shift', label: 'Shift+クリック', after: 900 });
  await h.click('#multiSelMove', { after: 300 });
  await page.keyboard.press('Escape');
  await h.show('📂 見出しへ移動 →「課題と対策」'); await h.wait(500);
  await page.selectOption('#multiSelMove', '7'); await h.wait(1500);
  await h.click(null, { pos: [560, 80], label: '他の場所をクリックで解除', after: 1000 });
}).catch((e) => { console.error(e); process.exit(1); });
