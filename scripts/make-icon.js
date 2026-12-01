'use strict';

// Generates assets/tray.ico with several sizes, so Windows can pick a
// sharp image for the tray (16-32 px) and the installer (256 px) instead
// of scaling one large image down.

const fs = require('node:fs');
const path = require('node:path');

const SIZES = [16, 24, 32, 48, 256];
const GRID = 32; // The design is drawn on a 32x32 grid and scaled per size.
const BAR = [241, 238, 230];
const BACKGROUND = [31, 33, 40];

function isBar(gx, gy) {
  return (gx >= 8 && gx <= 11 && gy >= 17 && gy <= 24) ||
    (gx >= 14 && gx <= 17 && gy >= 12 && gy <= 24) ||
    (gx >= 20 && gx <= 23 && gy >= 7 && gy <= 24);
}

function isCorner(gx, gy) {
  return (gx < 3 || gx > 28) && (gy < 3 || gy > 28);
}

// One 32-bit BMP image as stored inside an ICO: header, bottom-up BGRA
// pixels, then an all-zero AND mask (alpha already carries transparency).
function bitmap(size) {
  const maskStride = Math.ceil(size / 32) * 4;
  const pixelBytes = size * size * 4;
  const image = Buffer.alloc(40 + pixelBytes + maskStride * size);
  image.writeUInt32LE(40, 0);
  image.writeInt32LE(size, 4);
  image.writeInt32LE(size * 2, 8); // ICO bitmaps count the mask in the height.
  image.writeUInt16LE(1, 12);
  image.writeUInt16LE(32, 14);
  image.writeUInt32LE(pixelBytes, 20);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = Math.floor(x * GRID / size);
      const gy = Math.floor(y * GRID / size);
      const color = isBar(gx, gy) ? BAR : BACKGROUND;
      const offset = 40 + ((size - 1 - y) * size + x) * 4;
      image[offset] = color[2];
      image[offset + 1] = color[1];
      image[offset + 2] = color[0];
      image[offset + 3] = isCorner(gx, gy) ? 0 : 255;
    }
  }
  return image;
}

const images = SIZES.map(bitmap);
const header = Buffer.alloc(6 + 16 * SIZES.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(SIZES.length, 4);
let offset = header.length;
SIZES.forEach((size, index) => {
  const entry = 6 + index * 16;
  header[entry] = size % 256; // 0 means 256.
  header[entry + 1] = size % 256;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(images[index].length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += images[index].length;
});

const directory = path.join(__dirname, '..', 'assets');
fs.mkdirSync(directory, { recursive: true });
fs.writeFileSync(path.join(directory, 'tray.ico'), Buffer.concat([header, ...images]));
