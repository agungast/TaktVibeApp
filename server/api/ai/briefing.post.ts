import { serverSupabaseUser } from '#supabase/server'
import { GoogleGenAI } from '@google/genai'
import { briefingFallback } from '../../utils/aiFallbacks'

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })

  const body = await readBody(event)
  const period = body?.period === 'daily' ? 'daily' : 'weekly'
  const completedTasks = Array.isArray(body?.completed_tasks) ? body.completed_tasks : []
  const pendingTasks = Array.isArray(body?.pending_tasks) ? body.pending_tasks : []

  const config = useRuntimeConfig()
  const geminiApiKey = config.geminiApiKey || process.env.GEMINI_API_KEY

  if (!geminiApiKey) return briefingFallback(period, completedTasks, pendingTasks)

  try {
    const ai = new GoogleGenAI({ apiKey: geminiApiKey })
    const compText = completedTasks.map((t: any) => `- ${t.title} (${t.estimated_hours || 0}h)`).join('\n')
    const pendText = pendingTasks.map((t: any) => `- [${t.priority}] ${t.title} due:${t.due_date || '-'} (${t.estimated_hours || 0}h)`).join('\n')
    const promptText = `Buat AI Standup & Weekly Briefing untuk pengguna solo TaktVibe.
Periode: ${period}
Selesai:
${compText || '(kosong)'}

Tertunda:
${pendText || '(kosong)'}

Keluarkan HANYA JSON: {"summary_markdown": "...", "highlights": ["...", "..."]}`
    const response = await ai.models.generateContent({ model: 'gemini-1.5-flash', contents: promptText, config: { responseMimeType: 'application/json' } })
    const raw = response.text || ''
    try {
      const parsed = JSON.parse(raw.replace(/```json/gi, '').replace(/```/g, '').trim())
      if (parsed?.summary_markdown) return { summary_markdown: parsed.summary_markdown, highlights: Array.isArray(parsed.highlights) ? parsed.highlights : [] }
    } catch {}
    return briefingFallback(period, completedTasks, pendingTasks)
  } catch (e: any) {
    console.error('[AI Briefing Error]:', e)
    return briefingFallback(period, completedTasks, pendingTasks)
  }
})
