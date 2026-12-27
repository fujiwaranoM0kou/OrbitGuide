function fits(width: number, height: number) {
  return width > 0 && height > 0 && width <= 16384 && height <= 16384 && width * height <= 40_000_000
}

async function header(file: File, offset: number) {
  return new DataView(await file.slice(offset, offset + 4096).arrayBuffer())
}

async function jpegBounds(file: File, data: DataView) {
  // Skip length-prefixed metadata, including embedded EXIF thumbnails.
  let base = 0
  let p = 2
  while (base + p < file.size) {
    if (p + 10 > data.byteLength) {
      base += p
      data = await header(file, base)
      p = 0
    }
    if (data.getUint8(p++) !== 0xff) return false
    if (data.getUint8(p) === 0xff) continue
    const marker = data.getUint8(p++)
    if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xda)) return false
    const length = data.getUint16(p)
    if (length < 2 || base + p + length > file.size) return false
    if (marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const components = data.getUint8(p + 7)
      return (
        components > 0 && length === 8 + 3 * components && fits(data.getUint16(p + 5), data.getUint16(p + 3))
      )
    }
    p += length
  }
  return false
}

function webpBounds(data: DataView, size: number) {
  const end = data.getUint32(4, true) + 8
  const length = data.getUint32(16, true)
  if (end > size || 20 + length + (length & 1) > end) return false
  switch (data.getUint32(12)) {
    case 0x56503820: // VP8 key frame
      if (length < 10 || data.getUint8(20) & 1 || (data.getUint32(22) & 0xffffff) !== 0x9d012a) return false
      return fits(data.getUint16(26, true) & 0x3fff, data.getUint16(28, true) & 0x3fff)
    case 0x5650384c: {
      // VP8L
      if (length < 5 || data.getUint8(20) !== 0x2f) return false
      const bits = data.getUint32(21, true)
      return bits >>> 29 === 0 && fits((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
    }
    case 0x56503858: // VP8X canvas
      return (
        length === 10 && fits((data.getUint32(24, true) & 0xffffff) + 1, (data.getUint32(26, true) >>> 8) + 1)
      )
    default:
      return false
  }
}

/** Preflight declared dimensions only. The browser still validates the compressed data. */
export async function safeImage(file: File): Promise<boolean> {
  try {
    const data = await header(file, 0)
    if (data.getUint16(0) === 0xffd8) return await jpegBounds(file, data)
    if (data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a) {
      return (
        data.byteLength >= 33 &&
        data.getUint32(8) === 13 &&
        data.getUint32(12) === 0x49484452 &&
        fits(data.getUint32(16), data.getUint32(20))
      )
    }
    return data.getUint32(0) === 0x52494646 && data.getUint32(8) === 0x57454250 && webpBounds(data, file.size)
  } catch {
    // Truncated header or unreadable file.
    return false
  }
}
