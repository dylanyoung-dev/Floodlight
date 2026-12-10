#!/usr/bin/env node
// npm run icons: draws the Floodlight icon (a lime floodlight beam on graphite) with only Node, and
// writes build/icon.png (512), build/icon.ico (256, PNG inside) and resources/icon.png (the window
// and tray icon). Replace these with a designed icon whenever there is one; nothing else changes.
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const BG = [10, 10, 10]
const PANEL = [22, 22, 22]
const LIME = [200, 242, 80]

function draw(size) {
  const px = Buffer.alloc(size * size * 4)
  const s = size / 512
  const r = 96 * s // corner radius
  const lamp = { x: 256 * s, y: 132 * s, r: 46 * s }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      // Rounded square mask (soft 1px edge).
      const dx = Math.max(r - x, 0, x - (size - 1 - r))
      const dy = Math.max(r - y, 0, y - (size - 1 - r))
      const edge = Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5))
      if (edge <= 0) continue
      let c = y > 360 * s ? PANEL : BG
      let a = edge
      // The beam: a cone opening downward from the lamp, fading with distance.
      const by = y - lamp.y
      if (by > 0) {
        const half = 18 * s + by * 0.62
        const off = Math.abs(x - lamp.x)
        if (off < half) {
          const fade = Math.max(0, 1 - by / (380 * s)) * 0.55 * Math.min(1, (half - off) / (10 * s))
          c = c.map((v, k) => Math.round(v + (LIME[k] - v) * fade))
        }
      }
      // Ground line the beam lands on.
      if (Math.abs(y - 360 * s) < 5 * s && x > 92 * s && x < 420 * s) c = LIME
      // The lamp.
      const d = Math.hypot(x - lamp.x, y - lamp.y)
      if (d < lamp.r) c = LIME
      px[i] = c[0]
      px[i + 1] = c[1]
      px[i + 2] = c[2]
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
// An ICO holding one 256px PNG (supported since Windows Vista).
function ico(pngBuf) {
  const head = Buffer.alloc(22)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2) // icon
  head.writeUInt16LE(1, 4) // one image
  head[6] = 0 // 256 wide
  head[7] = 0 // 256 high
  head.writeUInt16LE(1, 10) // planes
  head.writeUInt16LE(32, 12) // bpp
  head.writeUInt32LE(pngBuf.length, 14)
  head.writeUInt32LE(22, 18)
  return Buffer.concat([head, pngBuf])
}

mkdirSync('build', { recursive: true })
mkdirSync('resources', { recursive: true })
const big = draw(512)
writeFileSync('build/icon.png', big)
writeFileSync('build/icon.ico', ico(draw(256)))
writeFileSync('resources/icon.png', draw(256))
console.log('✓ wrote build/icon.png, build/icon.ico, resources/icon.png')
