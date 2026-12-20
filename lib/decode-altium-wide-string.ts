export function decodeAltiumWideString(wideString: string | undefined): string {
  if (!wideString) return ""
  if (!/^\d+(?:,\d+)*$/u.test(wideString)) return wideString

  try {
    const codePoints = wideString
      .split(",")
      .map((codePoint) => Number(codePoint))
    const chunks: string[] = []
    const chunkSize = 8192
    for (let start = 0; start < codePoints.length; start += chunkSize) {
      chunks.push(
        String.fromCodePoint(...codePoints.slice(start, start + chunkSize)),
      )
    }
    return chunks.join("")
  } catch {
    return wideString
  }
}
