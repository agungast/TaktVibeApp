import { defineStore } from 'pinia'
import { useToastStore } from '~/stores/toastStore'
import { logError, logWarn } from '~/utils/logger'
import { useTaskAttachments } from '~/stores/modules/taskAttachments'
import { useTaskCore } from '~/stores/modules/taskCore'
import { useTaskProjectsNotesTemplates } from '~/stores/modules/taskProjectsNotesTemplates'
import type {
  Task,
  TaskStatus,
  Subtask,
  Project,
  LightboxMediaItem,
  TaskTemplate,
  ProjectNote
} from '~/types/task'

export const useTaskStore = defineStore('task', () => {
  // ─── Supabase Client & User ──────────────────────────────────────────────────
  const supabase = useSupabaseClient()
  const user = useSupabaseUser()
  const toast = {
    error: (msg: string, title?: string) => useToastStore().error(msg, title),
    success: (msg: string, title?: string) => useToastStore().success(msg, title),
    info: (msg: string, title?: string) => useToastStore().addToast({ message: msg, type: 'info', title })
  }

  // ─── State ────────────────────────────────────────────────────────────────────
  const tasks = ref<Task[]>([])
  const pending = ref<boolean>(false)
  const uploading = ref<boolean>(false)

  // Action Menu (TaskItem dropdown exclusivity)
  const activeMenuTaskId = ref<string | number | null>(null)

  // Task Templates (Sprint 3 — AI Natural Language Quick Add & Templates)
  const templates = ref<TaskTemplate[]>([])
  const showTemplateModal = ref<boolean>(false)

  // Project Notes / Wiki (Sprint 4)
  const projectNotes = ref<ProjectNote[]>([])
  const projectNotesLoading = ref<boolean>(false)
  const showProjectNotesModal = ref<boolean>(false)
  const selectedProjectForNotes = ref<Project | null>(null)

  // Sidebar
  const sidebarCollapsed = ref<boolean>(false)

  // Project Spaces (SoloFlow Phase 4: Notion-style Spaces)
  const projects = ref<Project[]>([])
  const activeProjectId = ref<string | null>(null)
  const showProjectModal = ref<boolean>(false)
  const selectedProjectForEdit = ref<Project | null>(null)
  const projectsLoading = ref<boolean>(false)

  // Lightbox (Mendukung Galeri Multi-Gambar)
  const lightboxItems = ref<LightboxMediaItem[]>([])
  const lightboxIndex = ref<number>(0)
  const lightboxImage = computed<string | null>(() => {
    if (lightboxItems.value.length === 0) return null
    return lightboxItems.value[lightboxIndex.value]?.url ?? null
  })

  // Attachment Modal
  const selectedTaskForAttachments = ref<Task | null>(null)
  const showAttachmentModal = ref<boolean>(false)

  // Task Detail Modal (SoloFlow Phase 3: Notion Workspace & Subtasks)
  const selectedTaskForDetail = ref<Task | null>(null)
  const showDetailModal = ref<boolean>(false)
  const detailLoading = ref<boolean>(false)

  // View Mode ('table' | 'kanban' | 'calendar')
  const viewMode = ref<'table' | 'kanban' | 'calendar'>('table')
  const searchQuery = ref<string>('')

  if (import.meta.client) {
    const savedView = localStorage.getItem('soloflow_view_mode')
    if (savedView === 'table' || savedView === 'kanban' || savedView === 'calendar') {
      viewMode.value = savedView
    }
  }

  function setViewMode(mode: 'table' | 'kanban' | 'calendar'): void {
    viewMode.value = mode
    if (import.meta.client) {
      localStorage.setItem('soloflow_view_mode', mode)
    }
  }

  function parseTags(rawTags: any): string[] {
    if (!rawTags) return []
    if (Array.isArray(rawTags)) return rawTags.map(t => String(t).trim()).filter(Boolean)
    if (typeof rawTags === 'string') {
      return rawTags
        .replace(/^\{|\}$/g, '')
        .split(',')
        .map(t => t.replace(/["']/g, '').trim())
        .filter(Boolean)
    }
    return []
  }

  // ─── Getters (Computed) ───────────────────────────────────────────────────────
  const activeProject = computed<Project | null>(() => {
    if (!activeProjectId.value) return null
    return projects.value.find(p => String(p.id) === String(activeProjectId.value)) || null
  })

  const filteredTasks = computed<Task[]>(() => {
    let list = Array.isArray(tasks.value) ? tasks.value : []

    if (activeProjectId.value) {
      list = list.filter((t: Task) => String(t.project_id) === String(activeProjectId.value))
    }

    const q = searchQuery.value.trim().toLowerCase()
    if (!q) return list
    return list.filter((t: Task) => {
      if (!t) return false
      const name = (t.title || '').toLowerCase()
      const matchesName = name.includes(q)
      const matchesPriority = (t.priority || '').toLowerCase().includes(q)
      const matchesStatus = (t.status || '').toLowerCase().includes(q)
      const tagsArray = parseTags(t.tags)
      const matchesTags = tagsArray.some(tag => tag.toLowerCase().includes(q))
      const projectName = t.project?.name?.toLowerCase() || ''
      const matchesProject = projectName.includes(q)
      return matchesName || matchesPriority || matchesStatus || matchesTags || matchesProject
    })
  })

  const tasksByStatus = computed<Record<TaskStatus, Task[]>>(() => {
    const groups: Record<TaskStatus, Task[]> = {
      BACKLOG: [],
      TODO: [],
      IN_PROGRESS: [],
      DONE: [],
      ARCHIVED: []
    }
    const list = Array.isArray(filteredTasks.value) ? filteredTasks.value : []
    list.forEach(task => {
      if (!task) return
      const s = task.status || 'TODO'
      if (groups[s]) {
        groups[s].push(task)
      } else {
        groups.TODO.push(task)
      }
    })
    return groups
  })

  const completedCount = computed<number>(() =>
    tasks.value.filter((t: Task) => t.status === 'DONE').length
  )

  const activeCount = computed<number>(() =>
    tasks.value.filter((t: Task) => t.status !== 'DONE' && t.status !== 'ARCHIVED').length
  )

  const progressPercent = computed<number>(() => {
    if (tasks.value.length === 0) return 0
    return Math.round((completedCount.value / tasks.value.length) * 100)
  })

  // ─── Compose modules ─────────────────────────────────────────────────────────
  // Semua modul memakai ref yang sama dengan state store, jadi reaktivitas Pinia
  // tetap terjaga tanpa menyalin data.
  const baseCtx = {
    supabase, user, tasks, pending, uploading,
    projects, activeProjectId, showProjectModal, selectedProjectForEdit, projectsLoading,
    lightboxItems, lightboxIndex, selectedTaskForAttachments, showAttachmentModal,
    selectedTaskForDetail, showDetailModal, detailLoading,
    templates, showTemplateModal,
    projectNotes, projectNotesLoading, showProjectNotesModal, selectedProjectForNotes,
    toast, parseTags, logError, logWarn
  }

  const attachments = useTaskAttachments(baseCtx)
  const core = useTaskCore({
    ...baseCtx,
    uploadSingleFile: attachments.uploadSingleFile,
    removeStoragePaths: attachments.removeStoragePaths
  })
  const extras = useTaskProjectsNotesTemplates({ ...baseCtx, addTask: core.addTask })

  // ─── TASK DETAIL & WORKSPACE (SOLOFLOW PHASE 3) ───────────────────────────────
  async function openDetailModal(task: Task): Promise<void> {
    selectedTaskForDetail.value = task
    showDetailModal.value = true
    await fetchSubtasksForTask(task.id)
  }

  function closeDetailModal(): void {
    selectedTaskForDetail.value = null
    showDetailModal.value = false
  }

  async function fetchSubtasksForTask(taskId: string | number): Promise<void> {
    try {
      const { data, error } = await (supabase
        .from('subtasks') as any)
        .select('*')
        .eq('task_id', taskId)
        .order('created_at', { ascending: true })

      if (!error && data) {
        const targetIdx = tasks.value.findIndex(t => String(t.id) === String(taskId))
        if (targetIdx !== -1 && tasks.value[targetIdx]) {
          tasks.value[targetIdx].subtasks = data as Subtask[]
        }
        if (selectedTaskForDetail.value && String(selectedTaskForDetail.value.id) === String(taskId)) {
          selectedTaskForDetail.value.subtasks = data as Subtask[]
        }
      }
    } catch (err) {
      logWarn('Subtasks fetch error:', err)
    }
  }

  async function saveTaskDescription(taskId: string | number, markdown: string): Promise<boolean> {
    const targetIdx = tasks.value.findIndex(t => String(t.id) === String(taskId))
    if (targetIdx !== -1 && tasks.value[targetIdx]) {
      tasks.value[targetIdx].description_markdown = markdown
    }
    if (selectedTaskForDetail.value && String(selectedTaskForDetail.value.id) === String(taskId)) {
      selectedTaskForDetail.value.description_markdown = markdown
    }

    try {
      const { error } = await (supabase
        .from('todos') as any)
        .update({ description_markdown: markdown })
        .eq('id', taskId)

      if (error) {
        logWarn('Simpan deskripsi markdown gagal:', error.message)
        return false
      }
      toast.success('Catatan tugas berhasil disimpan!')
      return true
    } catch (err: any) {
      logError('Error save description:', err)
      return false
    }
  }

  async function addSubtask(taskId: string | number, title: string): Promise<Subtask | null> {
    const trimmed = title.trim()
    if (!trimmed) return null

    const tempId = 'temp-' + Date.now()
    const tempSubtask: Subtask = {
      id: tempId,
      task_id: String(taskId),
      title: trimmed,
      is_completed: false,
      created_at: new Date().toISOString()
    }

    // selectedTaskForDetail biasanya referensi objek yang sama dari tasks.value,
    // jadi hindari push ganda ke array subtasks yang sama.
    const targetIdx = tasks.value.findIndex(t => String(t.id) === String(taskId))
    const selected = selectedTaskForDetail.value
    const selectedIsTarget = selected && String(selected.id) === String(taskId)
    const selectedIsSameRef = selectedIsTarget && targetIdx !== -1 && selected === tasks.value[targetIdx]

    if (targetIdx !== -1 && tasks.value[targetIdx]) {
      if (!tasks.value[targetIdx].subtasks) tasks.value[targetIdx].subtasks = []
      tasks.value[targetIdx].subtasks!.push(tempSubtask)
    }
    if (selectedIsTarget && !selectedIsSameRef && selected) {
      if (!selected.subtasks) selected.subtasks = []
      selected.subtasks.push(tempSubtask)
    }

    try {
      const { data, error } = await (supabase
        .from('subtasks') as any)
        .insert([{
          task_id: taskId,
          title: trimmed,
          is_completed: false
        }])
        .select()
        .single()

      if (error) {
        logWarn('Simpan subtask ke database gagal (migrasi 06 mungkin belum dijalankan):', error.message)
        return tempSubtask
      }

      if (data) {
        if (targetIdx !== -1 && tasks.value[targetIdx]?.subtasks) {
          const sIdx = tasks.value[targetIdx].subtasks!.findIndex(s => s.id === tempId)
          if (sIdx !== -1) tasks.value[targetIdx].subtasks![sIdx] = data as Subtask
        }
        if (selectedTaskForDetail.value?.subtasks) {
          const sIdx = selectedTaskForDetail.value.subtasks.findIndex(s => s.id === tempId)
          if (sIdx !== -1) selectedTaskForDetail.value.subtasks[sIdx] = data as Subtask
        }
        toast.success('Subtask berhasil ditambahkan!')
        return data as Subtask
      }
    } catch (err) {
      logWarn('Error adding subtask:', err)
    }
    toast.success('Subtask berhasil ditambahkan!')
    return tempSubtask
  }

  async function toggleSubtask(subtask: Subtask): Promise<void> {
    const newCompleted = !subtask.is_completed
    subtask.is_completed = newCompleted

    try {
      if (!subtask.id.startsWith('temp-')) {
        await (supabase
          .from('subtasks') as any)
          .update({ is_completed: newCompleted })
          .eq('id', subtask.id)
      }
    } catch (err) {
      logWarn('Error toggling subtask:', err)
    }
  }

  async function deleteSubtask(subtaskId: string, taskId: string | number): Promise<void> {
    const targetIdx = tasks.value.findIndex(t => String(t.id) === String(taskId))
    if (targetIdx !== -1 && tasks.value[targetIdx]?.subtasks) {
      tasks.value[targetIdx].subtasks = tasks.value[targetIdx].subtasks!.filter(s => s.id !== subtaskId)
    }
    if (selectedTaskForDetail.value?.subtasks && String(selectedTaskForDetail.value.id) === String(taskId)) {
      selectedTaskForDetail.value.subtasks = selectedTaskForDetail.value.subtasks.filter(s => s.id !== subtaskId)
    }

    try {
      if (!subtaskId.startsWith('temp-')) {
        await (supabase
          .from('subtasks') as any)
          .delete()
          .eq('id', subtaskId)
      }
    } catch (err) {
      logWarn('Error deleting subtask:', err)
    }
    toast.info('Subtask berhasil dihapus')
  }

  // ─── RESET STATE (LOGOUT) ─────────────────────────────────────────────────────
  function resetState(): void {
    tasks.value = []
    lightboxItems.value = []
    lightboxIndex.value = 0
    selectedTaskForAttachments.value = null
    showAttachmentModal.value = false
  }

  // ─── FORMAT HELPERS ───────────────────────────────────────────────────────────
  function formatBackupDate(iso: string | null): string {
    if (!iso) return '-'
    return new Date(iso).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    })
  }

  function formatFileSize(bytes: number | null): string {
    if (!bytes || bytes === 0) return '0 B'
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  // ─── RETURN ───────────────────────────────────────────────────────────────────
  return {
    // State
    tasks,
    pending,
    uploading,
    activeMenuTaskId,
    sidebarCollapsed,
    lightboxItems,
    lightboxIndex,
    lightboxImage,
    selectedTaskForAttachments,
    showAttachmentModal,
    selectedTaskForDetail,
    showDetailModal,
    detailLoading,

    // Templates & Project Notes
    templates,
    showTemplateModal,
    projectNotes,
    projectNotesLoading,
    showProjectNotesModal,
    selectedProjectForNotes,

    // Project Spaces
    projects,
    activeProjectId,
    activeProject,
    showProjectModal,
    selectedProjectForEdit,
    projectsLoading,

    // View & Filter State
    viewMode,
    searchQuery,
    setViewMode,

    // Getters
    filteredTasks,
    tasksByStatus,
    completedCount,
    activeCount,
    progressPercent,

    // Task Detail Modal & Subtasks
    openDetailModal,
    closeDetailModal,
    fetchSubtasksForTask,
    saveTaskDescription,
    addSubtask,
    toggleSubtask,
    deleteSubtask,

    // Lifecycle & Format Helpers
    resetState,
    formatBackupDate,
    formatFileSize,

    // Modul
    ...attachments,
    ...core,
    ...extras
  }
})
