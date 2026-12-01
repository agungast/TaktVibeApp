import { describe, it, expect } from 'vitest'
import { briefingFallback } from '../../server/utils/aiFallbacks'

describe('AI briefing fallback', () => {
  it('menghitung ringkasan dan menyarankan fokus urgent', () => {
    const result = briefingFallback(
      'daily',
      [{ title: 'A' }],
      [{ title: 'B', priority: 'HIGH' }, { title: 'C', priority: 'URGENT' }]
    )

    expect(result.summary_markdown).toContain('# Briefing Harian')
    expect(result.summary_markdown).toContain('- Selesai: 1')
    expect(result.summary_markdown).toContain('- Tertunda: 2')
    expect(result.summary_markdown).toContain('- Prioritas Tinggi/Urgent: 2')
    expect(result.summary_markdown).toContain('Selesaikan tugas prioritas tinggi/urgent')
    expect(result.highlights).toEqual(['1 tugas selesai', '2 prioritas perlu perhatian'])
  })

  it('memakai judul mingguan dan fokus ringan bila tidak ada prioritas tinggi', () => {
    const result = briefingFallback('weekly', [], [{ title: 'B', priority: 'LOW' }])
    expect(result.summary_markdown).toContain('# Briefing Mingguan')
    expect(result.summary_markdown).toContain('Lanjutkan tugas tertunda')
  })
})
