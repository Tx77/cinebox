import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');
const publicDir = path.join(rootDir, 'apps', 'web', 'public');
const iconsDir = path.join(publicDir, 'icons');

const requireFromServer = createRequire(path.join(rootDir, 'apps', 'server', 'package.json'));
const sharp = requireFromServer('sharp');

const BMP_ICO_SIZES = [16, 24, 32, 48, 64];
const PNG_ICO_SIZES = [128, 256];
const ALL_ICO_SIZES = [...BMP_ICO_SIZES, ...PNG_ICO_SIZES];
const BG_COLOR = { r: 11, g: 12, b: 16, alpha: 1 }; // #0B0C10
const PNG_OPTS = { compressionLevel: 9, adaptiveFiltering: true };

function buildRoundedMaskSvg(size) {
  const rx = Math.round(size * 0.22);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <rect width="${size}" height="${size}" rx="${rx}" ry="${rx}" fill="#ffffff"/>
    </svg>`
  );
}

function buildRimHighlightSvg(size) {
  const rx = Math.round(size * 0.22);
  const strokeW = Math.max(1, Number((size * 0.008).toFixed(2)));
  const inset = strokeW * 0.5;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <defs>
        <linearGradient id="rim" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18"/>
          <stop offset="45%" stop-color="#ffffff" stop-opacity="0.06"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      <rect x="${inset}" y="${inset}" width="${size - strokeW}" height="${size - strokeW}" rx="${Math.max(
        0,
        rx - inset
      )}" ry="${Math.max(0, rx - inset)}" fill="none" stroke="url(#rim)" stroke-width="${strokeW}"/>
    </svg>`
  );
}

async function renderRoundedRgba(srcPath, size) {
  const base = await sharp(srcPath)
    .resize(size, size, { fit: 'cover' })
    .ensureAlpha()
    .toBuffer();

  const composites = [{ input: buildRoundedMaskSvg(size), blend: 'dest-in' }];
  if (size >= 48) {
    composites.push({ input: buildRimHighlightSvg(size), blend: 'over' });
  }

  return sharp(base).composite(composites);
}

async function renderRoundedPng(srcPath, size) {
  return (await renderRoundedRgba(srcPath, size)).png(PNG_OPTS).toBuffer();
}

async function renderRoundedBmpDib(srcPath, size) {
  const { data, info } = await (await renderRoundedRgba(srcPath, size))
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const xorSize = w * h * 4;
  const andRowBytes = Math.ceil(w / 32) * 4;
  const andSize = andRowBytes * h;

  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(w, 4); // biWidth
  header.writeInt32LE(h * 2, 8); // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // biCompression = BI_RGB
  header.writeUInt32LE(xorSize + andSize, 20); // biSizeImage

  const xorMask = Buffer.alloc(xorSize);
  const andMask = Buffer.alloc(andSize);

  for (let y = 0; y < h; y++) {
    const srcRow = h - 1 - y; // BMP is bottom-up
    const andRowStart = y * andRowBytes;
    for (let x = 0; x < w; x++) {
      const si = (srcRow * w + x) * 4;
      const di = (y * w + x) * 4;
      const r = data[si];
      const g = data[si + 1];
      const b = data[si + 2];
      const a = data[si + 3];
      xorMask[di] = b;
      xorMask[di + 1] = g;
      xorMask[di + 2] = r;
      xorMask[di + 3] = a;

      if (a < 128) {
        andMask[andRowStart + (x >> 3)] |= 1 << (7 - (x & 7));
      }
    }
  }

  return Buffer.concat([header, xorMask, andMask]);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(entries.length, 4);

  const dirBuffers = [];
  let offset = 6 + entries.length * 16;

  for (const { size, data } of entries) {
    const dir = Buffer.alloc(16);
    dir.writeUInt8(size === 256 ? 0 : size, 0); // width (0 means 256)
    dir.writeUInt8(size === 256 ? 0 : size, 1); // height (0 means 256)
    dir.writeUInt8(0, 2); // color count
    dir.writeUInt8(0, 3); // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bit count
    dir.writeUInt32LE(data.length, 8); // bytes in res
    dir.writeUInt32LE(offset, 12); // image offset
    dirBuffers.push(dir);
    offset += data.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...entries.map((e) => e.data)]);
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

