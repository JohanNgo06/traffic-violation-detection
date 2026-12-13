import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkDraft, draftFor, loadFineRules, ruleMatrix, saveFineRule,
} from '../src/services/fineRuleData.js'
import { formatVnd } from '../src/utils/violation.js'

const sample = {
  _id: 'rule/1', violationType: 'RED_LIGHT', vehicleType: 'car',
  minFine: 0, maxFine: 90000, defaultFine: 30000, decreeClause: 'Mẫu kiểm thử',
}
const draft = draftFor(sample)
const patch = { minFine: 0, maxFine: 90000, defaultFine: 45100, decreeClause: 'Nội dung thay đổi' }

test('groups only returned pairs, filters both axes and preserves full overview totals', async () => {
  const { rules } = await loadFineRules(async () => [
    sample,
    { ...sample, _id: 'b', violationType: 'SPEEDING' },
    { ...sample, _id: 'c', vehicleType: 'motorcycle' },
  ])
  const matrix = ruleMatrix(rules)
  assert.deepEqual(matrix.totals, [3, 2, 2])
  assert.deepEqual(matrix.groups.map(group => [group.code, group.rows.length, group.offset]), [
    ['RED_LIGHT', 2, 0], ['SPEEDING', 1, 2],
  ])
  assert.equal(ruleMatrix(rules, 'SPEEDING', 'motorbike').groups.length, 0)
  const filtered = ruleMatrix(rules, 'RED_LIGHT', 'motorbike')
  assert.deepEqual(filtered.totals, matrix.totals)
  assert.equal(filtered.groups[0].rows[0].id, 'c')
  assert.equal(ruleMatrix([]).totals, null)
})

test('fetches all declared pages before use, rejects partial or failed data', async () => {
  const pages = []
  const data = await loadFineRules(async ({ page = 1 }) => {
    pages.push(page)
    return { fineRules: [{ ...sample, _id: page }], pagination: { page, total: 2, totalPages: 2 } }
  })
  assert.deepEqual(pages, [1, 2])
  assert.equal(data.rules.length, 2)
  for (const meta of [{ success: false }, { total: 2, totalPages: 1 }, { page: 2 }, { nextCursor: 'x' }]) {
    await assert.rejects(loadFineRules(async () => ({ rules: [sample], ...meta })))
  }
  await assert.rejects(loadFineRules(async () => '<html>'))
  let requests = 0
  await assert.rejects(loadFineRules(async () => ({
    rules: [{ id: 'a' }], hasMore: ++requests < 4,
  })))
  assert.equal(requests, 2)
})

test('missing amounts never become zero, invalid ranges are visible and missing identity locks editing', async () => {
  const { rules } = await loadFineRules(async () => [
    { ...sample, _id: null, defaultFine: null, decreeClause: null },
    { ...sample, _id: 'other', maxFine: -1, minFine: '' },
    { ...sample, _id: 'a', vehicleType: null },
    { ...sample, _id: 'b', defaultFine: '0', maxFine: '0' },
  ])
  assert.equal(rules[0].defaultFine, null)
  assert.equal(draftFor(rules[0]).defaultFine, '')
  assert.equal(rules[0].decreeClause, '')
  assert.ok(rules[0].blocked && rules[2].blocked)
  assert.equal(rules[1].invalid, true)
  assert.equal(rules[1].minFine, null)
  assert.equal(rules[3].invalid, false)
  assert.equal(formatVnd(rules[3].defaultFine), '0đ')
  assert.equal(ruleMatrix(rules).totals, null)
})

test('requires finite non-negative safe integers in every amount field', () => {
  for (const field of ['minFine', 'maxFine', 'defaultFine']) {
    for (const value of ['', '  ', '-1', '0.1', '1,5', '1.000', '1e3', 'NaN', 'Infinity',
      NaN, Infinity, null, true, '9007199254740992']) {
      const result = checkDraft({ ...draft, [field]: value }, sample)
      assert.ok(result.errors[field])
      assert.equal(result.payload, null)
    }
  }
  const highest = String(Number.MAX_SAFE_INTEGER)
  assert.equal(checkDraft({ ...draft, defaultFine: highest, maxFine: highest }, sample).payload.maxFine,
    Number.MAX_SAFE_INTEGER)
})

test('checks ordering, changes, payload whitelist and optional decree text', () => {
  assert.equal(checkDraft(draft, sample).dirty, false)
  assert.deepEqual(checkDraft({ ...draft, minFine: '00' }, sample).changed, [])
  assert.ok(checkDraft({ ...draft, minFine: '50000' }, sample).errors.defaultFine)
  assert.ok(checkDraft({ ...draft, defaultFine: '90001' }, sample).errors.defaultFine)
  assert.ok(checkDraft({ ...draft, minFine: '90001' }, sample).errors.maxFine)
  const result = checkDraft({ ...draft, vehicleType: 'truck', decreeClause: '', defaultFine: '0' }, sample)
  assert.deepEqual(result.changed, ['defaultFine', 'decreeClause'])
  assert.deepEqual(result.payload, { minFine: 0, maxFine: 90000, defaultFine: 0, decreeClause: '' })
})

test('global and per-rule read-only responses prevent any PUT', async () => {
  for (const response of [
    { canEdit: false, rules: [sample] }, { permissions: { canUpdate: false }, rules: [sample] },
    [{ ...sample, decreeClause: { value: 'test' } }], [{ ...sample, readOnly: true }], [{ ...sample, _id: null }], [{ ...sample, _id: '..' }],
  ]) {
    const list = await loadFineRules(async () => response)
    let sent = false
    await assert.rejects(saveFineRule(list.rules[0], patch, list, () => { sent = true }))
    assert.equal(sent, false)
  }
})

test('updates only the selected rule from a confirmed response and leaves the initial table untouched', async () => {
  const list = await loadFineRules(async () => [sample, { ...sample, _id: 'second' }])
  let calls = 0
  for (const invalid of [draft, { ...draft, defaultFine: '-3' }]) {
    await assert.rejects(saveFineRule(list.rules[0], invalid, list, async () => { calls++ }))
  }
  assert.equal(calls, 0)
  const result = await saveFineRule(list.rules[0], { ...patch, id: 'wrong' }, list, async (id, data) => {
    assert.equal(id, sample._id)
    assert.deepEqual(data, patch)
    return { fineRule: { ...sample, ...data } }
  })
  assert.equal(list.rules[0].defaultFine, sample.defaultFine)
  assert.equal(result.rules[0].defaultFine, patch.defaultFine)
  assert.equal(result.rules[1], list.rules[1])
})

test('acknowledgment alone needs a matching GET, failed and mismatched results never commit', async () => {
  const list = await loadFineRules(async () => [sample])
  const save = (resp, rows) => saveFineRule(list.rules[0], patch, list, async () => resp, async () => rows)
  const refreshed = await save({ success: true }, [{ ...sample, ...patch }])
  assert.equal(refreshed.rules[0].decreeClause, patch.decreeClause)
  for (const resp of [{ success: false }, {}, '<html>', { ...sample, _id: 'wrong' },
    { ...sample, vehicleType: 'bus' }, { success: true }, '']) {
    await assert.rejects(save(resp, [sample]))
  }
  for (const status of [401, 403, 404, 500]) {
    const error = { response: { status } }
    await assert.rejects(saveFineRule(list.rules[0], patch, list, async () => { throw error }), e => e === error)
  }
  assert.equal(list.rules[0].defaultFine, sample.defaultFine)
})
