/**
 * Icon style specifications that shape the drawing contract.
 *
 * A library picks one spec; its grid/stroke/radius guidance is folded into the
 * prompt the model receives, so an icon set follows a recognised mainstream
 * convention instead of an ad-hoc style. These are prompt presets only — the
 * actual constraints still come from the library tokens and are enforced by
 * validateIconSvg.
 *
 * Sources (read-only reference, treated as data):
 *   - https://ant.design/components/icon-cn
 *   - https://lucide.dev/guide/design/icon-design-guide
 *   - https://fontawesome.com
 *   - https://m3.material.io/styles/icons/overview
 *   - https://heroicons.com
 */

export const ICON_SPECS = {
  antd: {
    id: 'antd',
    zh: 'Ant Design',
    en: 'Ant Design',
    grid: 24,
    stroke: 2,
    guidance: [
      'Ant Design icon spec: accurate and simple, built from circle / square / triangle.',
      'Uniform stroke weight; rounded outer corners, square inner corners; flat with no perspective.',
      'Key contour lines on a 24 grid; keep the visual mass optically centred.',
    ],
  },
  lucide: {
    id: 'lucide',
    zh: 'Lucide',
    en: 'Lucide',
    grid: 24,
    stroke: 2,
    guidance: [
      'Lucide icon spec: clean outline on a 24 grid with a constant 2-unit stroke.',
      'Round line caps and round joins; open, airy geometry with consistent corner radii.',
      'Keep shapes simple and legible at 16px; avoid filled areas.',
    ],
  },
  fontawesome: {
    id: 'fontawesome',
    zh: 'Font Awesome',
    en: 'Font Awesome',
    grid: 16,
    stroke: 0,
    guidance: [
      'Font Awesome icon spec: designed on a 16-unit grid, bold and compact.',
      'Prefer solid, filled silhouettes with clear, recognisable mass.',
      'Keep details minimal so the icon reads at small sizes.',
    ],
  },
  material: {
    id: 'material',
    zh: 'Material Symbols',
    en: 'Material Symbols',
    grid: 24,
    stroke: 2,
    guidance: [
      'Material Symbols spec: 24 grid, geometric and systematic.',
      'Flat, geometric forms with consistent stroke weight and generous optical spacing.',
      'Avoid decorative detail; favour clear silhouettes that work as filled or outlined.',
    ],
  },
  heroicons: {
    id: 'heroicons',
    zh: 'Heroicons',
    en: 'Heroicons',
    grid: 24,
    stroke: 1.5,
    guidance: [
      'Heroicons spec: 24 grid with a lighter 1.5-unit stroke for the outline style.',
      'Friendly, approachable shapes with round joins and restrained detail.',
      'Must read clearly as both outline and solid variants.',
    ],
  },
}

export const ICON_SPEC_IDS = Object.keys(ICON_SPECS)

/** Default spec id used by libraries created before this setting existed. */
export const DEFAULT_ICON_SPEC = 'antd'

export function normalizeIconSpec(value) {
  return ICON_SPEC_IDS.includes(value) ? value : DEFAULT_ICON_SPEC
}