async function applyIcon() {
  const customArg = process.argv[2]?.trim();
  const isCustom = Boolean(customArg);
  const srcPath = isCustom
    ? path.resolve(customArg)
    : path.join(iconsDir, 'icon-512.png');

  if (!fs.existsSync(srcPath)) {
    throw new Error(`Icon source file not found: ${srcPath}`);
  }

  const srcStat = fs.statSync(srcPath);
  console.log(`[Cinebox] Source icon: ${srcPath} (${formatKb(srcStat.size)})`);

  fs.mkdirSync(iconsDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const outputs = [];

  if (isCustom) {
    const innerSize = Math.round(512 * 0.86);
    const [icon512Buf, icon192Buf, favicon64Buf, safeInnerBuf, apple180Buf] = await Promise.all([
      renderRoundedPng(srcPath, 512),
      renderRoundedPng(srcPath, 192),
      renderRoundedPng(srcPath, 64),
      sharp(srcPath)
        .resize(innerSize, innerSize, { fit: 'cover' })
        .flatten({ background: '#0B0C10' })
        .png(PNG_OPTS)
        .toBuffer(),
      sharp(srcPath)
        .resize(180, 180, { fit: 'cover' })
        .flatten({ background: '#0B0C10' })
        .png(PNG_OPTS)
        .toBuffer(),
    ]);

    const maskable512Buf = await sharp({
      create: { width: 512, height: 512, channels: 4, background: BG_COLOR },
    })
      .composite([{ input: safeInnerBuf, gravity: 'center' }])
      .flatten({ background: '#0B0C10' })
      .png(PNG_OPTS)
      .toBuffer();

    const faviconSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><image width="64" height="64" href="data:image/png;base64,${favicon64Buf.toString('base64')}"/></svg>\n`,
      'utf-8'
    );

    const files = [
      [path.join(iconsDir, 'icon-512.png'), icon512Buf],
      [path.join(iconsDir, 'icon-192.png'), icon192Buf],
      [path.join(publicDir, 'favicon.png'), favicon64Buf],
      [path.join(publicDir, 'favicon.svg'), faviconSvg],
      [path.join(iconsDir, 'icon-512-maskable.png'), maskable512Buf],
      [path.join(iconsDir, 'apple-touch-icon.png'), apple180Buf],
    ];

    for (const [filePath, buf] of files) {
      fs.writeFileSync(filePath, buf);
      outputs.push(`${path.relative(rootDir, filePath)}: ${formatKb(buf.length)}`);
    }
  } else {
    // Even without a new source file, keep favicon.svg synced with the current favicon.png/icon-512.png
    const favicon64Buf = await renderRoundedPng(srcPath, 64);
    const faviconSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><image width="64" height="64" href="data:image/png;base64,${favicon64Buf.toString('base64')}"/></svg>\n`,
      'utf-8'
    );
    fs.writeFileSync(path.join(publicDir, 'favicon.png'), favicon64Buf);
    fs.writeFileSync(path.join(publicDir, 'favicon.svg'), faviconSvg);
    outputs.push(`${path.relative(rootDir, path.join(publicDir, 'favicon.png'))}: ${formatKb(favicon64Buf.length)}`);
    outputs.push(`${path.relative(rootDir, path.join(publicDir, 'favicon.svg'))}: ${formatKb(faviconSvg.length)}`);
  }

  // Hybrid BMP-DIB (16..64) + PNG (128, 256) ICO for universal Windows Shell / Explorer / Edge compatibility
  const icoEntries = [];
  for (const size of BMP_ICO_SIZES) {
    icoEntries.push({ size, data: await renderRoundedBmpDib(srcPath, size) });
  }
  for (const size of PNG_ICO_SIZES) {
    icoEntries.push({ size, data: await renderRoundedPng(srcPath, size) });
  }

  const icoBuf = encodeIco(icoEntries);
  const icoHash = crypto.createHash('sha256').update(icoBuf).digest('hex').slice(0, 8);

  const icoPath = path.join(iconsDir, 'cinebox.ico');
  const rootFaviconIco = path.join(publicDir, 'favicon.ico');
  fs.writeFileSync(icoPath, icoBuf);
  fs.writeFileSync(rootFaviconIco, icoBuf);
  outputs.push(`${path.relative(rootDir, icoPath)}: ${formatKb(icoBuf.length)} (${ALL_ICO_SIZES.join('/')})`);
  outputs.push(`${path.relative(rootDir, rootFaviconIco)}: ${formatKb(icoBuf.length)} (${ALL_ICO_SIZES.join('/')})`);

  // Write content-hashed copy inside gitignored data/ to bust Windows Explorer icon cache immediately
  for (const entry of fs.readdirSync(dataDir)) {
    if (/^cinebox-icon-[a-f0-9]+\.ico$/i.test(entry)) {
      fs.rmSync(path.join(dataDir, entry), { force: true });
    }
  }
  const hashedIcoPath = path.join(dataDir, `cinebox-icon-${icoHash}.ico`);
  fs.writeFileSync(hashedIcoPath, icoBuf);
  fs.writeFileSync(path.join(dataDir, '.desktop-icon-path'), hashedIcoPath, 'utf-8');
  outputs.push(`${path.relative(rootDir, hashedIcoPath)}: ${formatKb(icoBuf.length)} (desktop cache-bust)`);

  console.log('[Cinebox] Generated compressed icons:');
  for (const line of outputs) {
    console.log(`  - ${line}`);
  }
}

applyIcon().catch((err) => {
  console.error(err);
  process.exit(1);
});
