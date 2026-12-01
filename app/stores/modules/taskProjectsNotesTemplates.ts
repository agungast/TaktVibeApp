import type {
  Task,
  Project,
  ProjectPayload,
  ProjectNote,
  ProjectNotePayload,
  TaskTemplate
} from '~/types/task'
import { logError, logWarn } from '~/utils/logger'

export function useTaskProjectsNotesTemplates(ctx: any) {
  const supabase = ctx.supabase
  const user = ctx.user
  const tasks = ctx.tasks
  const projects = ctx.projects
  const activeProjectId = ctx.activeProjectId
  const showProjectModal = ctx.showProjectModal
  const selectedProjectForEdit = ctx.selectedProjectForEdit
  const projectsLoading = ctx.projectsLoading
  const templates = ctx.templates
  const showTemplateModal = ctx.showTemplateModal
  const projectNotes = ctx.projectNotes
  const projectNotesLoading = ctx.projectNotesLoading
  const showProjectNotesModal = ctx.showProjectNotesModal
  const selectedProjectForNotes = ctx.selectedProjectForNotes
  const selectedTaskForDetail = ctx.selectedTaskForDetail
  const toast = ctx.toast
  const addTask = ctx.addTask

  function openTemplateModal(): void {
    showTemplateModal.value = true
  }

  function closeTemplateModal(): void {
    showTemplateModal.value = false
  }

  async function fetchTemplates(): Promise<void> {
    try {
      const { data, error } = await supabase
        .from('task_templates')
        .select('*')
        .order('created_at', { ascending: false })

      if (error) {
        logError('Error fetching task templates:', error)
        templates.value = []
        return
      }
      templates.value = (data ?? []) as TaskTemplate[]
    } catch (err) {
      logError('Unexpected error fetching task templates:', err)
      templates.value = []
    }
  }

  async function createTaskFromTemplate(template: TaskTemplate): Promise<boolean> {
    return await addTask({
      taskText: template.title_template,
      priority: template.priority || 'MEDIUM',
      status: 'TODO',
      projectId: null,
      dueDate: null,
      tags: template.tags || [],
      estimatedHours: template.estimated_hours || 0,
      actualHours: 0,
      files: []
    })
  }

  async function deleteTemplate(id: string): Promise<void> {
    try {
      const { error } = await supabase.from('task_templates').delete().eq('id', id)
      if (error) {
        logError('Error deleting task template:', error)
        return
      }
      templates.value = templates.value.filter(t => t.id !== id)
    } catch (err) {
      logError('Unexpected error deleting task template:', err)
    }
  }

  async function fetchProjects(): Promise<void> {
    projectsLoading.value = true
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .order('created_at', { ascending: true })

      if (error) {
        if (error.message?.includes('projects') || error.code === 'PGRST204' || error.message?.includes('relation')) {
          logWarn('Tabel projects belum dibuat di Supabase remote.')
          projects.value = []
          return
        }
        logError('Error fetching projects:', error)
      } else if (data) {
        projects.value = data as Project[]
        tasks.value.forEach(t => {
          if (t.project_id) {
            t.project = projects.value.find(p => String(p.id) === String(t.project_id)) || null
          }
        })
      }
    } catch (err) {
      logWarn('Unexpected error fetching projects:', err)
    } finally {
      projectsLoading.value = false
    }
  }

  function openProjectModal(project?: Project): void {
    selectedProjectForEdit.value = project || null
    showProjectModal.value = true
  }

  function closeProjectModal(): void {
    showProjectModal.value = false
    selectedProjectForEdit.value = null
  }

  async function createProject(payload: ProjectPayload): Promise<Project | null> {
    const trimmedName = payload.name.trim()
    if (!trimmedName) return null

    const currentUserId = user.value?.id || null
    const tempId = 'temp-proj-' + Date.now()
    const tempProject: Project = {
      id: tempId,
      name: trimmedName,
      icon: payload.icon || '📁',
      color: payload.color || '#38bdf8',
      created_at: new Date().toISOString()
    }

    projects.value.push(tempProject)

    try {
      const insertData: any = {
        name: trimmedName,
        icon: payload.icon || '📁',
        color: payload.color || '#38bdf8'
      }
      if (currentUserId) insertData.user_id = currentUserId

      const { data, error } = await (supabase
        .from('projects') as any)
        .insert([insertData])
        .select()
        .single()

      if (error) {
        logWarn('Gagal menyimpan project ke Supabase (migrasi 07 mungkin belum dijalankan):', error.message)
        return tempProject
      }

      if (data) {
        const idx = projects.value.findIndex(p => p.id === tempId)
        if (idx !== -1) {
          projects.value[idx] = data as Project
        }
        toast.success(`Ruang kerja '${data.name}' berhasil dibuat!`)
        return data as Project
      }
    } catch (err) {
      logWarn('Error creating project:', err)
    }
    toast.success(`Ruang kerja '${trimmedName}' berhasil dibuat!`)
    return tempProject
  }

  async function updateProject(id: string, payload: ProjectPayload): Promise<boolean> {
    const idx = projects.value.findIndex(p => p.id === id)
    const existing = projects.value[idx]
    if (!existing) return false

    const oldProj: Project = { ...existing }
    const updatedName = payload.name.trim() || oldProj.name
    const updatedIcon = payload.icon || oldProj.icon
    const updatedColor = payload.color || oldProj.color

    const updatedProj: Project = {
      ...oldProj,
      name: updatedName,
      icon: updatedIcon,
      color: updatedColor
    }

    projects.value[idx] = updatedProj
    tasks.value.forEach(t => {
      if (String(t.project_id) === String(id)) {
        t.project = { ...updatedProj }
      }
    })

    try {
      const { error } = await (supabase
        .from('projects') as any)
        .update({ name: updatedName, icon: updatedIcon, color: updatedColor })
        .eq('id', id)

      if (error) {
        logWarn('Gagal memperbarui project:', error.message)
        projects.value[idx] = oldProj
        return false
      }
      toast.success(`Ruang kerja '${updatedProj.name}' berhasil diperbarui!`)
      return true
    } catch (err) {
      logWarn('Error updating project:', err)
      projects.value[idx] = oldProj
      return false
    }
  }

  async function deleteProject(id: string): Promise<boolean> {
    const oldProjects = [...projects.value]
    projects.value = projects.value.filter(p => p.id !== id)

    tasks.value.forEach(t => {
      if (String(t.project_id) === String(id)) {
        t.project_id = null
        t.project = null
      }
    })

    if (activeProjectId.value === id) {
      activeProjectId.value = null
    }

    try {
      const { error } = await (supabase
        .from('projects') as any)
        .delete()
        .eq('id', id)

      if (error) {
        logWarn('Gagal menghapus project di database:', error.message)
        projects.value = oldProjects
        return false
      }
      toast.success('Ruang kerja berhasil dihapus!')
      return true
    } catch (err) {
      logWarn('Error deleting project:', err)
      projects.value = oldProjects
      return false
    }
  }

  function setActiveProject(projectId: string | null): void {
    activeProjectId.value = projectId
  }

  async function updateTaskProject(taskId: string | number, projectId: string | null): Promise<boolean> {
    const targetIdx = tasks.value.findIndex(t => String(t.id) === String(taskId))
    const matchedProject = projectId ? (projects.value.find(p => String(p.id) === String(projectId)) || null) : null

    if (targetIdx !== -1 && tasks.value[targetIdx]) {
      tasks.value[targetIdx].project_id = projectId
      tasks.value[targetIdx].project = matchedProject
    }
    if (selectedTaskForDetail.value && String(selectedTaskForDetail.value.id) === String(taskId)) {
      selectedTaskForDetail.value.project_id = projectId
      selectedTaskForDetail.value.project = matchedProject
    }

    try {
      const { error } = await (supabase
        .from('todos') as any)
        .update({ project_id: projectId })
        .eq('id', taskId)

      if (error) {
        logWarn('Update task project gagal (kolom project_id mungkin belum ada):', error.message)
        return false
      }
      toast.info(matchedProject ? `Tugas dipindahkan ke '${matchedProject.name}'` : 'Tugas dikeluarkan dari ruang kerja')
      return true
    } catch (err) {
      logWarn('Error updating task project:', err)
      return false
    }
  }

  function getProjectTaskCount(projectId: string): number {
    return tasks.value.filter(t => String(t.project_id) === String(projectId)).length
  }

  function openProjectNotes(project: Project): void {
    selectedProjectForNotes.value = project
    showProjectNotesModal.value = true
    fetchProjectNotes(project.id)
  }

  function closeProjectNotes(): void {
    showProjectNotesModal.value = false
  }

  async function fetchProjectNotes(projectId: string): Promise<void> {
    projectNotesLoading.value = true
    try {
      const { data, error } = await (supabase as any)
        .from('project_notes')
        .select('*')
        .eq('project_id', projectId)
        .order('updated_at', { ascending: false })

      if (error) {
        logWarn('Gagal mengambil catatan project:', error.message)
        projectNotes.value = []
        return
      }
      projectNotes.value = (data ?? []) as ProjectNote[]
    } catch (err) {
      logWarn('Error fetching project notes:', err)
      projectNotes.value = []
    } finally {
      projectNotesLoading.value = false
    }
  }

  async function createProjectNote(payload: ProjectNotePayload): Promise<ProjectNote | null> {
    try {
      let currentUserId = user.value?.id
      if (!currentUserId) {
        const { data: userData } = await supabase.auth.getUser()
        currentUserId = userData?.user?.id
      }
      const insert: any = {
        project_id: payload.project_id,
        user_id: currentUserId,
        title: (payload.title || 'Catatan Tanpa Judul').trim(),
        content_markdown: payload.content_markdown || ''
      }
      const { data, error } = await (supabase as any)
        .from('project_notes')
        .insert([insert])
        .select()
        .single()

      if (error) {
        logWarn('Gagal membuat catatan project:', error.message)
        toast.error('Gagal membuat catatan.')
        return null
      }
      const note = data as ProjectNote
      projectNotes.value.unshift(note)
      toast.success('Catatan berhasil dibuat!')
      return note
    } catch (err) {
      logWarn('Error creating project note:', err)
      toast.error('Gagal membuat catatan.')
      return null
    }
  }

  async function updateProjectNote(id: string, updates: Partial<ProjectNotePayload>): Promise<boolean> {
    const idx = projectNotes.value.findIndex(n => n.id === id)
    const oldNote = idx !== -1 ? projectNotes.value[idx] : null
    if (idx !== -1 && projectNotes.value[idx]) {
      projectNotes.value[idx] = { ...projectNotes.value[idx], ...updates, updated_at: new Date().toISOString() } as ProjectNote
    }
    try {
      const { error } = await (supabase as any)
        .from('project_notes')
        .update(updates)
        .eq('id', id)

      if (error) {
        logWarn('Gagal memperbarui catatan project:', error.message)
        if (oldNote && idx !== -1) projectNotes.value[idx] = oldNote
        toast.error('Gagal menyimpan catatan.')
        return false
      }
      toast.success('Catatan tersimpan.')
      return true
    } catch (err) {
      logWarn('Error updating project note:', err)
      if (oldNote && idx !== -1) projectNotes.value[idx] = oldNote
      toast.error('Gagal menyimpan catatan.')
      return false
    }
  }

  async function deleteProjectNote(id: string): Promise<boolean> {
    const oldNotes = [...projectNotes.value]
    projectNotes.value = projectNotes.value.filter(n => n.id !== id)
    try {
      const { error } = await (supabase as any)
        .from('project_notes')
        .delete()
        .eq('id', id)

      if (error) {
        logWarn('Gagal menghapus catatan project:', error.message)
        projectNotes.value = oldNotes
        toast.error('Gagal menghapus catatan.')
        return false
      }
      toast.success('Catatan dihapus.')
      return true
    } catch (err) {
      logWarn('Error deleting project note:', err)
      projectNotes.value = oldNotes
      toast.error('Gagal menghapus catatan.')
      return false
    }
  }

  return {
    openTemplateModal,
    closeTemplateModal,
    fetchTemplates,
    createTaskFromTemplate,
    deleteTemplate,
    fetchProjects,
    openProjectModal,
    closeProjectModal,
    createProject,
    updateProject,
    deleteProject,
    setActiveProject,
    updateTaskProject,
    getProjectTaskCount,
    openProjectNotes,
    closeProjectNotes,
    fetchProjectNotes,
    createProjectNote,
    updateProjectNote,
    deleteProjectNote
  }
}
