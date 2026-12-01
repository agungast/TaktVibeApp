import { describe, it, expect } from 'vitest'
import { generateSmartFallbackSubtasks } from '../../server/utils/aiFallbacks'

describe('AI breakdown fallback', () => {
  it('memilih cabang bug/error', () => {
    const subtasks = generateSmartFallbackSubtasks('Fix bug login', '')
    expect(subtasks).toHaveLength(5)
    expect(subtasks[0]).toContain('Reproduksi bug')
  })

  it('memilih cabang autentikasi', () => {
    expect(generateSmartFallbackSubtasks('Login auth', '')).toHaveLength(4)
  })

  it('memilih cabang API/database', () => {
    expect(generateSmartFallbackSubtasks('Migrasi database', '')).toHaveLength(4)
  })

  it('memakai cabang generik untuk tugas biasa', () => {
    const subtasks = generateSmartFallbackSubtasks('Beli kopi', '')
    expect(subtasks).toHaveLength(5)
    expect(subtasks[0]).toContain('Beli kopi')
  })
})
