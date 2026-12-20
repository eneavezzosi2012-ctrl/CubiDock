import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import { deflateSync } from 'node:zlib';

// Original CubiDock geometric mark: a light-topped isometric cube above a
// warm dock tray on a dark rounded-square tile. No Minecraft assets are used.
const SIZES = [16, 24, 32, 48, 64, 128, 256];
const SUPERSAMPLE = 4;

const COLORS = {
  tile: [0x12, 0x23, 0x3f],
  cubeTop: [0x7f, 0xe3, 0xff],
  cubeLeft: [0x2f, 0x9b, 0xff],
  cubeRight: [0x1b, 0x5e, 0xd6],
  dock: [0xff, 0xc8, 0x57],
};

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

function renderRgba(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const samples = SUPERSAMPLE * SUPERSAMPLE;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let alphaSum = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const x = (px + (sx + 0.5) / SUPERSAMPLE) / size;
          const y = (py + (sy + 0.5) / SUPERSAMPLE) / size;
          const color = sampleColor(x, y);
          if (color !== null) {
            alphaSum += 1;
            rSum += color[0];
            gSum += color[1];
            bSum += color[2];
          }
        }
      }
      const offset = (py * size + px) * 4;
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

function encodePng(size, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const scanlines = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    scanlines[rowStart] = 0;
    rgba.copy(scanlines, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = deflateSync(scanlines, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeDib(size, rgba) {
  const header = Buffer.alloc(40);
  const rowBytes = Math.ceil(size / 8 / 4) * 4;
  const xorBytes = size * size * 4;
  const maskBytes = rowBytes * size;
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(xorBytes, 20);
  const xor = Buffer.alloc(xorBytes);
  const mask = Buffer.alloc(maskBytes);
  let xorOffset = 0;
  for (let y = size - 1; y >= 0; y -= 1) {
    for (let x = 0; x < size; x += 1) {
      const source = (y * size + x) * 4;
      const r = rgba[source];
      const g = rgba[source + 1];
      const b = rgba[source + 2];
      const a = rgba[source + 3];
      xor[xorOffset] = b;
      xor[xorOffset + 1] = g;
      xor[xorOffset + 2] = r;
      xor[xorOffset + 3] = a;
      xorOffset += 4;
      if (a === 0) {
        const maskRow = (size - 1 - y) * rowBytes;
        mask[maskRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  return Buffer.concat([header, xor, mask]);
}

function buildIco() {
  const entries = SIZES.map((size) => {
    const rgba = renderRgba(size);
    const data = size === 256 ? encodePng(size, rgba) : encodeDib(size, rgba);
    return { size, data };
  });
  const headerSize = 6 + entries.length * 16;
  let offset = headerSize;
  const directory = Buffer.alloc(6 + entries.length * 16);
  directory.writeUInt16LE(0, 0);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(entries.length, 4);
  entries.forEach((entry, index) => {
    const base = 6 + index * 16;
    directory[base] = entry.size === 256 ? 0 : entry.size;
    directory[base + 1] = entry.size === 256 ? 0 : entry.size;
    directory[base + 2] = 0;
    directory[base + 3] = 0;
    directory.writeUInt16LE(1, base + 4);
    directory.writeUInt16LE(32, base + 6);
    directory.writeUInt32LE(entry.data.length, base + 8);
    directory.writeUInt32LE(offset, base + 12);
    offset += entry.data.length;
  });
  return Buffer.concat([directory, ...entries.map((entry) => entry.data)]);
}

const args = process.argv.slice(2);
let output = path.resolve(process.cwd(), 'build', 'icon.ico');
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--output') {
    const next = args[i + 1];
    if (next === undefined) {
      console.error('Missing value for --output');
      process.exit(1);
    }
    output = path.resolve(process.cwd(), next);
    i += 1;
  } else {
    console.error(`Unknown argument: ${args[i]}`);
    process.exit(1);
  }
}

const ico = buildIco();
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, ico);
console.log(
  `[cubidock] wrote ${output} (${ico.length} bytes; sizes: ${SIZES.join(', ')})`,
);
