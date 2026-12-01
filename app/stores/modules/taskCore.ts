import type {
  Task,
  TaskStatus,
  TaskPriority,
  Subtask,
  TaskAttachment,
  SelectedUploadFile,
  TaskFormSubmitPayload,
  TaskEditPayload
} from '~/types/task'
import { logError, logWarn } from '~/utils/logger'

const PUBLIC_BUCKET = 'project-crud'

export function useTaskCore(ctx: any) {
  const supabase = ctx.supabase
  const user = ctx.user
  const tasks = ctx.tasks
  const pending = ctx.pending
  const uploading = ctx.uploading
  const projects = ctx.projects
  const selectedTaskForDetail = ctx.selectedTaskForDetail
  const toast = ctx.toast
  const parseTags = ctx.parseTags
  const uploadSingleFile = ctx.uploadSingleFile
  const removeStoragePaths = ctx.removeStoragePaths

  async function fetchTasks(): Promise<void> {
    pending.value = true
    try {
      let currentUserId = user.value?.id
      if (!currentUserId && import.meta.client) {
        try {
          const { data: userData } = await supabase.auth.getUser()
          currentUserId = userData?.user?.id
        } catch {}
      }

      let query: any = supabase
        .from('todos')
        .select('*, task_attachments(*), subtasks(*)')
        .order('created_at', { ascending: false })

      if (currentUserId) {
        query = query.eq('user_id', currentUserId)
      }

      let { data, error } = await query

      // Fallback jika tabel subtasks belum dimigrasi di remote Supabase.
      if (error && (error.message?.includes('subtasks') || error.code === 'PGRST204' || error.message?.includes('relation'))) {
        logWarn('Tabel subtasks belum dibuat di Supabase remote. Mengambil data tugas tanpa relasi subtasks.')
        let fallbackQuery: any = supabase
          .from('todos')
          .select('*, task_attachments(*)')
          .order('created_at', { ascending: false })
        if (currentUserId) {
          fallbackQuery = fallbackQuery.eq('user_id', currentUserId)
        }
        const fallback = await fallbackQuery
        data = fallback.data
        error = fallback.error
      }

      if (error) {
        logError('Error fetching tasks:', error)
      } else {
        tasks.value = (data ?? []).map((t: any) => {
          const rawAtts: TaskAttachment[] = t.task_attachments ?? []
          const seen = new Set<string | number>()
          const uniqueAtts = rawAtts.filter(a => {
            if (seen.has(a.id)) return false
            seen.add(a.id)
            return true
          })
          const rawSubtasks: Subtask[] = (t.subtasks ?? []).sort(
            (a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          )
          const taskName = t.title || ''
          return {
            ...t,
            title: taskName,
            priority: t.priority || 'MEDIUM',
            status: t.status || (t.is_completed ? 'DONE' : 'TODO'),
            tags: parseTags(t.tags),
            due_date: t.due_date || null,
            estimated_hours: Number(t.estimated_hours || 0),
            actual_hours: Number(t.actual_hours || 0),
            description_markdown: t.description_markdown || '',
            cover_image_url: t.cover_image_url || t.image_url || null,
            project_id: t.project_id || null,
            project: projects.value.find(p => String(p.id) === String(t.project_id)) || null,
            task_attachments: uniqueAtts,
            subtasks: rawSubtasks
          }
        }) as Task[]
      }
    } catch (err) {
      logError('Unexpected error fetching tasks:', err)
    } finally {
      pending.value = false
    }
  }

  /**
   * Mengembalikan true HANYA jika task tersimpan di database. Caller wajib
   * memeriksa nilai balik sebelum mereset form agar input user tidak hilang.
   */
  async function addTask(
    payloadOrText: TaskFormSubmitPayload | string,
    filesOrUndefined: SelectedUploadFile[] = []
  ): Promise<boolean> {
    uploading.value = true

    try {
      const isObject = typeof payloadOrText === 'object'
      const taskText = isObject ? payloadOrText.taskText : payloadOrText
      const files = isObject ? payloadOrText.files : filesOrUndefined
      const priority: TaskPriority = isObject ? (payloadOrText.priority ?? 'MEDIUM') : 'MEDIUM'
      const status: TaskStatus = isObject ? (payloadOrText.status ?? 'TODO') : 'TODO'
      const projectId: string | null = isObject ? (payloadOrText.projectId ?? null) : null
      const dueDate: string | null = isObject ? (payloadOrText.dueDate ?? null) : null
      const tags: string[] = isObject ? (payloadOrText.tags ?? []) : []
      const estimatedHours: number = isObject && payloadOrText.estimatedHours ? Number(payloadOrText.estimatedHours) : 0
      const actualHours: number = isObject && payloadOrText.actualHours ? Number(payloadOrText.actualHours) : 0

      let currentUserId = user.value?.id
      if (!currentUserId) {
        const { data: userData } = await supabase.auth.getUser()
        currentUserId = userData?.user?.id
      }

      const uploadedResults = []
      let primaryImageUrl: string | null = null

      for (const f of files) {
        const uploaded = await uploadSingleFile(f, currentUserId ?? null)
        if (uploaded) {
          uploadedResults.push(uploaded)
          if (!primaryImageUrl && !uploaded.isPrivate && uploaded.fileType.startsWith('image/')) {
            primaryImageUrl = uploaded.publicUrl ?? null
          }
        }
      }

      const payload: any = {
        title: taskText,
        priority,
        status,
        project_id: projectId || null,
        due_date: dueDate,
        estimated_hours: estimatedHours,
        actual_hours: actualHours,
        tags
      }

      if (primaryImageUrl) payload.cover_image_url = primaryImageUrl
      if (currentUserId) payload.user_id = currentUserId

      let { data: taskData, error: taskError } = await (supabase
        .from('todos') as any)
        .insert([payload])
        .select()
        .single()

      if (taskError && (taskError.message?.includes('column') || taskError.code === 'PGRST204' || taskError.message?.includes('schema cache'))) {
        logWarn('Kolom alur kerja SoloFlow belum ada di database Supabase. Menggunakan fallback:', taskError.message)
        const minimalPayload: any = {
          task: taskText,
          is_completed: status === 'DONE'
        }
        if (primaryImageUrl) minimalPayload.image_url = primaryImageUrl
        if (currentUserId) minimalPayload.user_id = currentUserId

        const fallbackResult = await (supabase.from('todos') as any)
          .insert([minimalPayload])
          .select()
          .single()

        taskData = fallbackResult.data
        taskError = fallbackResult.error
      }

      if (taskError) {
        logError('Error inserting task:', taskError)
        toast.error('Gagal menambahkan tugas: ' + taskError.message)
        if (uploadedResults.length > 0) {
          void removeStoragePaths(uploadedResults.map(r => r.filePath))
        }
        return false
      }

      const taskTitle = taskData.title || taskData.task || taskText
      const finalProjectId = taskData.project_id || projectId || null
      const newTask = {
        ...taskData,
        title: taskTitle,
        priority: priority || taskData.priority,
        status: taskData.status || status,
        project_id: finalProjectId,
        project: projects.value.find(p => String(p.id) === String(finalProjectId)) || null,
        due_date: taskData.due_date || dueDate,
        tags: taskData.tags || tags,
        cover_image_url: taskData.cover_image_url || taskData.image_url || primaryImageUrl
      } as Task
      newTask.task_attachments = []

      if (uploadedResults.length > 0) {
        const attachmentsPayload = uploadedResults.map(r => ({
          task_id: newTask.id,
          user_id: currentUserId,
          file_name: r.fileName,
          file_path: r.filePath,
          file_type: r.fileType,
          file_size: r.fileSize,
          is_private: r.isPrivate
        }))

        const { data: attData, error: attError } = await (supabase
          .from('task_attachments') as any)
          .insert(attachmentsPayload)
          .select()

        if (!attError && attData) {
          newTask.task_attachments = attData as TaskAttachment[]
        } else if (attError) {
          logWarn('Gagal menyimpan lampiran metadata:', attError.message)
        }
      }

      if (!tasks.value.some(t => t.id === newTask.id)) {
        tasks.value.unshift(newTask)
      }
      toast.success('Tugas baru berhasil ditambahkan!')
      return true
    } catch (err: any) {
      logError('Unexpected error adding task:', err)
      toast.error('Terjadi kesalahan saat menambahkan tugas: ' + (err.message || err))
      return false
    } finally {
      uploading.value = false
    }
  }

  async function toggleTask(task: Task): Promise<void> {
    const previousStatus = task.status
    const newStatus: TaskStatus = previousStatus === 'DONE' ? 'TODO' : 'DONE'
    const targetIdx = tasks.value.findIndex(t => t.id === task.id)
    if (targetIdx !== -1 && tasks.value[targetIdx]) {
      tasks.value[targetIdx].status = newStatus
    }

    const { error } = await (supabase
      .from('todos') as any)
      .update({ status: newStatus })
      .eq('id', task.id)

    if (error) {
      logError('Error toggling task:', error)
      toast.error('Gagal memperbarui status tugas')
      if (targetIdx !== -1 && tasks.value[targetIdx]) {
        tasks.value[targetIdx].status = previousStatus
      }
    } else {
      if (newStatus === 'DONE') {
        toast.success(`Tugas '${task.title}' selesai! 🎉`)
      } else {
        toast.info(`Status '${task.title}' diubah ke Belum Selesai`)
      }
    }
  }

  async function updateTaskStatus(task: Task, newStatus: TaskStatus): Promise<void> {
    const oldStatus = task.status
    const targetIdx = tasks.value.findIndex(t => t.id === task.id)
    if (targetIdx !== -1 && tasks.value[targetIdx]) {
      tasks.value[targetIdx].status = newStatus
    }

    let { error } = await (supabase
      .from('todos') as any)
      .update({ status: newStatus, is_completed: newStatus === 'DONE' })
      .eq('id', task.id)

    if (error && (error.message?.includes('column') || error.code === 'PGRST204' || error.message?.includes('schema cache'))) {
      logWarn('Kolom status belum ada di database Supabase. Menggunakan fallback status penyelesaian.')
      const fallback = await (supabase.from('todos') as any)
        .update({ is_completed: newStatus === 'DONE' })
        .eq('id', task.id)
      error = fallback.error
    }

    if (error) {
      logError('Error updating status:', error)
      toast.error('Gagal memperbarui status tugas')
      if (targetIdx !== -1 && tasks.value[targetIdx]) {
        tasks.value[targetIdx].status = oldStatus
      }
    } else {
      toast.info(`Status '${task.title}' diubah ke ${newStatus}`)
    }
  }

  async function editTask(task: Task, payload: string | TaskEditPayload): Promise<void> {
    const targetIdx = tasks.value.findIndex(t => t.id === task.id)
    const oldTask = { ...task }
    const editData: TaskEditPayload = typeof payload === 'string' ? { title: payload } : payload
    const newTitle = editData.title.trim()
    const newStatus = editData.status ?? task.status

    if (targetIdx !== -1 && tasks.value[targetIdx]) {
      tasks.value[targetIdx].title = newTitle
      if (editData.priority) tasks.value[targetIdx].priority = editData.priority
      if (editData.status) tasks.value[targetIdx].status = editData.status
      if (editData.due_date !== undefined) tasks.value[targetIdx].due_date = editData.due_date
      if (editData.tags !== undefined) tasks.value[targetIdx].tags = editData.tags
      if (editData.project_id !== undefined) {
        tasks.value[targetIdx].project_id = editData.project_id
        tasks.value[targetIdx].project = editData.project_id ? (projects.value.find(p => String(p.id) === String(editData.project_id)) || null) : null
      }
    }

    const updatePayload: any = {
      title: newTitle,
      ...(editData.priority ? { priority: editData.priority } : {}),
      ...(editData.status ? { status: editData.status } : {}),
      ...(editData.project_id !== undefined ? { project_id: editData.project_id } : {}),
      ...(editData.due_date !== undefined ? { due_date: editData.due_date } : {}),
      ...(editData.tags !== undefined ? { tags: editData.tags } : {}),
      ...(editData.estimated_hours !== undefined ? { estimated_hours: editData.estimated_hours } : {}),
      ...(editData.actual_hours !== undefined ? { actual_hours: editData.actual_hours } : {})
    }

    let { error } = await (supabase
      .from('todos') as any)
      .update(updatePayload)
      .eq('id', task.id)

    if (error && (error.message?.includes('column') || error.code === 'PGRST204' || error.message?.includes('schema cache'))) {
      logWarn('Kolom atribut SoloFlow belum ada di database Supabase. Menggunakan fallback pembaruan kolom task bawaan.')
      const fallback = await (supabase.from('todos') as any)
        .update({ task: newTitle, is_completed: newStatus === 'DONE' })
        .eq('id', task.id)
      error = fallback.error
    }

    if (error) {
      logError('Error editing task:', error)
      toast.error('Gagal mengubah tugas: ' + error.message)
      if (targetIdx !== -1 && tasks.value[targetIdx]) {
        Object.assign(tasks.value[targetIdx], oldTask)
      }
    } else {
      toast.success('Perubahan tugas berhasil disimpan!')
    }
  }

  async function logFocusTime(taskId: string, minutesSpent: number): Promise<void> {
    const targetIdx = tasks.value.findIndex(t => String(t.id) === String(taskId))
    if (targetIdx === -1 || !tasks.value[targetIdx]) return

    const hoursToAdd = Math.round((minutesSpent / 60) * 10) / 10
    const currentActual = Number(tasks.value[targetIdx].actual_hours || 0)
    const newActual = Math.round((currentActual + hoursToAdd) * 10) / 10

    tasks.value[targetIdx].actual_hours = newActual

    try {
      const { error } = await (supabase
        .from('todos') as any)
        .update({ actual_hours: newActual })
        .eq('id', taskId)

      if (error) {
        logWarn('Gagal menyimpan actual_hours ke Supabase:', error.message)
      } else {
        toast.success(`Waktu fokus ${minutesSpent} menit (+${hoursToAdd} jam) berhasil dicatat ke tugas!`)
      }
    } catch (err: any) {
      logWarn('Error saat update actual_hours:', err)
    }
  }

  async function deleteTask(task: Task): Promise<void> {
    const oldTasks = [...tasks.value]
    tasks.value = tasks.value.filter(t => t.id !== task.id)

    const { error } = await supabase
      .from('todos')
      .delete()
      .eq('id', task.id)

    if (error) {
      logError('Error deleting task:', error)
      toast.error('Gagal menghapus tugas: ' + error.message)
      tasks.value = oldTasks
      return
    }

    toast.success('Tugas berhasil dihapus!')

    if (task.task_attachments && task.task_attachments.length > 0) {
      const paths = task.task_attachments.map(a => a.file_path)
      try {
        await removeStoragePaths(paths)
      } catch (err) {
        logWarn('Error batch deleting storage files:', err)
      }
    } else if (task.cover_image_url) {
      // Legacy cleanup — path lama tanpa segmen userId bisa ditolak RLS.
      try {
        const parts = task.cover_image_url.split('/')
        const fileName = parts[parts.length - 1]
        await supabase.storage.from(PUBLIC_BUCKET).remove([`public/${fileName}`])
      } catch (err) {
        logError('Error parsing image URL:', err)
      }
    }
  }

  async function updateTaskDueDate(task: Task, dueDate: string | null): Promise<boolean> {
    const targetIdx = tasks.value.findIndex(t => t.id === task.id)
    const oldDueDate = task.due_date

    if (targetIdx !== -1 && tasks.value[targetIdx]) {
      tasks.value[targetIdx].due_date = dueDate
    }
    if (selectedTaskForDetail.value && selectedTaskForDetail.value.id === task.id) {
      selectedTaskForDetail.value.due_date = dueDate
    }

    try {
      const { error } = await (supabase
        .from('todos') as any)
        .update({ due_date: dueDate })
        .eq('id', task.id)

      if (error) {
        logWarn('Gagal mengubah batas waktu tugas di database:', error.message)
        if (targetIdx !== -1 && tasks.value[targetIdx]) {
          tasks.value[targetIdx].due_date = oldDueDate
        }
        if (selectedTaskForDetail.value && selectedTaskForDetail.value.id === task.id) {
          selectedTaskForDetail.value.due_date = oldDueDate
        }
        return false
      }
      toast.info(dueDate ? 'Batas waktu tugas berhasil diperbarui' : 'Batas waktu tugas dihapus')
      return true
    } catch (err) {
      logWarn('Error updating due date:', err)
      if (targetIdx !== -1 && tasks.value[targetIdx]) {
        tasks.value[targetIdx].due_date = oldDueDate
      }
      return false
    }
  }

  return {
    fetchTasks,
    addTask,
    toggleTask,
    updateTaskStatus,
    editTask,
    logFocusTime,
    deleteTask,
    updateTaskDueDate
  }
}
