import { describe, it, expect } from 'vitest'
import { quickParseFallback } from '../../server/utils/aiFallbacks'

describe('AI quick-parse fallback', () => {
  it('mendeteksi prioritas URGENT', () => {
    expect(quickParseFallback('Bayar domain segera, penting sekali').priority).toBe('URGENT')
  })

  it('mendeteksi prioritas HIGH dan LOW', () => {
    expect(quickParseFallback('Tugas penting minggu ini').priority).toBe('HIGH')
    expect(quickParseFallback('Rapikan folder, prioritas rendah').priority).toBe('LOW')
  })

  it('memakai MEDIUM jika tidak ada kata prioritas', () => {
    expect(quickParseFallback('Beli kopi').priority).toBe('MEDIUM')
  })

  it('mengurai angka estimasi dari jam atau menit', () => {
    expect(quickParseFallback('Kerja estimasi 1.5 jam').estimated_hours).toBe(1.5)
    expect(quickParseFallback('Kerja 30 menit').estimated_hours).toBe(30)
    expect(quickParseFallback('Kerja besok').estimated_hours).toBe(0)
  })

  it('menghasilkan struktur lengkap dengan mode fallback', () => {
    const result = quickParseFallback('Beli domain')
    expect(result.success).toBe(true)
    expect(result.isFallback).toBe(true)
    expect(result.title).toBe('Beli domain')
    expect(result.tags.length).toBeGreaterThan(0)
    expect(result.due_date).toBeNull()
  })
})
