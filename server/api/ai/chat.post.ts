import { serverSupabaseUser } from '#supabase/server'
import { GoogleGenAI } from '@google/genai'
import { chatFallback } from '../../utils/aiFallbacks'

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  const body = await readBody(event)
  const message = (body?.message || '').trim()
  const history = Array.isArray(body?.history) ? body.history.slice(-6) : []
  const tasksSummary = Array.isArray(body?.tasks_summary) ? body.tasks_summary.slice(0, 20) : []

  if (!message) {
    throw createError({ statusCode: 400, statusMessage: 'Pesan wajib diisi.' })
  }

  const config = useRuntimeConfig()
  const geminiApiKey = config.geminiApiKey || process.env.GEMINI_API_KEY

  if (!geminiApiKey) return chatFallback(message, tasksSummary)

  try {
    const ai = new GoogleGenAI({ apiKey: geminiApiKey })
    const summaryText = tasksSummary.map((t: any, i: number) => `${i + 1}. [${t.status}] ${t.title} | prio:${t.priority} | due:${t.due_date || '-'} | est:${t.estimated_hours || 0}h`).join('\n')
    const historyText = history.map((h: any) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`).join('\n')

    const promptText = `Anda adalah TaktVibe Copilot, asisten produktivitas untuk pengguna solo.
Jawab singkat, praktis, bahasa Indonesia.
Konteks tugas aktif:
${summaryText || '(tidak ada tugas)'}

Riwayat chat:
${historyText || '(kosong)'}

Pertanyaan: ${message}

Jika ada saran aksi (buat tugas/mindahkan status), sertakan suggested_action berupa JSON ringkas.
Kembalikan HANYA JSON: {"reply":"...", "suggested_action": null | {"type":"create_task"|"update_status","title":string,"status":string}}`

    const response = await ai.models.generateContent({
      model: 'gemini-1.5-flash',
      contents: promptText,
      config: { responseMimeType: 'application/json' }
    })

    const raw = response.text || ''
    try {
      const parsed = JSON.parse(raw.replace(/```json/gi, '').replace(/```/g, '').trim())
      if (parsed && typeof parsed.reply === 'string') return { reply: parsed.reply, suggested_action: parsed.suggested_action || null }
    } catch {}
    return chatFallback(message, tasksSummary)
  } catch (e: any) {
    console.error('[AI Chat Error]:', e)
    return chatFallback(message, tasksSummary)
  }
})
