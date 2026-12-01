import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { useTaskCore } from '../app/stores/modules/taskCore'

function makeCtx(insertError: { message: string } | null = null) {
  const single = vi.fn().mockResolvedValue({
    data: { id: 't1', title: 'Beli domain', priority: 'MEDIUM', status: 'TODO' },
    error: insertError
  })
  const select = vi.fn(() => ({ single }))
  const insert = vi.fn(() => ({ select }))
  const supabase = {
    from: vi.fn(() => ({ insert })),
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1' } } }) },
    storage: { from: vi.fn() }
  }
  const ctx = {
    supabase,
    user: ref({ id: 'u1' }),
    tasks: ref([] as any[]),
    pending: ref(false),
    uploading: ref(false),
    projects: ref([] as any[]),
    selectedTaskForDetail: ref(null as any),
    toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
    parseTags: (v: any) => (Array.isArray(v) ? v : []),
    uploadSingleFile: vi.fn(),
    removeStoragePaths: vi.fn()
  }
  return { ctx, supabase, insert, single }
}

describe('useTaskCore.addTask', () => {
  it('menyimpan tugas dan menambahkannya ke state', async () => {
    const { ctx } = makeCtx()
    const core = useTaskCore(ctx)

    const saved = await core.addTask('Beli domain')

    expect(saved).toBe(true)
    expect(ctx.tasks.value).toHaveLength(1)
    expect(ctx.tasks.value[0].title).toBe('Beli domain')
    expect(ctx.tasks.value[0].priority).toBe('MEDIUM')
    expect(ctx.uploading.value).toBe(false)
  })

  it('mengembalikan false dan tidak mengubah state saat insert gagal', async () => {
    const { ctx } = makeCtx({ message: 'insert gagal' })
    const core = useTaskCore(ctx)

    const saved = await core.addTask({ taskText: 'Beli domain', files: [] })

    expect(saved).toBe(false)
    expect(ctx.tasks.value).toHaveLength(0)
    expect(ctx.toast.error).toHaveBeenCalled()
  })

  it('membersihkan file yang terupload saat insert gagal', async () => {
    const { ctx } = makeCtx({ message: 'insert gagal' })
    ctx.uploadSingleFile = vi.fn().mockResolvedValue({ filePath: 'public/u1/a.png', isPrivate: false, fileType: 'image/png' })
    const core = useTaskCore(ctx)

    await core.addTask({ taskText: 'Beli domain', files: [{} as any] })

    expect(ctx.removeStoragePaths).toHaveBeenCalledWith(['public/u1/a.png'])
  })
})
