/** 从文本中提取 #标签（支持中英文、数字、下划线、短横线，最多 8 个） */
const HASH_TAG_RE = /(?:^|[\s，。！？、；：(\[（【])#([\p{L}\p{N}_-]{1,12})/gu

export function extractHashTags(text: string): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const match of text.matchAll(HASH_TAG_RE)) {
    const tag = match[1]?.trim()
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    result.push(tag)
    if (result.length >= 8) break
  }
  return result
}

export function mergeTags(manual?: string[], text?: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const t of [...(manual ?? []), ...(text ? extractHashTags(text) : [])]) {
    const clean = t.trim().slice(0, 12)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
    if (out.length >= 12) break
  }
  return out
}
