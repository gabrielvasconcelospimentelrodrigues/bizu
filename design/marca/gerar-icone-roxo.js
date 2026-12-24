// Ícone roxo do pacote bizu-design: fundo em degradê + logo branca (com o traço lima)
const { chromium } = require('playwright'); const fs = require('fs');
const [,, logoSvgPath, out] = process.argv;
let logo = fs.readFileSync(logoSvgPath, 'utf8');
const inner = logo.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<defs>[\s\S]*?<\/defs>/, '').replace(/url\(#g\)/g, '#FFFFFF').replace(/#F7F7F2/gi, '#FFFFFF');
const VB = '-6 -6 393 152';
const fundo = (l, r) => `<defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9456FE"/><stop offset=".45" stop-color="#5A17C9"/><stop offset="1" stop-color="#22075A"/></linearGradient>
<radialGradient id="h" cx="18%" cy="8%" r="70%"><stop offset="0" stop-color="#A46BFF" stop-opacity=".55"/><stop offset="1" stop-color="#A46BFF" stop-opacity="0"/></radialGradient></defs>
<rect width="${l}" height="${l}" rx="${r}" fill="url(#f)"/><rect width="${l}" height="${l}" rx="${r}" fill="url(#h)"/>`;
const logoEm = (l, larg) => { const w = l * larg, h = w * 152 / 393; return `<svg x="${(l - w) / 2}" y="${(l - h) / 2}" width="${w}" height="${h}" viewBox="${VB}">${inner}</svg>`; };
const svg = (l, { r = 0, fundoOn = true, logoOn = true, larg = .8 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${l} ${l}" width="${l}" height="${l}">${fundoOn ? fundo(l, r) : ''}${logoOn ? logoEm(l, larg) : ''}</svg>`;
(async () => {
  fs.writeFileSync(out + '/icon.svg', svg(512, { r: 112 }));
  const b = await chromium.launch({ channel: 'chrome' }); const p = await b.newPage();
  const png = async (s, l, nome, transp) => { await p.setViewportSize({ width: l, height: l }); await p.setContent(`<html><body style="margin:0;background:transparent">${s}</body></html>`); await p.screenshot({ path: out + '/' + nome, omitBackground: !!transp, clip: { x: 0, y: 0, width: l, height: l } }); };
  await png(svg(1024), 1024, 'icone-1024.png');
  await png(svg(512), 512, 'play-512.png');
  await png(svg(192, { r: 42 }), 192, 'icon-192.png', true);
  await png(svg(180), 180, 'icone-180.png');
  await png(svg(432, { logoOn: false }), 432, 'ic_launcher_fundo.png');
  await png(svg(432, { fundoOn: false, larg: .56 }), 432, 'ic_launcher_logo.png', true);
  await png(svg(1024, { r: 230 }), 1024, 'previa.png', true);
  await b.close();
})();
