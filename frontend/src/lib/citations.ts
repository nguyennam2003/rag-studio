import { SourceDocument } from '@/types'

/** "file.pdf — trang 3" / "a.docx — đoạn 4–6" / "b.txt — chunk 2" */
export function formatCitation(s: SourceDocument): string {
  if (s.page != null) return `${s.filename} — trang ${s.page}`
  if (s.paragraph_start != null) {
    const end = s.paragraph_end
    return end != null && end !== s.paragraph_start
      ? `${s.filename} — đoạn ${s.paragraph_start}–${end}`
      : `${s.filename} — đoạn ${s.paragraph_start}`
  }
  const idx = s.chunk_index
  return idx != null ? `${s.filename} — chunk ${idx}` : s.filename
}
