import { readNonNegativeInteger } from './violation.js'

const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ']

function readTriple(n, leading) {
  const hundreds = Math.floor(n / 100)
  const tens = Math.floor(n / 10) % 10
  const ones = n % 10
  const words = []
  if (hundreds || !leading) words.push(digits[hundreds], 'trăm')
  if (tens > 1) words.push(digits[tens], 'mươi')
  else if (tens === 1) words.push('mười')
  else if (ones && words.length) words.push('lẻ')
  if (ones === 1 && tens > 1) words.push('mốt')
  else if (ones === 4 && tens > 1) words.push('tư')
  else if (ones === 5 && tens) words.push('lăm')
  else if (ones) words.push(digits[ones])
  return words.join(' ')
}

export function amountInVietnamese(value) {
  let amount = readNonNegativeInteger(value)
  if (amount === null) return null
  if (amount === 0) return 'Không đồng'
  const parts = []
  for (let i = 0; amount > 0; i++) {
    const triple = amount % 1000
    amount = Math.floor(amount / 1000)
    if (triple) parts.unshift([readTriple(triple, !amount), units[i]].filter(Boolean).join(' '))
  }
  const phrase = parts.join(' ')
  return phrase[0].toUpperCase() + phrase.slice(1) + ' đồng'
}
