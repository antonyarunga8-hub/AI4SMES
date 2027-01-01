// Draws every AI4SMEs logo file from the shapes below. Change a shape here, then run: node assets/brand/make.mjs
import { createRequire } from 'node:module';
import { copyFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const here = `${root}assets/brand/`;
const { chromium } = createRequire(`${root}apps/app/package.json`)('@playwright/test');

const THEMES = {
  dark: { from: '#10B981', to: '#F5B52E', green: '#14C98C', greenEnd: '#0E9F76', gold: '#F8C74A', goldEnd: '#E39A1C', word: '#FFFFFF', line: '#B6C2D1' },
  light: { from: '#047857', to: '#B7791F', green: '#059669', greenEnd: '#046C4E', gold: '#C98A12', goldEnd: '#A56A0B', word: '#0A0E17', line: '#475569' },
  one: null
};
const NIGHT = '#0A0E17';

// The symbol, on a grid of 1000 by 1100.
const WEST = 'M98 462 84 430 42 385 36 362 52 318 46 262 58 222 98 185 136 148 150 112 186 82 200 62 228 66 270 54 320 46 392 42 396 62 384 82 400 100 446 110 470 130 508 138 526 122 542 106 580 112 630 126 694 130 704 156 690 172 706 210';
const EAST = 'M742 262 760 310 800 356 826 402 850 416 900 406 934 398 926 432 896 488 858 530 800 584 768 630 768 680 788 708 786 766 740 806 706 842 716 870 704 900 676 918 664 958 620 1008 560 1028 506 1040 492 1014 468 980 440 930 432 866 404 808 410 770 432 726 424 690 418 652 384 606 376 582 388 552';
const ISLAND = 'M912 732 922 762 900 830 870 908 842 908 830 870 844 830 846 790 880 776Z';
const A = 'M106 522 220 238H278L392 522H330L308 462H216L238 408H290L248 298 166 522Z';
const I = 'M416 238H476V278L416 308ZM416 332 476 304V522H416Z';
const FOUR = 'M644 522V462H504V412L640 238H704V408H744V462H704V522ZM644 408V310L568 408Z';
// Each line ends in a ring.
const GREEN_LINES = [['M118 308V244L232 132H286', 308, 132], ['M118 244V306', 118, 328], ['M400 576H500', 522, 576], ['M656 552V690L518 830', 502, 846]];
const GOLD_LINES = [['M500 190H566', 589, 190], ['M790 498 712 576V720', 712, 743], ['M790 498 712 576', 806, 482], ['M648 800V866L581 931', 564, 948]];

const lines = (all, color) => `<g stroke="${color}" stroke-width="14">${all.map(([d, x, y]) => `<path d="${d}"/><circle cx="${x}" cy="${y}" r="21"/>`).join('')}</g>`;
function symbol(theme, { detail = true, stroke = 27 } = {}) {
  const c = THEMES[theme] ?? { green: 'currentColor', gold: 'currentColor' };
  const paint = (name, plain) => (THEMES[theme] ? `url(#${name}-${theme})` : plain);
  return `<g fill="none" stroke-linejoin="round"><g stroke="${paint('land', c.green)}" stroke-width="${stroke}"><path d="${WEST}"/><path d="${EAST}"/>${detail ? `<path d="${ISLAND}" stroke-width="22"/>` : ''}</g>${detail ? lines(GREEN_LINES, c.green) + lines(GOLD_LINES, c.gold) : ''}</g>
<path fill="${paint('green', c.green)}" d="${A}${I}"/><path fill="${paint('gold', c.gold)}" fill-rule="evenodd" d="${FOUR}"/>`;
}
const gradients = (theme) => {
  const c = THEMES[theme];
  if (!c) return '';
  const fade = (id, a, b, where) => `<linearGradient id="${id}-${theme}" gradientUnits="userSpaceOnUse" ${where}><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  return `<defs>${fade('land', c.from, c.to, 'x1="200" y1="200" x2="820" y2="620"')}${fade('green', c.green, c.greenEnd, 'x1="0" y1="238" x2="0" y2="522"')}${fade('gold', c.gold, c.goldEnd, 'x1="0" y1="238" x2="0" y2="522"')}</defs>`;
};

// Letters, drawn for this logo so that no font is needed. Capitals are 100 high. [width, shape, drawn as a line?]
const S = 'M68.5 30C66 16 55 9.5 41 9.5 24 9.5 13 17 13 29 13 42 24 45.5 41 49.5 59 53.5 71.5 57.5 71.5 71.5 71.5 84 59 90.5 42 90.5 25 90.5 13 83 10.5 68';
const BOLD = {
  A: [98, 'M0 100 37 0H61L98 100H76L68.6 79H29.4L22 100ZM35 62H63L49 21Z'],
  I: [20, 'M0 0H20V100H0Z'],
  4: [88, 'M55 100V81H0V64L50 0H75V63H88V81H75V100ZM55 63V24L24 63Z'],
  S: [82, S, 19],
  M: [110, 'M0 100V0H28L55 69 82 0H110V100H90V34L64 100H46L20 34V100Z'],
  E: [73, 'M0 0H72V18H20V40H67V58H20V82H73V100H0Z']
};
const THIN = {
  B: [66, 'M5 5H36C62 5 62 48 36 48H5M36 48C68 48 68 95 36 95H5V5'],
  U: [72, 'M5 0V60C5 106 67 106 67 60V0'],
  I: [10, 'M5 0V100'],
  L: [56, 'M5 0V95H56'],
  D: [76, 'M5 5H30C86 5 86 95 30 95H5Z'],
  N: [74, 'M5 100V4L69 96V0'],
  G: [80, 'M73 27C58-8 5-4 5 50 5 105 73 108 75 54H43'],
  S: [82, S],
  E: [60, 'M58 5H5V95H60M5 49H54'],
  O: [88, 'M44 5C-8 5-8 95 44 95 96 95 96 5 44 5Z']
};
function word(letters, x, y, size, color) {
  let at = 0;
  const shapes = letters.map(([letter, scale = 1]) => {
    const [width, d, stroke] = BOLD[letter];
    const shape = `<path transform="translate(${at} ${100 - 100 * scale}) scale(${scale})" ${stroke ? `fill="none" stroke="${color}" stroke-width="${scale < 1 ? 23 : stroke}"` : `fill="${color}" fill-rule="evenodd"`} d="${d}"/>`;
    at += width * scale + (letter === '4' || letter === 'A' ? 8 : 13);
    return shape;
  });
  return { width: (at - 13) * (size / 100), svg: `<g transform="translate(${x} ${y}) scale(${size / 100})">${shapes.join('')}</g>` };
}
const NAME = [['A'], ['I'], ['4'], ['S'], ['M'], ['E'], ['S', 0.76]];
function small(text, x, y, size, color) {
  let at = 0;
  const shapes = [...text].map((letter) => {
    if (letter === ' ') { at += 38; return ''; }
    const [width, d] = THIN[letter];
    const shape = `<path transform="translate(${at} 0)" d="${d}"/>`;
    at += width + 15;
    return shape;
  });
  return { width: (at - 15) * (size / 100), svg: `<g transform="translate(${x} ${y}) scale(${size / 100})" fill="none" stroke="${color}" stroke-width="10.5" stroke-linejoin="bevel">${shapes.join('')}</g>` };
}

const file = (width, height, body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(width)} ${Math.ceil(height)}" role="img" aria-label="AI4SMEs"${extra}><title>AI4SMEs</title>\n${body}\n</svg>\n`;
const alone = (theme) => file(1000, 1100, gradients(theme) + symbol(theme));
function horizontal(theme) {
  const color = THEMES[theme]?.word ?? 'currentColor';
  const name = word(NAME, 500, 172, 116, color);
  return file(500 + name.width + 20, 460, `${gradients(theme)}<g transform="translate(20 10) scale(.4)">${symbol(theme)}</g>${name.svg}`);
}
function stacked(theme) {
  const [color, line] = [THEMES[theme]?.word ?? 'currentColor', THEMES[theme]?.line ?? 'currentColor'];
  const name = word(NAME, 0, 0, 170, color);
  const under = small('BUILDING BUSINESS OS', 0, 0, 55, line);
  const width = 1100;
  return file(width, 1560, `${gradients(theme)}<g transform="translate(60 20)">${symbol(theme)}</g><g transform="translate(${(width - name.width) / 2} 1210)">${name.svg}</g><g transform="translate(${(width - under.width) / 2} 1450)">${under.svg}</g>`);
}
// For small sizes: without circuits and island, with a heavier coast.
const tile = (radius, scale = 0.44) => file(512, 512, `<rect width="512" height="512" rx="${radius}" fill="${NIGHT}"/>${gradients('dark')}<g transform="translate(${256 - 485 * scale} ${256 - 541 * scale}) scale(${scale})">${symbol('dark', { detail: false, stroke: 40 })}</g>`);
// For 16 and 32 pixels, only the letters can be read.
const tiny = () => file(512, 512, `<rect width="512" height="512" rx="96" fill="${NIGHT}"/>${gradients('dark')}<g transform="translate(-60 -23) scale(.73)"><path fill="url(#green-dark)" d="${A}${I}"/><path fill="url(#gold-dark)" fill-rule="evenodd" d="${FOUR}"/></g>`);

/** The picture that other websites show next to a link. */
const card = () => file(1200, 630, `<rect width="1200" height="630" fill="${NIGHT}"/><g transform="translate(70 55) scale(.473)">${gradients('dark')}${symbol('dark')}</g>${word(NAME, 590, 236, 92, '#FFFFFF').svg}${small('BUILDING BUSINESS OS', 592, 366, 30, THEMES.dark.line).svg}`);
/** All variations on one page, for people who look for the right file. */
function overview() {
  const place = (svg, x, y, width) => svg.replace('<svg ', `<svg x="${x}" y="${y}" width="${width}" height="${width * (svg.match(/viewBox="0 0 (\d+) (\d+)"/)[2] / svg.match(/viewBox="0 0 (\d+)/)[1])}" `);
  const half = (x, color, theme) => `<rect x="${x}" width="800" height="1000" fill="${color}"/>${place(horizontal(theme), x + 70, 50, 660)}${place(stacked(theme), x + 60, 400, 330)}${place(alone(theme), x + 450, 400, 290)}`;
  return file(1600, 1240, `${half(0, '#FFFFFF', 'light')}${half(800, NIGHT, 'dark')}<rect y="1000" width="1600" height="240" fill="#E2E8F0"/><g color="${NIGHT}">${place(horizontal('one'), 70, 1035, 540)}</g>${place(tile(112), 800, 1045, 150)}${place(tile(256, 0.35), 1010, 1045, 150)}${place(tiny(), 1230, 1088, 64)}${place(tiny(), 1330, 1104, 32)}${place(tiny(), 1400, 1112, 16)}`);
}

const browser = await chromium.launch();
const page = await browser.newPage();
async function picture(svg, width, { type = 'png', background } = {}) {
  const [, w, h] = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  const height = Math.round(width * (h / w));
  await page.setViewportSize({ width, height });
  await page.setContent(`<style>body{margin:0;background:${background ?? 'transparent'}}svg{display:block;width:${width}px;height:${height}px}</style>${svg}`);
  return page.screenshot({ type, omitBackground: !background, ...(type === 'jpeg' && { quality: 88 }) });
}
/** An icon file holds one PNG for each size. */
async function ico(sizes) {
  const images = [];
  for (const size of sizes) images.push(await picture(tiny(), size));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  images.forEach((image, n) => {
    const entry = 6 + 16 * n;
    head.writeUInt8(sizes[n], entry);
    head.writeUInt8(sizes[n], entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(image.length, entry + 8);
    head.writeUInt32LE(at, entry + 12);
    at += image.length;
  });
  return Buffer.concat([head, ...images]);
}

const save = (name, content) => writeFileSync(here + name, content);
for (const theme of ['light', 'dark']) {
  save(`logo-${theme}.svg`, horizontal(theme));
  save(`logo-${theme}.png`, await picture(horizontal(theme), 2000));
  save(`logo-stacked-${theme}.svg`, stacked(theme));
  save(`logo-symbol-${theme}.svg`, alone(theme));
  save(`logo-symbol-${theme}.png`, await picture(alone(theme), 1000));
}
save('logo-monochrome.svg', horizontal('one'));
save('app-icon.svg', tile(112));
save('favicon.svg', tiny());
save('favicon.ico', await ico([16, 32, 48]));
// App stores and social networks round the corners themselves, so these are square and have no transparent parts.
save('app-icon.png', await picture(tile(0, 0.37), 1024, { background: NIGHT }));
save('social-profile.png', await picture(tile(0, 0.33), 800, { background: NIGHT }));
save('logo-preview.jpg', await picture(overview(), 1600, { type: 'jpeg', background: '#FFFFFF' }));

// What the two apps deliver.
for (const app of ['web', 'app']) {
  const folder = `${root}apps/${app}/public/`;
  for (const name of ['favicon.svg', 'favicon.ico']) copyFileSync(here + name, folder + name);
  copyFileSync(`${here}app-icon.svg`, `${folder}icon.svg`);
  writeFileSync(`${folder}apple-touch-icon.png`, await picture(tile(0, 0.4), 180, { background: NIGHT }));
}
const web = `${root}apps/web/public/`;
for (const size of [192, 512]) writeFileSync(`${web}icon-${size}.png`, await picture(tile(112), size));
// Android may cut this one to a circle. Everything important is within the middle 80 %.
writeFileSync(`${web}icon-maskable-512.png`, await picture(tile(0, 0.33), 512, { background: NIGHT }));
writeFileSync(`${web}social-card.jpg`, await picture(card(), 1200, { type: 'jpeg', background: NIGHT }));
await browser.close();
