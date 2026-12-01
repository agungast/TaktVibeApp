import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { useTaskCore } from '../app/stores/modules/taskCore'

function makeCtx(updateError: { message: string } | null = null) {
  const eq = vi.fn().mockResolvedValue({ error: updateError })
  const update = vi.fn(() => ({ eq }))
  const supabase = { from: vi.fn(() => ({ update })) }
  const ctx = {
    supabase,
    user: ref({ id: 'u1' }),
    tasks: ref([{ id: 't1', title: 'Tugas A', status: 'TODO' }] as any[]),
    pending: ref(false),
    uploading: ref(false),
    projects: ref([] as any[]),
    selectedTaskForDetail: ref(null as any),
    toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
    parseTags: (v: any) => (Array.isArray(v) ? v : []),
    uploadSingleFile: vi.fn(),
    removeStoragePaths: vi.fn()
  }
  return { ctx, update, eq }
}

describe('task status', () => {
  it('toggle TODO -> DONE secara optimistic', async () => {
    const { ctx } = makeCtx()
    const core = useTaskCore(ctx)
    const task = ctx.tasks.value[0]

    await core.toggleTask(task)

    expect(ctx.tasks.value[0].status).toBe('DONE')
    expect(ctx.toast.success).toHaveBeenCalled()
  })

  it('updateTaskStatus mengirim status dan is_completed', async () => {
    const { ctx, update } = makeCtx()
    const core = useTaskCore(ctx)

    await core.updateTaskStatus(ctx.tasks.value[0], 'DONE')

    expect(update).toHaveBeenCalledWith({ status: 'DONE', is_completed: true })
    expect(ctx.tasks.value[0].status).toBe('DONE')
  })

  it('updateTaskStatus memutar balik status saat database menolak', async () => {
    const { ctx } = makeCtx({ message: 'update gagal' })
    const core = useTaskCore(ctx)

    await core.updateTaskStatus(ctx.tasks.value[0], 'DONE')

    expect(ctx.tasks.value[0].status).toBe('TODO')
    expect(ctx.toast.error).toHaveBeenCalled()
  })

  it('toggleTask memutar balik status saat database menolak', async () => {
    const { ctx } = makeCtx({ message: 'update gagal' })
    const core = useTaskCore(ctx)

    await core.toggleTask(ctx.tasks.value[0])

    expect(ctx.tasks.value[0].status).toBe('TODO')
    expect(ctx.toast.error).toHaveBeenCalled()
  })
})
