import test from 'node:test'
import assert from 'node:assert/strict'
import { expenseBillUrlPattern, parseBillUrl } from './expenseBills'

const cloud = 'demo'

test('accepts old public and new authenticated bills for the same school only', () => {
  const re = expenseBillUrlPattern(cloud, 7)
  assert.ok(re.test('https://res.cloudinary.com/demo/image/upload/v1700000000/expense-bills/school-7/abc.jpg'))
  assert.ok(re.test('https://res.cloudinary.com/demo/image/authenticated/v1700000000/expense-bills/school-7/abc.jpg'))
  assert.ok(re.test('https://res.cloudinary.com/demo/raw/authenticated/s--AbC_12--/v1/expense-bills/school-7/bill.pdf'))
  assert.ok(!re.test('https://res.cloudinary.com/demo/image/upload/v1/expense-bills/school-8/abc.jpg'))
  assert.ok(!re.test('https://res.cloudinary.com/other/image/upload/v1/expense-bills/school-7/abc.jpg'))
  assert.ok(!re.test('https://res.cloudinary.com/demo/image/private/v1/expense-bills/school-7/abc.jpg'))
  assert.ok(!re.test('https://res.cloudinary.com/demo/image/upload/v1/expense-bills/school-7/abc.jpg?x=1'))
})

test('parses image and raw bills into public id and format', () => {
  assert.deepEqual(parseBillUrl('https://res.cloudinary.com/demo/image/authenticated/v17/expense-bills/school-7/abc.jpg', cloud),
    { resourceType: 'image', deliveryType: 'authenticated', publicId: 'expense-bills/school-7/abc', format: 'jpg' })
  assert.deepEqual(parseBillUrl('https://res.cloudinary.com/demo/raw/authenticated/v17/expense-bills/school-7/bill.pdf', cloud),
    { resourceType: 'raw', deliveryType: 'authenticated', publicId: 'expense-bills/school-7/bill.pdf', format: '' })
  assert.equal(parseBillUrl('https://evil.example/expense-bills/school-7/abc.jpg', cloud), null)
})
