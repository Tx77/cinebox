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

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const BG_COLOR = { r: 11, g: 12, b: 16, alpha: 1 }; // #0B0C10

function encodePngIco(entries) {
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

async function applyIcon() {
  const customArg = process.argv[2]?.trim();
  const isCustom = Boolean(customArg);
  const srcPath = isCustom
    ? path.resolve(customArg)
    : path.join(iconsDir, 'icon-512.png');

  if (!fs.existsSync(srcPath)) {
    throw new Error(`Icon source file not found: ${srcPath}`);
  }

  fs.mkdirSync(iconsDir, { recursive: true });

  if (isCustom) {
    console.log(`[Cinebox] Updating PWA icons from ${srcPath}...`);
    const safeInner = await sharp(srcPath)
      .resize(Math.round(512 * 0.84), Math.round(512 * 0.84), { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();

    await Promise.all([
      sharp(srcPath).resize(512, 512, { fit: 'cover' }).png().toFile(path.join(iconsDir, 'icon-512.png')),
      sharp(srcPath).resize(192, 192, { fit: 'cover' }).png().toFile(path.join(iconsDir, 'icon-192.png')),
      sharp({ create: { width: 512, height: 512, channels: 4, background: BG_COLOR } })
        .composite([{ input: safeInner, gravity: 'center' }])
        .png()
        .toFile(path.join(iconsDir, 'icon-512-maskable.png')),
      sharp(srcPath)
        .resize(180, 180, { fit: 'cover' })
        .flatten({ background: '#0B0C10' })
        .png()
        .toFile(path.join(iconsDir, 'apple-touch-icon.png')),
    ]);
  }

  const icoEntries = [];
  for (const size of ICO_SIZES) {
    const data = await sharp(srcPath)
      .resize(size, size, { fit: 'cover' })
      .png()
      .toBuffer();
    icoEntries.push({ size, data });
  }

  const icoPath = path.join(iconsDir, 'cinebox.ico');
  fs.writeFileSync(icoPath, encodePngIco(icoEntries));
  console.log(`[Cinebox] Generated multi-size Windows icon: ${icoPath} (${ICO_SIZES.join(', ')} px)`);
}

applyIcon().catch((err) => {
  console.error(err);
  process.exit(1);
});
