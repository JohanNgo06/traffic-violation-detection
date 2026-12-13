import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_VIDEO_BYTES, readVideoInfo, videoFileError } from '../src/utils/videoUpload.js'
import { videoSeconds } from '../src/utils/violation.js'
import { publicLookupResult } from '../src/services/publicLookup.js'

const video = { name: 'clip.Mp4', type: 'video/mp4', size: 1 }

test('F15 kiểm tra cả phần mở rộng và MIME của video', () => {
  assert.equal(videoFileError(video), null)
  for (const change of [{ name: 'clip.avi' }, { name: '.mp4' }, { type: '' }, { type: 'text/plain' }]) {
    assert.match(videoFileError({ ...video, ...change }), /video\/mp4/)
  }
})

test('F15 tệp rỗng và giới hạn 500 MiB', () => {
  assert.equal(MAX_VIDEO_BYTES, 524288000)
  assert.match(videoFileError({ ...video, size: 0 }), /rỗng/)
  assert.equal(videoFileError({ ...video, size: MAX_VIDEO_BYTES }), null)
  assert.match(videoFileError({ ...video, size: MAX_VIDEO_BYTES + 1 }), /500 MiB/)
})

test('F15 cần kích thước và thời lượng video đọc được', () => {
  const info = { videoWidth: 640, videoHeight: 360, duration: 3.5 }
  assert.deepEqual(readVideoInfo(info), { width: 640, height: 360, duration: 3.5 })
  for (const field of Object.keys(info)) {
    for (const value of [0, -1, NaN, Infinity, undefined]) {
      assert.equal(readVideoInfo({ ...info, [field]: value }), null)
    }
  }
})

test('F17 giữ đúng mốc đầu video và giá trị giây hợp lệ', () => {
  for (const value of [0, '0', ' 0.0 ']) assert.equal(videoSeconds(value), 0)
  assert.equal(videoSeconds(12.75), 12.75)
  assert.equal(videoSeconds(' 12.75 '), 12.75)
})

test('F17 không ép dữ liệu thiếu hoặc sai kiểu thành giây', () => {
  for (const value of [null, undefined, '', ' ', false, true, [], [0], {}, NaN, Infinity, -2, '12s']) {
    assert.equal(videoSeconds(value), null)
  }
})

const plate = 'QA-1'
const row = { isPublic: true, violationType: 'WRONG_WAY', processingStatus: 'UNPAID' }
const lookup = changes => publicLookupResult({
  licensePlate: plate, violations: [row], unresolvedCount: 0, ...changes,
}, plate)

test('F21 UNPAID mâu thuẫn với số chưa xử lý bằng 0, vẫn kiểm tra quyền công khai trước', () => {
  assert.deepEqual(lookup({}), { state: 'conflict' })
  assert.equal(lookup({ unresolvedCount: '0', unresolvedFineAmount: 0 }).state, 'conflict')
  assert.equal(lookup({ violations: [{ ...row, isPublic: false }] }).state, 'invalid')
  assert.equal(lookup({ isPublic: false }).state, 'restricted')
})

test('F21 không kết luận đã xử lý hết khi còn trang', () => {
  assert.equal(lookup({ violations: [], hasMore: true }).state, 'partial')
  const paid = [{ ...row, processingStatus: 'PAID' }]
  assert.equal(lookup({ violations: paid, pagination: { totalPages: 2 } }).state, 'partial')
  assert.equal(lookup({ violations: paid }).state, 'ready')
  assert.equal(lookup({ violations: [] }).count, 0)
})

test('F21 thiếu tổng và trạng thái, không suy từ hậu kiểm hoặc tiền từng lỗi', () => {
  const result = lookup({ unresolvedCount: undefined, violations: [
    { ...row, processingStatus: undefined, reviewStatus: 'VERIFIED', fineAmount: 300 },
  ] })
  assert.equal(result.state, 'ready')
  assert.equal(result.count, null)
  assert.equal(result.amount, null)
  assert.equal(result.records[0].status, null)
})
