import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import { deflateSync } from 'node:zlib';

// Original CubiDock geometric mark for Microsoft Store (AppX) assets.
// Same cube-above-dock geometry as scripts/generate-icon.mjs. No Minecraft assets.
const COLORS = {
  tile: [0x12, 0x23, 0x3f],
  cubeTop: [0x7f, 0xe3, 0xff],
  cubeLeft: [0x2f, 0x9b, 0xff],
  cubeRight: [0x1b, 0x5e, 0xd6],
  dock: [0xff, 0xc8, 0x57],
};
const SUPERSAMPLE = 4;

const ASSETS = [
  { name: 'StoreLogo.png', width: 50, height: 50, mode: 'square' },
  { name: 'Square44x44Logo.png', width: 44, height: 44, mode: 'square' },
  { name: 'Square150x150Logo.png', width: 150, height: 150, mode: 'square' },
  { name: 'SmallTile.png', width: 71, height: 71, mode: 'square' },
  { name: 'LargeTile.png', width: 310, height: 310, mode: 'square' },
  // Wide tile: logo centered at 150x150 on a transparent 310x150 canvas, no stretch.
  { name: 'Wide310x150Logo.png', width: 310, height: 150, mode: 'wide' },
];

function roundedRectContains(x, y, left, top, right, bottom, radius) {
  if (x < left || x > right || y < top || y > bottom) {
    return false;
  }
  const cx = Math.min(Math.max(x, left + radius), right - radius);
  const cy = Math.min(Math.max(y, top + radius), bottom - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function pointInPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const intersects =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function sampleColor(x, y) {
  if (!roundedRectContains(x, y, 0.06, 0.06, 0.94, 0.94, 0.2)) {
    return null;
  }
  if (roundedRectContains(x, y, 0.2, 0.73, 0.8, 0.83, 0.05)) {
    return COLORS.dock;
  }
  const top = [
    [0.5, 0.18],
    [0.76, 0.33],
    [0.5, 0.48],
    [0.24, 0.33],
  ];
  const left = [
    [0.24, 0.33],
    [0.5, 0.48],
    [0.5, 0.7],
    [0.24, 0.55],
  ];
  const right = [
    [0.5, 0.48],
    [0.76, 0.33],
    [0.76, 0.55],
    [0.5, 0.7],
  ];
  if (pointInPolygon(x, y, top)) {
    return COLORS.cubeTop;
  }
  if (pointInPolygon(x, y, left)) {
    return COLORS.cubeLeft;
  }
  if (pointInPolygon(x, y, right)) {
    return COLORS.cubeRight;
  }
  return COLORS.tile;
}

function renderRgba(asset) {
  const { width, height, mode } = asset;
  const pixels = Buffer.alloc(width * height * 4);
  const samples = SUPERSAMPLE * SUPERSAMPLE;
  const logoSize = mode === 'wide' ? height : Math.min(width, height);
  const offsetX = mode === 'wide' ? Math.floor((width - logoSize) / 2) : 0;
  const offsetY = mode === 'wide' ? Math.floor((height - logoSize) / 2) : 0;
  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      let alphaSum = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const fx = px + (sx + 0.5) / SUPERSAMPLE - offsetX;
          const fy = py + (sy + 0.5) / SUPERSAMPLE - offsetY;
          if (fx < 0 || fy < 0 || fx >= logoSize || fy >= logoSize) {
            continue;
          }
          const x = fx / logoSize;
          const y = fy / logoSize;
          const color = sampleColor(x, y);
          if (color !== null) {
            alphaSum += 1;
            rSum += color[0];
            gSum += color[1];
            bSum += color[2];
          }
        }
      }
      const offset = (py * width + px) * 4;
      if (alphaSum > 0) {
        pixels[offset] = Math.round(rSum / alphaSum);
        pixels[offset + 1] = Math.round(gSum / alphaSum);
        pixels[offset + 2] = Math.round(bSum / alphaSum);
        pixels[offset + 3] = Math.round((alphaSum / samples) * 255);
      }
    }
  }
  return pixels;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const scanlines = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    scanlines[rowStart] = 0;
    rgba.copy(scanlines, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(scanlines, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const outputDir = path.resolve(process.cwd(), 'build', 'appx');
await mkdir(outputDir, { recursive: true });
for (const asset of ASSETS) {
  const png = encodePng(asset.width, asset.height, renderRgba(asset));
  const output = path.join(outputDir, asset.name);
  await writeFile(output, png);
  console.log(
    `[cubidock] wrote ${output} (${asset.width}x${asset.height}, ${png.length} bytes)`,
  );
}
