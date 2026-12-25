import test from 'node:test'
import assert from 'node:assert/strict'
import { isPlatformAdminHost, platformAdminHost } from './platformHost'

function withHost(value: string | undefined, fn: () => void) {
  const saved = process.env.PLATFORM_ADMIN_HOST
  if (value === undefined) delete process.env.PLATFORM_ADMIN_HOST; else process.env.PLATFORM_ADMIN_HOST = value
  try { fn() } finally {
    if (saved === undefined) delete process.env.PLATFORM_ADMIN_HOST; else process.env.PLATFORM_ADMIN_HOST = saved
  }
}

test('no lock when PLATFORM_ADMIN_HOST is unset', () => {
  withHost(undefined, () => {
    assert.equal(platformAdminHost(), null)
    assert.equal(isPlatformAdminHost('www.welearnyoulearn.com'), true)
    assert.equal(isPlatformAdminHost(null), true)
  })
  withHost('  ', () => assert.equal(isPlatformAdminHost('anything'), true))
})

test('only the configured host is allowed', () => {
  withHost('Admin.WeLearnYouLearn.com', () => {
    assert.equal(isPlatformAdminHost('admin.welearnyoulearn.com'), true)
    assert.equal(isPlatformAdminHost('ADMIN.welearnyoulearn.com.'), true)
    assert.equal(isPlatformAdminHost('admin.welearnyoulearn.com:443'), true)
    assert.equal(isPlatformAdminHost('www.welearnyoulearn.com'), false)
    assert.equal(isPlatformAdminHost('admin.welearnyoulearn.com.evil.com'), false)
    assert.equal(isPlatformAdminHost('prototype-abc.vercel.app'), false)
    assert.equal(isPlatformAdminHost(null), false)
  })
})
