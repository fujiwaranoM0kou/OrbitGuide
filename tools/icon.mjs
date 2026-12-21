// Format the installed Lucide Orbit SVG for the native Windows shell.
import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const svg = readFileSync('public/logo.svg', 'utf8').replace('currentColor', '#b49cff')
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const header = Buffer.alloc(6 + sizes.length * 16)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = header.length
const images = sizes.map((size, i) => {
  const buf = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
  const pos = 6 + i * 16
  header[pos] = size % 256
  header[pos + 1] = size % 256
  header.writeUInt16LE(1, pos + 4)
  header.writeUInt16LE(32, pos + 6)
  header.writeUInt32LE(buf.length, pos + 8)
  header.writeUInt32LE(offset, pos + 12)
  offset += buf.length
  return buf
})
mkdirSync('build', { recursive: true })
writeFileSync('build/orbit.ico', Buffer.concat([header, ...images]))
