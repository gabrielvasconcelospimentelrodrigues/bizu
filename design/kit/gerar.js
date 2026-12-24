// Gera as imagens do kit de parceiros em web/site/img/kit. Uso: node gerar.js (precisa do playwright)
const { chromium } = require('playwright');
const path = require('path');
const SAIDA = path.resolve(__dirname, '../../web/site/img/kit');
const PECAS = { 'post-planos': [1080, 1350], 'story-planos': [1080, 1920], 'post-parceiro': [1080, 1350], 'story-parceiro': [1080, 1920], 'cartaz': [1240, 1754] };
(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  for (const [k, [w, h]] of Object.entries(PECAS)) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.goto('file:///' + path.resolve(__dirname, 'kit.html').replace(/\\/g, '/') + '?k=' + k);
    await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(700);
    const nome = k === 'cartaz' ? 'kit-cartaz-base.png' : 'kit-' + k + '.png';
    await p.screenshot({ path: path.join(SAIDA, nome) });
    if (k === 'cartaz') console.log('quadros do cartaz', await p.evaluate(() => document.body.dataset.r));
    await p.close();
  }
  await b.close();
})();
