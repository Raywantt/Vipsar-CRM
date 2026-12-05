import { describe, expect, it } from 'vitest'
import { whatsappHref, whatsappNumber } from './whatsapp'

describe('whatsappNumber', () => {
  it('puts India in front of a ten-digit mobile', () => {
    expect(whatsappNumber('9876543210')).toBe('919876543210')
    expect(whatsappNumber('98765 43210')).toBe('919876543210')
  })
  it('drops a leading trunk 0', () => {
    expect(whatsappNumber('09876543210')).toBe('919876543210')
  })
  it('keeps a number already carrying 91', () => {
    expect(whatsappNumber('+91 98765-43210')).toBe('919876543210')
    expect(whatsappNumber('919876543210')).toBe('919876543210')
  })
  it('gives null for anything else', () => {
    expect(whatsappNumber(null)).toBeNull()
    expect(whatsappNumber('')).toBeNull()
    expect(whatsappNumber('12345')).toBeNull()
    expect(whatsappNumber('0161 2345678 9')).toBeNull()
  })
})

describe('whatsappHref', () => {
  it('builds a wa.me link or null', () => {
    expect(whatsappHref('9876543210')).toBe('https://wa.me/919876543210')
    expect(whatsappHref('abc')).toBeNull()
  })
})
