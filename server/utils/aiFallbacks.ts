type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'

function extractFallbackTags(prompt: string): string[] {
  const stopWords = new Set(['untuk', 'dengan', 'kepada', 'dari', 'yang', 'adalah', 'buat', 'tugas', 'task', 'milik', 'ke', 'di', 'pada', 'dalam', 'kegiatan', 'hari', 'ini'])
  const words = prompt
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2 && !stopWords.has(w) && !['jam', 'menit', 'detik', 'estimasi', 'prioritas', 'tenggat', 'batas', 'waktu', 'buat', 'adalah', 'dengan'].includes(w))
  const unique = Array.from(new Set(words)).slice(0, 5)
  return unique.length ? unique : ['general']
}

export function quickParseFallback(prompt: string) {
  const lower = prompt.toLowerCase()
  let priority: Priority = 'MEDIUM'
  if (/(urgen|kesan|segera|asap|mendesak|penting sekali)/.test(lower)) priority = 'URGENT'
  else if (/(tinggi|penting|high|prioritas tinggi)/.test(lower)) priority = 'HIGH'
  else if (/(rendah|low|ringan|praktis)/.test(lower)) priority = 'LOW'

  const hoursMatch = prompt.match(/(\d+(?:[.,]\d+)?)\s*(?:jam|hour|hrs?|hr|menit|minute|detik|detik)/i)
  const estimatedHours = hoursMatch ? Math.max(0.5, parseFloat(hoursMatch[1])) : 0

  return {
    success: true,
    title: prompt,
    project: null,
    priority,
    due_date: null,
    estimated_hours: estimatedHours,
    tags: extractFallbackTags(prompt),
    isFallback: true,
    message: 'Mode fallback aktif. Pasang GEMINI_API_KEY di file .env untuk ekstraksi AI yang lebih akurat.'
  }
}

export function chatFallback(message: string, tasksSummary: any[]) {
  const lower = message.toLowerCase()
  if (lower.includes('prioritas') || lower.includes('mendesak') || lower.includes('urg')) {
    const urg = tasksSummary.filter(t => (t.priority || '').toUpperCase() === 'URGENT')
    if (urg.length) return { reply: `Ada ${urg.length} tugas prioritas URGENT. Fokus ke yang paling dekat tenggatnya dulu.`, suggested_action: null }
    return { reply: 'Saat ini tidak ada tugas URGENT. Cek filter "Terlambat" untuk melihat yang perlu segera ditangani.', suggested_action: null }
  }
  return { reply: 'Saya bisa meringkas tugas aktif, menyarankan prioritas, atau membantu membuat tugas. Coba: "Tugas prioritas mana yang paling mendesak minggu ini?"', suggested_action: null }
}

export function briefingFallback(period: 'daily' | 'weekly', completedTasks: any[], pendingTasks: any[]) {
  const comp = completedTasks.length
  const pend = pendingTasks.length
  const high = pendingTasks.filter(t => (t.priority || '').toUpperCase() === 'HIGH' || (t.priority || '').toUpperCase() === 'URGENT').length
  const lines = [
    `# Briefing ${period === 'daily' ? 'Harian' : 'Mingguan'}`,
    '',
    `- Selesai: ${comp}`,
    `- Tertunda: ${pend}`,
    `- Prioritas Tinggi/Urgent: ${high}`,
    '',
    '## Fokus Hari/Minggu Ini',
    high > 0 ? '- Selesaikan tugas prioritas tinggi/urgent terlebih dahulu.' : '- Lanjutkan tugas tertunda dengan estimasi paling kecil.',
    '- Jaga ritme fokus dan catat durasi aktual bila perlu.',
    ''
  ]
  return { summary_markdown: lines.join('\n'), highlights: [`${comp} tugas selesai`, `${high} prioritas perlu perhatian`] }
}

export function generateSmartFallbackSubtasks(title: string, description: string): string[] {
  const lower = (title + ' ' + description).toLowerCase()

  if (lower.includes('bug') || lower.includes('error') || lower.includes('fix') || lower.includes('perbaiki')) {
    return [
      `Reproduksi bug "${title}" di lingkungan lokal`,
      'Analisis log error dan identifikasi akar masalah',
      'Tulis perbaikan kode pada modul terkait',
      'Uji coba skenario edge-case dan verifikasi perbaikan',
      'Dokumentasikan catatan perubahan'
    ]
  }

  if (lower.includes('auth') || lower.includes('login') || lower.includes('daftar') || lower.includes('register')) {
    return [
      'Rancang alur validasi input form dan state error',
      'Integrasikan endpoint autentikasi aplikasi',
      'Kelola sesi token & proteksi route middleware',
      'Uji coba alur login sukses, gagal, dan reset password'
    ]
  }

  if (lower.includes('desain') || lower.includes('ui') || lower.includes('tampilan') || lower.includes('landing')) {
    return [
      'Tentukan hierarki konten dan struktur wireframe',
      'Terapkan komponen dengan token warna & font Outfit',
      'Pastikan responsivitas pada layar mobile & desktop',
      'Periksa kontras warna dan kelancaran transisi interaksi'
    ]
  }

  if (lower.includes('api') || lower.includes('backend') || lower.includes('database') || lower.includes('migrasi')) {
    return [
      'Definisikan skema tabel dan relasi data',
      'Buat dan jalankan skrip migrasi skema database',
      'Implementasikan endpoint handler dan validasi payload',
      'Uji coba kueri database dengan skenario beban'
    ]
  }

  return [
    `Riset dan identifikasi kebutuhan untuk "${title}"`,
    'Rancang langkah implementasi awal',
    'Eksekusi pengerjaan inti secara bertahap',
    'Review hasil akhir dan lakukan pengujian',
    'Tandai tugas sebagai selesai dan evaluasi durasi'
  ]
}
