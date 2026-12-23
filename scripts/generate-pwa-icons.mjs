import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'apps', 'web', 'public');
const iconsDir = path.join(publicDir, 'icons');

const requireFromServer = createRequire(path.join(rootDir, 'apps', 'server', 'package.json'));
const sharp = requireFromServer('sharp');

const CUBE_PATH =
  'M12 2 4 6.6v10.8L12 22l8-4.6V6.6L12 2zm0 3.2 4.8 2.8L12 10.8 7.2 8 12 5.2zm-1 7.6v5.4l-4.5-2.6v-5.4L11 12.8zm2 0 4.5-2.6v5.4L13 18.2v-5.4z';

function buildIconSvg({ size = 512, cubeScale = 0.56, rounded = true } = {}) {
  const rx = rounded ? Math.round(size * 0.22) : 0;
  const targetCube = size * cubeScale;
  const s = targetCube / 24;
  const tx = (size - 24 * s) / 2;
  const ty = (size - 24 * s) / 2;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <radialGradient id="glow" cx="50%" cy="18%" r="72%">
      <stop offset="0%" stop-color="#222633"/>
      <stop offset="58%" stop-color="#11131A"/>
      <stop offset="100%" stop-color="#0B0C10"/>
    </radialGradient>
    <linearGradient id="rim" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="rgba(255,255,255,0.22)"/>
      <stop offset="100%" stop-color="rgba(255,255,255,0.03)"/>
    </linearGradient>
  </defs>
  <rect width="${size}" height="${size}" rx="${rx}" fill="url(#glow)"/>
  ${
    rounded
      ? `<rect x="${Math.max(1, size * 0.008)}" y="${Math.max(1, size * 0.008)}" width="${
          size - Math.max(2, size * 0.016)
        }" height="${size - Math.max(2, size * 0.016)}" rx="${Math.max(0, rx - 2)}" fill="none" stroke="url(#rim)" stroke-width="${Math.max(
          1,
          size * 0.008
        )}"/>`
      : ''
  }
  <g transform="translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) scale(${s.toFixed(4)})">
    <path d="${CUBE_PATH}" fill="#FFFFFF"/>
  </g>
</svg>`;
}

async function generate() {
  fs.mkdirSync(iconsDir, { recursive: true });

  const faviconSvg = buildIconSvg({ size: 64, cubeScale: 0.62, rounded: true });
  fs.writeFileSync(path.join(publicDir, 'favicon.svg'), faviconSvg, 'utf-8');

  const standardSvg512 = Buffer.from(buildIconSvg({ size: 512, cubeScale: 0.56, rounded: true }));
  const maskableSvg512 = Buffer.from(buildIconSvg({ size: 512, cubeScale: 0.48, rounded: false }));
  const appleSvg180 = Buffer.from(buildIconSvg({ size: 180, cubeScale: 0.54, rounded: false }));

  await Promise.all([
    sharp(standardSvg512).resize(192, 192).png().toFile(path.join(iconsDir, 'icon-192.png')),
    sharp(standardSvg512).resize(512, 512).png().toFile(path.join(iconsDir, 'icon-512.png')),
    sharp(maskableSvg512).resize(512, 512).png().toFile(path.join(iconsDir, 'icon-512-maskable.png')),
    sharp(appleSvg180).resize(180, 180).flatten({ background: '#0B0C10' }).png().toFile(path.join(iconsDir, 'apple-touch-icon.png')),
  ]);

  console.log('[Cinebox] Generated PWA icons in apps/web/public/');
}

generate().catch((err) => {
  console.error(err);
  process.exit(1);
});
