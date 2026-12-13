import assert from 'node:assert/strict'
import test from 'node:test'
import { isThemePreference, readThemePreference, resolveTheme, themeStorageKey } from '../src/theme/themePreferences.js'

function storageWith(value) {
  const state = { value, removed: false }
  return {
    state,
    getItem(key) {
      assert.equal(key, themeStorageKey)
      return state.value
    },
    removeItem(key) {
      assert.equal(key, themeStorageKey)
      state.removed = true
    },
  }
}

test('theme preferences default to dark and remove invalid stored values', () => {
  const empty = storageWith(null)
  assert.equal(readThemePreference(empty), 'dark')
  assert.equal(empty.state.removed, false)

  const invalid = storageWith('sepia')
  assert.equal(readThemePreference(invalid), 'dark')
  assert.equal(invalid.state.removed, true)
})

test('theme preferences accept only the three supported modes', () => {
  for (const mode of ['light', 'dark', 'system']) {
    assert.equal(isThemePreference(mode), true)
    assert.equal(readThemePreference(storageWith(mode)), mode)
  }
  for (const mode of ['', 'auto', 'LIGHT', null, 2]) {
    assert.equal(isThemePreference(mode), false)
  }
})

test('system mode resolves to current OS preference while explicit choice remains fixed', () => {
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('system', false), 'light')
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(resolveTheme('invalid', false), 'dark')
})
