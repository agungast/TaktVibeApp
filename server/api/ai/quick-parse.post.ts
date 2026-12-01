import { serverSupabaseUser } from '#supabase/server'
import { GoogleGenAI } from '@google/genai'
import { quickParseFallback } from '../../utils/aiFallbacks'

/**
 * Sprint 3 — AI Natural Language Quick Add
 * POST /api/ai/quick-parse
 *
 * Menerima teks bahasa alami dari dashboard (mis. "Beli domain besok jam 3 sore
 * untuk proyek TaktVibe prioritas urgent estimasi 2 jam") dan mengekstrak
 * atribut tugas dalam format JSON terstruktur.
 */
export default defineEventHandler(async (event) => {
  // 1. Verifikasi Autentikasi Pengguna
  const user = await serverSupabaseUser(event)
  if (!user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized: Silakan login terlebih dahulu untuk menggunakan fitur AI.'
    })
  }

  // 2. Baca dan validasi payload
  const body = await readBody(event)
  const prompt = (body?.prompt || '').trim()
  const currentProjects: string[] = Array.isArray(body?.current_projects) ? body.current_projects.map(String) : []

  if (!prompt) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request: Teks input (prompt) wajib diisi.'
    })
  }

  // 3. Ambil API Key dari runtime config
  const config = useRuntimeConfig()
  const geminiApiKey = config.geminiApiKey || process.env.GEMINI_API_KEY

  // 4. Fallback cerdas bila API key belum disetel atau saat error
  if (!geminiApiKey) {
    return quickParseFallback(prompt)
  }

  try {
    const ai = new GoogleGenAI({ apiKey: geminiApiKey })

    const promptText = `
Anda adalah asisten manajemen tugas dan produktivitas profesional untuk aplikasi TaktVibe.
Tugas Anda adalah mengekstrak atribut tugas dari teks bahasa alami pengguna.

Contoh teks input: "Beli domain besok jam 3 sore untuk proyek TaktVibe prioritas urgent estimasi 2 jam"
Atribut yang diekstrak:
1. "title" — string: judul tugas yang jelas, singkat, dan dapat dieksekusi. Boleh mengandung objek/acara (mis. "Kirim invoice bulan lalu"), tanpa kata kerja pengantar berlebih.
2. "due_date" — string ISO 8601 (mis. "2026-10-24T15:00:00.000Z") ATAU null jika tidak disebutkan waktu/tenggat.
3. "priority" — salah satu dari: "LOW", "MEDIUM", "HIGH", "URGENT".
4. "project" — string: nama ruang kerja (space) yang relevan dari daftar user, atau null jika tidak ada.
5. "estimated_hours" — angka (jam) ATAU 0 jika tidak ada.
6. "tags" — array string (lowercase tanpa '#', mis. ["infra"]) dari label/keynote yang relevan, atau array kosong.

Kembalikan HANYA format JSON valid dengan struktur:
{
  "title": "Deskripsi singkat judul tugas",
  "due_date": "2026-10-24T15:00:00.000Z" atau null,
  "priority": "LOW" | "MEDIUM" | "HIGH" | "URGENT",
  "project": "Nama Ruang Kerja" atau null,
  "estimated_hours": 0,
  "tags": ["tag1", "tag2"]
}

Tidak boleh menambahkan field lain selain struktur di atas.
`.trim()

    const response = await ai.models.generateContent({
      model: 'gemini-1.5-flash',
      contents: promptText,
      config: {
        responseMimeType: 'application/json'
      }
    })

    const rawResponse = response.text || ''
    let parsed: any = null

    try {
      parsed = JSON.parse(rawResponse)
    } catch (parseErr) {
      const cleanJson = rawResponse.replace(/```json/gi, '').replace(/```/g, '').trim()
      parsed = JSON.parse(cleanJson)
    }

    const extracted = parsed && typeof parsed === 'object' ? parsed : {}

    const title = String(extracted.title || prompt).trim()
    const priority = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(String(extracted.priority || '').toUpperCase())
      ? String(extracted.priority).toUpperCase()
      : 'MEDIUM'
    const estimatedHours = Number(extracted.estimated_hours) > 0 ? Number(extracted.estimated_hours) : 0
    const tags: string[] = Array.isArray(extracted.tags) ? extracted.tags.map((t: any) => String(t).trim().toLowerCase().replace(/^#/, '')).filter(Boolean) : []
    const dueDate: string | null = extracted.due_date ? new Date(extracted.due_date).toISOString() : null
    const project: string | null = extracted.project ? String(extracted.project) : null

    return {
      success: true,
      title,
      project,
      priority,
      due_date: dueDate,
      estimated_hours: estimatedHours,
      tags,
      isFallback: false
    }
  } catch (err: any) {
    console.error('[AI Quick Parse Error]:', err)
    return quickParseFallback(prompt)
  }
})
