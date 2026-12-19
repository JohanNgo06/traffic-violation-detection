import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const css = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8')
const light = css.match(/:root\[data-theme="light"\]\s*\{([^}]+)\}/)[1]
const tokens = Object.fromEntries([...light.matchAll(/--tv-([\w-]+):\s*(#[\da-f]{6});/gi)]
  .map(([, key, hex]) => [key, hex]))

// Relative luminance of the sRGB colors used for text and solid light surfaces.
function luminance(key) {
  assert.ok(tokens[key], `Missing light color for ${key}`)
  const [r, g, b] = tokens[key].slice(1).match(/../g).map(pair => {
    const channel = parseInt(pair, 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function checkContrast(text, background, minimum = 4.5) {
  const a = luminance(text)
  const b = luminance(background)
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  assert.ok(ratio >= minimum, `${text} on ${background} has contrast ${ratio.toFixed(2)}`)
}

test('light labels, input text and focus rings stand out on panel surfaces', () => {
  for (const surface of ['background', 'surface', 'elevated']) {
    checkContrast('text-primary', surface)
    checkContrast('text-secondary', surface)
    checkContrast('focus', surface, 3)
  }
})

test('light feedback and selected states have readable foreground colors', () => {
  for (const status of ['success', 'danger', 'warning']) {
    checkContrast(`${status}-text`, `${status}-soft`)
  }
  checkContrast('accent-hover', 'success-soft')
  checkContrast('surface', 'accent')
})

test('all four light violation colors remain legible on white', () => {
  for (const type of ['red', 'orange', 'purple', 'yellow']) {
    checkContrast(`violation-${type}`, 'surface')
  }
})
