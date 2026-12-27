import assert from 'node:assert/strict'
import { safeImage } from '../src/imageBounds.ts'

const check = async (bytes, expected) => assert.equal(await safeImage(new File([bytes], 'test')), expected)

function png(w, h) {
  const data = Buffer.from('89504e470d0a1a0a0000000d494844520000000000000000080600000000000000', 'hex')
  data.writeUInt32BE(w, 16)
  data.writeUInt32BE(h, 20)
  return data
}

for (const [w, h] of [
  [2560, 1080],
  [3840, 2160],
  [7680, 4320],
  [8000, 5000],
  [1, 16384],
]) {
  await check(png(w, h), true)
}
for (const [w, h] of [
  [0, 1],
  [1, 0],
  [8000, 5001],
  [16385, 1],
  [1, 16385],
]) {
  await check(png(w, h), false)
}
await check(png(10, 10).subarray(0, 24), false)
await check(Buffer.alloc(0), false)
await check(Buffer.alloc(100), false)

const jpeg = Buffer.from('ffd8ffc0000b0804380a0001011100', 'hex')
await check(jpeg, true)
await check(jpeg.subarray(0, 13), false)
const progressive = Buffer.concat([Buffer.from('ffd8ffe12002', 'hex'), Buffer.alloc(8192), jpeg.subarray(2)])
progressive[8199] = 0xc2
await check(progressive, true)
jpeg.writeUInt16BE(16385, 9)
await check(jpeg, false)
await check(Buffer.from('ffd8ffe10000ffc0', 'hex'), false)

function webp(type, payload) {
  const data = Buffer.alloc(20 + payload.length + (payload.length & 1))
  data.write('RIFF')
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WEBP' + type, 8)
  data.writeUInt32LE(payload.length, 16)
  payload.copy(data, 20)
  return data
}
for (const [w, h, ok] of [
  [7680, 4320, true],
  [8000, 5001, false],
]) {
  const vp8 = Buffer.from('0000009d012a00000000', 'hex')
  vp8.writeUInt16LE(w, 6)
  vp8.writeUInt16LE(h, 8)
  await check(webp('VP8 ', vp8), ok)
  const lossless = Buffer.alloc(5)
  lossless[0] = 0x2f
  lossless.writeUInt32LE((w - 1) | ((h - 1) << 14), 1)
  await check(webp('VP8L', lossless), ok)
  const extended = Buffer.alloc(10)
  extended.writeUIntLE(w - 1, 4, 3)
  extended.writeUIntLE(h - 1, 7, 3)
  await check(webp('VP8X', extended), ok)
}
await check(webp('VP8 ', Buffer.alloc(10)), false)
await check(webp('VP8X', Buffer.alloc(9)), false)
