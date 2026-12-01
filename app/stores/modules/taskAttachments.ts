import { ref } from 'vue'
import type { Task, TaskAttachment, SelectedUploadFile, LightboxMediaItem } from '~/types/task'
import { logError } from '~/utils/logger'

const PUBLIC_BUCKET = 'project-crud'
const PRIVATE_BUCKET = 'project-crud-private'
const SIGNED_URL_TTL_SECONDS = 60 * 60

export function useTaskAttachments(ctx: any) {
  const supabase = ctx.supabase
  const user = ctx.user
  const tasks = ctx.tasks
  const uploading = ctx.uploading
  const lightboxItems = ctx.lightboxItems
  const lightboxIndex = ctx.lightboxIndex
  const selectedTaskForAttachments = ctx.selectedTaskForAttachments
  const showAttachmentModal = ctx.showAttachmentModal
  const toast = ctx.toast

  /** Normalisasi storage key: buang slash di depan. */
  function normalizeStoragePath(filePathOrUrl: string): string {
    return (filePathOrUrl || '').replace(/^\/+/, '')
  }

  /** True bila key ini berada di folder privat. */
  function isPrivatePath(filePathOrUrl: string): boolean {
    return normalizeStoragePath(filePathOrUrl).startsWith('private/')
  }

  /** Pilih bucket berdasarkan prefix folder. */
  function resolveBucket(filePathOrUrl: string): string {
    return isPrivatePath(filePathOrUrl) ? PRIVATE_BUCKET : PUBLIC_BUCKET
  }

  // Cache Signed URL untuk file privat. getThumbnailUrl bersifat sinkron, jadi
  // URL dibuat di latar belakang lalu cache reaktif memicu render ulang.
  const signedUrlCache = ref<Record<string, string>>({})
  const pendingSignedUrls = new Set<string>()

  async function ensureSignedUrl(filePath: string): Promise<string | null> {
    const path = normalizeStoragePath(filePath)
    if (!path) return null

    const cached = signedUrlCache.value[path]
    if (cached) return cached

    if (pendingSignedUrls.has(path)) return null
    pendingSignedUrls.add(path)

    try {
      const { data, error } = await supabase.storage
        .from(PRIVATE_BUCKET)
        .createSignedUrl(path, SIGNED_URL_TTL_SECONDS)

      if (error) {
        logError('Error creating signed URL:', error.message)
        return null
      }
      if (data?.signedUrl) {
        signedUrlCache.value = { ...signedUrlCache.value, [path]: data.signedUrl }
        return data.signedUrl
      }
      return null
    } finally {
      pendingSignedUrls.delete(path)
    }
  }

  function getCachedSignedUrl(filePath: string): string {
    const path = normalizeStoragePath(filePath)
    if (!path) return ''
    const cached = signedUrlCache.value[path]
    if (cached) return cached
    void ensureSignedUrl(path)
    return ''
  }

  /** Hapus object dari bucket masing-masing (publik/privat tidak bisa campur). */
  async function removeStoragePaths(filePaths: string[]): Promise<void> {
    const byBucket = new Map<string, string[]>()
    for (const rawPath of filePaths) {
      const path = normalizeStoragePath(rawPath)
      if (!path) continue
      const bucket = resolveBucket(path)
      const list = byBucket.get(bucket) ?? []
      list.push(path)
      byBucket.set(bucket, list)
    }

    await Promise.allSettled(
      [...byBucket.entries()].map(([bucket, paths]) =>
        supabase.storage.from(bucket).remove(paths)
      )
    )
  }

  function getThumbnailUrl(filePathOrUrl: string, width = 120, height = 120): string {
    if (!filePathOrUrl) return ''

    if (filePathOrUrl.startsWith('http')) {
      if (filePathOrUrl.includes('/storage/v1/object/public/')) {
        return filePathOrUrl.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/') + `?width=${width}&height=${height}&resize=cover&quality=80`
      }
      return filePathOrUrl
    }

    const path = normalizeStoragePath(filePathOrUrl)
    if (isPrivatePath(path)) {
      const cached = signedUrlCache.value[path]
      if (cached) return cached
      void ensureSignedUrl(path)
      return ''
    }

    const { data } = supabase.storage
      .from(PUBLIC_BUCKET)
      .getPublicUrl(path, {
        transform: { width, height, resize: 'cover', quality: 80 }
      })

    return data.publicUrl
  }

  function getPublicOriginalUrl(filePath: string): string {
    if (!filePath) return ''
    if (filePath.startsWith('http')) return filePath
    const { data } = supabase.storage.from(PUBLIC_BUCKET).getPublicUrl(normalizeStoragePath(filePath))
    return data.publicUrl
  }

  async function createSignedDownloadUrl(filePath: string, expiresIn = 60): Promise<string | null> {
    const path = normalizeStoragePath(filePath)
    if (!path) return null
    try {
      const { data, error } = await supabase.storage
        .from(resolveBucket(path))
        .createSignedUrl(path, expiresIn)

      if (error) {
        logError('Error creating signed URL:', error.message)
        return null
      }
      return data.signedUrl
    } catch (err) {
      logError('Signed URL exception:', err)
      return null
    }
  }

  async function downloadAttachment(attachment: TaskAttachment): Promise<void> {
    try {
      let downloadUrl: string | null = null

      if (attachment.is_private) {
        downloadUrl = await createSignedDownloadUrl(attachment.file_path, 120)
        if (!downloadUrl) {
          toast.error('Gagal membuat tautan unduh privat (Signed URL). Pastikan Anda memiliki izin akses.')
          return
        }
      } else {
        downloadUrl = getPublicOriginalUrl(attachment.file_path)
      }

      window.open(downloadUrl, '_blank')
    } catch (err: any) {
      toast.error('Gagal mengunduh file: ' + err.message)
    }
  }

  /**
   * userId wajib sebagai segmen path ke-2 karena storage.objects tidak punya
   * kolom user_id; RLS bucket privat memverifikasi kepemilikan lewat prefix itu.
   */
  async function uploadSingleFile(
    fileItem: SelectedUploadFile,
    userId: string | null
  ): Promise<{ fileName: string; filePath: string; fileType: string; fileSize: number; isPrivate: boolean; publicUrl?: string } | null> {
    const file = fileItem.file
    const fileExt = file.name.split('.').pop() || 'bin'
    const randomName = Math.random().toString(36).substring(2, 10)
    const folder = fileItem.isPrivate ? 'private' : 'public'
    const ownerSegment = userId || 'unassigned'
    const fileName = `${Date.now()}_${randomName}.${fileExt}`
    const filePath = `${folder}/${ownerSegment}/${fileName}`

    const { error } = await supabase.storage
      .from(resolveBucket(filePath))
      .upload(filePath, file, {
        cacheControl: fileItem.isPrivate ? 'no-cache' : '3600',
        upsert: false
      })

    if (error) {
      logError('Error uploading file to storage:', error)
      throw error
    }

    let publicUrl: string | undefined
    if (!fileItem.isPrivate) {
      publicUrl = getPublicOriginalUrl(filePath)
    }

    return {
      fileName: file.name,
      filePath,
      fileType: file.type || 'application/octet-stream',
      fileSize: file.size,
      isPrivate: fileItem.isPrivate,
      publicUrl
    }
  }

  async function addAttachmentsToTask(taskId: string | number, files: SelectedUploadFile[]): Promise<boolean> {
    if (files.length === 0) return true
    uploading.value = true

    try {
      let currentUserId = user.value?.id
      if (!currentUserId) {
        const { data: userData } = await supabase.auth.getUser()
        currentUserId = userData?.user?.id
      }

      const uploadedResults = []
      for (const f of files) {
        const uploaded = await uploadSingleFile(f, currentUserId ?? null)
        if (uploaded) uploadedResults.push(uploaded)
      }

      const attachmentsPayload = uploadedResults.map(r => ({
        task_id: taskId,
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

      if (attError) {
        toast.error('Gagal menambahkan lampiran: ' + attError.message)
        return false
      }

      const insertedAttachments = (attData as TaskAttachment[]) || []
      const targetIdx = tasks.value.findIndex(t => t.id === taskId)
      if (targetIdx !== -1 && tasks.value[targetIdx]) {
        const existing = tasks.value[targetIdx].task_attachments || []
        const existingIds = new Set(existing.map(a => a.id))
        const uniqueNew = insertedAttachments.filter(a => !existingIds.has(a.id))
        tasks.value[targetIdx].task_attachments = [...existing, ...uniqueNew]

        if (selectedTaskForAttachments.value && selectedTaskForAttachments.value.id === taskId) {
          selectedTaskForAttachments.value.task_attachments = tasks.value[targetIdx].task_attachments
        }
      } else if (selectedTaskForAttachments.value && selectedTaskForAttachments.value.id === taskId) {
        const existing = selectedTaskForAttachments.value.task_attachments || []
        const existingIds = new Set(existing.map(a => a.id))
        const uniqueNew = insertedAttachments.filter(a => !existingIds.has(a.id))
        selectedTaskForAttachments.value.task_attachments = [...existing, ...uniqueNew]
      }

      toast.success(`Berhasil menambahkan ${files.length} lampiran!`)
      return true
    } catch (err: any) {
      toast.error('Gagal mengunggah lampiran: ' + err.message)
      return false
    } finally {
      uploading.value = false
    }
  }

  async function deleteAttachment(attachment: TaskAttachment): Promise<void> {
    try {
      const { error: dbError } = await supabase
        .from('task_attachments')
        .delete()
        .eq('id', attachment.id)

      if (dbError) {
        toast.error('Gagal menghapus lampiran dari database: ' + dbError.message)
        return
      }

      await supabase.storage
        .from('project-crud')
        .remove([attachment.file_path])

      const targetIdx = tasks.value.findIndex(t => t.id === attachment.task_id)
      if (targetIdx !== -1 && tasks.value[targetIdx]?.task_attachments) {
        tasks.value[targetIdx].task_attachments = tasks.value[targetIdx].task_attachments!.filter(
          a => a.id !== attachment.id
        )
      }

      if (selectedTaskForAttachments.value && selectedTaskForAttachments.value.id === attachment.task_id) {
        if (targetIdx !== -1 && tasks.value[targetIdx]?.task_attachments) {
          selectedTaskForAttachments.value.task_attachments = tasks.value[targetIdx].task_attachments
        } else if (selectedTaskForAttachments.value.task_attachments) {
          selectedTaskForAttachments.value.task_attachments = selectedTaskForAttachments.value.task_attachments.filter(
            a => a.id !== attachment.id
          )
        }
      }

      toast.success(`Lampiran '${attachment.file_name}' berhasil dihapus!`)
    } catch (err: any) {
      logError('Error deleting attachment:', err)
      toast.error('Terjadi kesalahan saat menghapus lampiran: ' + err.message)
    }
  }

  function openAttachmentModal(task: Task): void {
    selectedTaskForAttachments.value = task
    showAttachmentModal.value = true
  }

  function closeAttachmentModal(): void {
    selectedTaskForAttachments.value = null
    showAttachmentModal.value = false
  }

  function openLightboxGallery(items: LightboxMediaItem[], startIndex = 0): void {
    if (items.length === 0) return
    lightboxItems.value = items
    lightboxIndex.value = Math.max(0, Math.min(startIndex, items.length - 1))
  }

  function openLightbox(url: string, title?: string): void {
    openLightboxGallery([{ url, title }])
  }

  function closeLightbox(): void {
    lightboxItems.value = []
    lightboxIndex.value = 0
  }

  function nextLightboxImage(): void {
    if (lightboxItems.value.length <= 1) return
    lightboxIndex.value = (lightboxIndex.value + 1) % lightboxItems.value.length
  }

  function prevLightboxImage(): void {
    if (lightboxItems.value.length <= 1) return
    lightboxIndex.value =
      (lightboxIndex.value - 1 + lightboxItems.value.length) % lightboxItems.value.length
  }

  return {
    getThumbnailUrl,
    getPublicOriginalUrl,
    createSignedDownloadUrl,
    getCachedSignedUrl,
    ensureSignedUrl,
    removeStoragePaths,
    uploadSingleFile,
    downloadAttachment,
    addAttachmentsToTask,
    deleteAttachment,
    openAttachmentModal,
    closeAttachmentModal,
    openLightboxGallery,
    openLightbox,
    closeLightbox,
    nextLightboxImage,
    prevLightboxImage
  }
}
