// 共有を始めてスライドを検出し範囲固定(録画開始前の準備)
async function shareAndFix(page){
  await page.evaluate(() => localStorage.setItem('smart-capture-memo-tab', 'range'));
  await page.reload(); await page.waitForTimeout(600);
  await page.click('#btnShareToggle'); await page.waitForTimeout(800);
  const vb = await page.locator('#video').boundingBox();
  const k = Math.min(vb.width / 1280, vb.height / 800), ox = vb.x + (vb.width - 1280 * k) / 2, oy = vb.y + (vb.height - 800 * k) / 2;
  await page.mouse.dblclick(ox + 300 * k, oy + 400 * k); await page.waitForTimeout(500);
  await page.click('#btnFixRect'); await page.waitForTimeout(800);
  await page.mouse.move(500, 300);
}
const maxId = (page) => page.evaluate(() => Math.max(...[...document.querySelectorAll('#captureList > .item')].map((d) => +d.dataset.id)));
module.exports = { shareAndFix, maxId };
