const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 300, height: 600 }, deviceScaleFactor: 3 });
  const base = 'file:///' + path.resolve(__dirname, 'cartao.html').replace(/\\/g, '/');
  for (const [v, n] of [['BOA', 'verde'], ['MEDIA', 'amarelo'], ['RUIM', 'vermelho']]) {
    await p.goto(base + '?v=' + v); await p.evaluate(() => document.fonts.ready);
    await p.locator('body').screenshot({ path: path.resolve(__dirname, 'saida-' + n + '.png'), omitBackground: true });
  }
  await b.close();
})();
