import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { containsPath } from './fsx.js'

const MAX_REFERENCE_BYTES = 4 * 1024 * 1024

/** Read a reference file from inside the workspace with a size bound. */
export async function readReference(root, requested) {
  const target = isAbsolute(requested) ? resolve(requested) : resolve(root, requested)
  if (!containsPath(root, target)) throw new Error(`reference "${requested}" leaves the session workspace`)
  const data = await readFile(target).catch((error) => {
    if (error?.code === 'ENOENT') throw new Error(`reference file not found: ${requested}`)
    throw error
  })
  if (data.byteLength > MAX_REFERENCE_BYTES) {
    throw new Error(`reference file is ${data.byteLength} bytes; the limit is ${MAX_REFERENCE_BYTES}`)
  }
  const head = data.subarray(0, 512).toString('utf8')
  const digest = createHash('sha256').update(data).digest('hex').slice(0, 12)
  if (/<svg[\s>]/i.test(head)) return { kind: 'svg', text: data.toString('utf8'), digest }
  if (data[0] === 0x89 && data[1] === 0x50) return { kind: 'png', data: new Uint8Array(data), digest }
  throw new Error('reference must be an SVG file or a PNG image')
}

const round = (value) => String(Math.round(value * 1000) / 1000)

function parseViewBox(value) {
  if (!value) return undefined
  const nums = value.trim().split(/[\s,]+/).map(Number)
  if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n)) || nums[2] <= 0 || nums[3] <= 0) return undefined
  return { x: nums[0], y: nums[1], w: nums[2], h: nums[3] }
}

/**
 * Rewrite an SVG reference onto the 24-unit grid.
 *
 * Shapes are kept as markup inside one group whose transform maps the source
 * viewBox onto the grid, so the derived icon inherits the library's style
 * tokens (stroke width, caps, joins) instead of the source's own look.
 */
export function deriveFromSvg(text) {
  const viewBox = parseViewBox(/viewBox\s*=\s*["']([^"']+)["']/i.exec(text)?.[1])
  const widthAttr = Number(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i.exec(text)?.[1])
  const heightAttr = Number(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i.exec(text)?.[1])
  const box = viewBox ?? (widthAttr > 0 && heightAttr > 0
    ? { x: 0, y: 0, w: widthAttr, h: heightAttr }
    : { x: 0, y: 0, w: 24, h: 24 })
  const inner = text
    .replace(/^[\s\S]*?<svg[^>]*>/i, '')
    .replace(/<\/svg>[\s\S]*$/i, '')
    .replace(/<\?xml[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(title|desc|metadata|defs)[\s\S]*?<\/\1>/gi, '')
    .trim()
  if (inner.length === 0) throw new Error('reference SVG contains no drawing elements')
  const scale = Math.min(24 / box.w, 24 / box.h)
  const dx = (24 - box.w * scale) / 2 - box.x * scale
  const dy = (24 - box.h * scale) / 2 - box.y * scale
  const transform = `translate(${round(dx)} ${round(dy)}) scale(${round(scale)})`
  return { kind: 'svg', raw: `<g transform="${transform}">${inner}</g>`, transform, viewBox: box }
}

/**
 * Trace a PNG silhouette into rectangles on the 24 grid.
 *
 * A square downsample with majority coverage and per-row run merging is
 * deterministic: the same PNG always yields the same geometry, so re-running a
 * generation never produces a "new" style.
 */
export function tracePng(bytes, resolution = 24) {
  const { width, height, rgba } = decodePng(bytes)
  const size = Math.max(8, Math.round(resolution))
  const cellW = width / size
  const cellH = height / size
  const grid = []
  for (let y = 0; y < size; y += 1) {
    const row = []
    for (let x = 0; x < size; x += 1) {
      let opaque = 0
      let total = 0
      const x0 = Math.floor(x * cellW)
      const y0 = Math.floor(y * cellH)
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * cellW))
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * cellH))
      for (let py = y0; py < y1 && py < height; py += 1) {
        for (let px = x0; px < x1 && px < width; px += 1) {
          const index = (py * width + px) * 4
          const luminance = 0.2126 * rgba[index] + 0.7152 * rgba[index + 1] + 0.0722 * rgba[index + 2]
          if (rgba[index + 3] > 40 && luminance < 200) opaque += 1
          total += 1
        }
      }
      row.push(total > 0 && opaque / total >= 0.5)
    }
    grid.push(row)
  }
  if (!grid.some((row) => row.some(Boolean))) {
    throw new Error('reference PNG has no visible dark shape to trace; use an image with a clear silhouette')
  }
  const rects = []
  for (let y = 0; y < size; y += 1) {
    let start = -1
    for (let x = 0; x <= size; x += 1) {
      const filled = x < size && grid[y][x]
      if (filled && start < 0) start = x
      if (!filled && start >= 0) {
        rects.push({ x: start, y, w: x - start })
        start = -1
      }
    }
  }
  const scale = 20 / size
  const offset = 2
  const parts = rects.map((rect) => {
    const x = round(offset + rect.x * scale)
    const y = round(offset + rect.y * scale)
    const w = round(rect.w * scale)
    const h = round(scale)
    return `M${x} ${y}h${w}v${h}h${-w}z`
  })
  return { kind: 'png', parts, cells: rects.length, resolution: size }
}

/** Minimal PNG decoder for 8-bit RGB/RGBA, non-interlaced images. */
export function decodePng(bytes) {
  const buf = Buffer.from(bytes)
  if (buf[0] !== 0x89 || buf[1] !== 0x50) throw new Error('not a PNG file')
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  const idat = []
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset)
    const type = buf.subarray(offset + 4, offset + 8).toString('latin1')
    const data = buf.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
      if (data[12] !== 0) throw new Error('interlaced PNG references are not supported; re-save it as a normal PNG')
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset += 12 + length
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error('reference PNG must be 8-bit RGB or RGBA; re-save it without a palette or 16-bit depth')
  }
  if (width * height > 4_000_000) throw new Error('reference PNG is larger than 4 megapixels; downscale it first')
  const channels = colorType === 6 ? 4 : 3
  const raw = new Uint8Array(inflateSync(Buffer.concat(idat)))
  const stride = width * channels
  const rgba = new Uint8Array(width * height * 4)
  const line = new Uint8Array(stride)
  const prev = new Uint8Array(stride)
  let position = 0
  for (let y = 0; y < height; y += 1) {
    const filter = raw[position]
    position += 1
    line.set(raw.subarray(position, position + stride))
    position += stride
    unfilter(filter, line, prev, channels)
    for (let x = 0; x < width; x += 1) {
      const src = x * channels
      const dst = (y * width + x) * 4
      rgba[dst] = line[src]
      rgba[dst + 1] = line[src + 1]
      rgba[dst + 2] = line[src + 2]
      rgba[dst + 3] = channels === 4 ? line[src + 3] : 255
    }
    prev.set(line)
  }
  return { width, height, rgba }
}

function unfilter(filter, line, prev, bpp) {
  for (let index = 0; index < line.length; index += 1) {
    const left = index >= bpp ? line[index - bpp] : 0
    const up = prev[index]
    const upLeft = index >= bpp ? prev[index - bpp] : 0
    let value = line[index]
    switch (filter) {
      case 0: break
      case 1: value += left; break
      case 2: value += up; break
      case 3: value += (left + up) >> 1; break
      case 4: value += paeth(left, up, upLeft); break
      default: throw new Error(`unsupported PNG filter ${filter}`)
    }
    line[index] = value & 0xff
  }
}

const paeth = (a, b, c) => {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}
