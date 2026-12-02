const { scene, seed } = require('./lib');
scene('gif-range', async (page, h, start) => {
  await seed(page, [], null);
  await page.evaluate(() => localStorage.setItem('smart-capture-memo-tab', 'range'));
  await page.reload(); await page.waitForTimeout(600);
  await start();
  await h.click('#btnShareToggle', { after: 1200 });
  const vb = await page.locator('#video').boundingBox();
  const k = Math.min(vb.width / 1280, vb.height / 800), ox = vb.x + (vb.width - 1280 * k) / 2, oy = vb.y + (vb.height - 800 * k) / 2;
  const P = (x, y) => [ox + x * k, oy + y * k];
  await h.move(...P(300, 400), 20); await h.wait(300);
  await h.click(null, { pos: P(300, 400), count: 2, after: 1500 });
  await h.click('#btnFixRect', { after: 1500 });
}).catch((e) => { console.error(e); process.exit(1); });
