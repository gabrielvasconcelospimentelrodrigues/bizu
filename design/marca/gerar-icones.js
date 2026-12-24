// Gera a logo em vetor (redesenhada da logo.png do design) e os ícones do app. Uso: node gerar.js <pasta-saida>
const path = require('path');
const { chromium } = require('playwright');
const fs = require('fs');
const out = process.argv[2];

// Geometria em 113 x 140 (mesmo tamanho da logo.png)
const cx = 53.5, cy = 53, R = 52.5, r = 24;
// canto do traço diagonal que encosta no círculo de fora: reta x + y = 184
// borda direita do traço diagonal: tangente ao círculo de fora (45°)
const xi = cx + R / Math.SQRT2, yi = cy + R / Math.SQRT2, s = xi + yi;
// borda esquerda: tangente ao furo (o furo escorre para dentro do traço, como na logo)
const se = cx + cy + r * Math.SQRT2, ti = cx + r / Math.SQRT2 - (cy + r / Math.SQRT2);
const f = n => +n.toFixed(2);
const anel = `M${f(cx - R)},${cy}a${R},${R} 0 1,0 ${2 * R},0a${R},${R} 0 1,0 ${-2 * R},0Z M${f(cx - r)},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
const traco = `${f(se - yi)},${f(yi)} ${f(xi)},${f(yi)} ${f(s - 139)},139 ${f(se - 139)},139`;
const CORTE = `-10,-10 200,-10 200,200 -10,200 -10,${f(se + 10)} ${f((se + ti) / 2)},${f((se - ti) / 2)} ${f((121 + ti) / 2)},${f((121 - ti) / 2)} -10,131`; // tira só a abertura de baixo do anel // tira só a abertura de baixo do anel
const limao = '93,106 113,106 81,139 61,139';
const defs = id => `<linearGradient id="g${id}" x1="0" y1="140" x2="113" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5B12E2"/><stop offset="1" stop-color="#A044F0"/></linearGradient>
<clipPath id="a${id}"><polygon points="${CORTE}"/></clipPath>`;
const marca = (id, cor) => `<g fill="${cor || `url(#g${id})`}"><path clip-path="url(#a${id})" fill-rule="evenodd" d="${anel}"/><polygon points="${traco}"/></g>
<polygon fill="${cor || '#B6FF2E'}" points="${limao}" stroke="${cor || '#B6FF2E'}" stroke-width="1.2" stroke-linejoin="round"/>`;

// Logo sozinha (fundo transparente)
const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 113 140"><defs>${defs('l')}</defs>${marca('l')}</svg>`;
// Ícone: fundo escuro do app com brilho roxo e a logo no meio (escala k, centralizada)
function icone(lado, { raio = 0, escala = 0.56, fundo = true, logo = true, mono = false } = {}) {
  const h = lado * escala, k = h / 140, w = 113 * k, x = (lado - w) / 2, y = (lado - h) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" width="${lado}" height="${lado}"><defs>${defs('i')}
<radialGradient id="brilho" cx="50%" cy="44%" r="60%"><stop offset="0" stop-color="#6C1BFF" stop-opacity=".55"/><stop offset=".7" stop-color="#6C1BFF" stop-opacity="0"/></radialGradient>
<radialGradient id="brilho2" cx="80%" cy="100%" r="50%"><stop offset="0" stop-color="#B6FF2E" stop-opacity=".10"/><stop offset="1" stop-color="#B6FF2E" stop-opacity="0"/></radialGradient></defs>
${fundo ? `<rect width="${lado}" height="${lado}" rx="${raio}" fill="#0B0B10"/><rect width="${lado}" height="${lado}" rx="${raio}" fill="url(#brilho)"/><rect width="${lado}" height="${lado}" rx="${raio}" fill="url(#brilho2)"/>` : ''}
${logo ? `<g transform="translate(${f(x)},${f(y)}) scale(${f(k * 1000) / 1000})">${marca('i', mono ? '#FFFFFF' : '')}</g>` : ''}</svg>`;
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(`${out}/logo.svg`, logoSvg);
  const webSvg = icone(512, { raio: 112 });
  fs.writeFileSync(`${out}/icon.svg`, webSvg);
  const b = await chromium.launch({ channel: 'chrome' });
  const pg = await b.newPage();
  async function png(svg, lado, nome, transparente) {
    await pg.setViewportSize({ width: lado, height: lado });
    await pg.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
    await pg.screenshot({ path: `${out}/${nome}`, omitBackground: !!transparente, clip: { x: 0, y: 0, width: lado, height: lado } });
  }
  await png(icone(192, { raio: 42 }), 192, 'icon-192.png', true);
  await png(icone(1024), 1024, 'icone-1024.png');                       // iPhone: quadrado cheio, sem transparência
  await png(icone(512), 512, 'play-512.png');                           // Play Console
  // Android adaptativo (108 dp = 432 px; zona segura 66 dp): frente com a logo, fundo separado
  await png(icone(432, { fundo: false, escala: 0.40 }), 432, 'ic_launcher_logo.png', true);
  await png(icone(432, { logo: false }), 432, 'ic_launcher_fundo.png');
  await png(icone(1200, { raio: 0, escala: 0.5 }), 1200, 'previa.png');
  // logo em alta para o app (substitui a pequena)
  await pg.setViewportSize({ width: 452, height: 560 });
  await pg.setContent(`<html><body style="margin:0;background:transparent">${logoSvg.replace('<svg ', '<svg width="452" height="560" ')}</body></html>`);
  await pg.screenshot({ path: `${out}/logo-452.png`, omitBackground: true });
  await b.close();
  // contorno para o ícone monocromático do Android (dados para o vector drawable)
  fs.writeFileSync(`${out}/geo.json`, JSON.stringify({ anel, traco, limao, CORTE, cx, cy, R, r }));
})();
