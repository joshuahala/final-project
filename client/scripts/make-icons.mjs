// Generates the placeholder PWA icons (a white clock on the brand purple) into public/.
// Run with: node scripts/make-icons.mjs   Replace the PNGs with real artwork whenever you like.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const BG = [0x86, 0x3b, 0xff]
const FG = [0xff, 0xff, 0xff]

// Is the point (x, y), in a 0..1 square, part of the clock drawing?
function inClock(x, y) {
  const dx = x - 0.5
  const dy = y - 0.5
  const r = Math.hypot(dx, dy)
  if (Math.abs(r - 0.27) < 0.03) return true // ring
  const segment = (x2, y2) => {
    // distance from the center to the point's projection onto the hand
    const t = Math.max(0, Math.min(1, (dx * x2 + dy * y2) / (x2 * x2 + y2 * y2)))
    return Math.hypot(dx - t * x2, dy - t * y2) < 0.025
  }
  return segment(0, -0.19) || segment(0.13, 0.07)
}

function png(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size)
  const samples = 3
  for (let py = 0; py < size; py++) {
    raw[py * (size * 3 + 1)] = 0 // no filter
    for (let px = 0; px < size; px++) {
      let hits = 0
      for (let sy = 0; sy < samples; sy++)
        for (let sx = 0; sx < samples; sx++)
          if (inClock((px + (sx + 0.5) / samples) / size, (py + (sy + 0.5) / samples) / size)) hits++
      const a = hits / (samples * samples)
      for (let c = 0; c < 3; c++)
        raw[py * (size * 3 + 1) + 1 + px * 3 + c] = Math.round(BG[c] * (1 - a) + FG[c] * a)
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(zlib.crc32(body), out.length - 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const publicDir = path.resolve(import.meta.dirname, '../public')
// The artwork stays inside the center 80%, so the same image works as a maskable icon.
const files = { 'icons/icon-192.png': 192, 'icons/icon-512.png': 512, 'icons/icon-maskable-512.png': 512, 'apple-touch-icon.png': 180 }
for (const [name, size] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(publicDir, name)), { recursive: true })
  fs.writeFileSync(path.join(publicDir, name), png(size))
  console.log('wrote', name)
}
