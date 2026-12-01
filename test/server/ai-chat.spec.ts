import { describe, it, expect } from 'vitest'
import { chatFallback } from '../../server/utils/aiFallbacks'

describe('AI chat fallback', () => {
  it('menyebut jumlah tugas URGENT', () => {
    const result = chatFallback('Tugas prioritas mana yang mendesak?', [{ priority: 'URGENT' }])
    expect(result.reply).toContain('1 tugas prioritas URGENT')
    expect(result.suggested_action).toBeNull()
  })

  it('memberi tahu bila tidak ada tugas URGENT', () => {
    const result = chatFallback('Prioritas minggu ini?', [{ priority: 'LOW' }])
    expect(result.reply).toContain('tidak ada tugas URGENT')
  })

  it('memberi jawaban umum untuk pertanyaan di luar prioritas', () => {
    const result = chatFallback('Halo', [])
    expect(result.reply).toContain('Saya bisa meringkas tugas aktif')
    expect(result.suggested_action).toBeNull()
  })
})
