#!/usr/bin/env node
// npm run icons: draws the Floodlight icon with only Node: the same mark as the app's sidebar logo (dark
// rays and a dot on a lime rounded square; .brand-mark in styles.css and the SVG in Sidebar.tsx), and
// writes build/icon.png (512), build/icon.ico (16 to 256, PNGs inside) and resources/icon.png (the window
// and tray icon).
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const LIME = [200, 242, 80] // #C8F250
const INK = [14, 20, 0] // #0E1400

// The mark, in the sidebar's units: a 28 square with 6 corners, the 16px SVG (viewBox 28) centred in it.
const K = 16 / 28
const at = (v) => 6 + v * K
const RAYS = [
  [5, 5, 11, 11],
  [3, 12, 10, 14],
  [12, 3, 14, 10]
].map(([x1, y1, x2, y2]) => [at(x1), at(y1), at(x2), at(y2)])
const HALF = (3 * K) / 2 // stroke 3, round caps
const DOT = { x: at(18), y: at(18), r: 7 * K }

const segDist = (px, py, [x1, y1, x2, y2]) => {
  const dx = x2 - x1
  const dy = y2 - y1
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

function draw(size) {
  const px = Buffer.alloc(size * size * 4)
  const u = 28 / size // units per pixel
  const cover = (d) => Math.min(1, Math.max(0, 0.5 - d / u)) // signed distance (units, inside < 0) → coverage
  const R = 6
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = (x + 0.5) * u
      const cy = (y + 0.5) * u
      // Rounded square.
      const qx = Math.max(R - cx, 0, cx - (28 - R))
      const qy = Math.max(R - cy, 0, cy - (28 - R))
      const a = cover(Math.hypot(qx, qy) - R)
      if (a <= 0) continue
      const ink = Math.max(cover(Math.min(...RAYS.map((r) => segDist(cx, cy, r))) - HALF), cover(Math.hypot(cx - DOT.x, cy - DOT.y) - DOT.r))
      const i = (y * size + x) * 4
      for (let k = 0; k < 3; k++) px[i + k] = Math.round(LIME[k] + (INK[k] - LIME[k]) * ink)
      px[i + 3] = Math.round(255 * a)
    }
  }
  return png(size, px)
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
const crc32 = (buf) => {
  let c = -1
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}
// An ICO holding a PNG per size (supported since Windows Vista), so the taskbar gets a sharp small one.
function ico(images) {
  const head = Buffer.alloc(6)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2) // icon
  head.writeUInt16LE(images.length, 4)
  let offset = 6 + 16 * images.length
  const entries = images.map(([size, buf]) => {
    const e = Buffer.alloc(16)
    e[0] = size >= 256 ? 0 : size
    e[1] = size >= 256 ? 0 : size
    e.writeUInt16LE(1, 4) // planes
    e.writeUInt16LE(32, 6) // bpp
    e.writeUInt32LE(buf.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += buf.length
    return e
  })
  return Buffer.concat([head, ...entries, ...images.map(([, b]) => b)])
}

mkdirSync('build', { recursive: true })
mkdirSync('resources', { recursive: true })
const big = draw(512)
writeFileSync('build/icon.png', big)
writeFileSync('build/icon.ico', ico([16, 20, 24, 32, 40, 48, 64, 256].map((n) => [n, draw(n)])))
writeFileSync('resources/icon.png', draw(256))
console.log('✓ wrote build/icon.png, build/icon.ico, resources/icon.png')
