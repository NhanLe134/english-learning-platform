/**
 * Quy tắc ô trống của dạng "Điền từ vào chỗ trống", dùng chung cho trang tạo bài và trang học viên.
 * Một ô trống là: 2 dấu gạch dưới trở lên (`__`, `___`…), `[blank]` hoặc `{{1}}`.
 */
const BLANK_PATTERN_SOURCE = String.raw`_{2,}|\[\s*blank\s*\]|\{\{\s*\d*\s*\}\}`

/** Regex mới mỗi lần gọi (cờ `g` giữ lastIndex nên không dùng chung một đối tượng). */
export function blankPattern(): RegExp {
  return new RegExp(BLANK_PATTERN_SOURCE, 'gi')
}

export function countBlanks(text: string): number {
  return text.match(blankPattern())?.length ?? 0
}

/** Chuỗi chèn vào khi bấm phím tắt. */
export const BLANK_TOKEN = '___'

/** Phím tắt chèn ô trống tại con trỏ: Ctrl + Space (Cmd + Space bị macOS dùng cho Spotlight). */
export function isInsertBlankShortcut(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean {
  return event.ctrlKey && !event.metaKey && !event.altKey && (event.key === ' ' || event.key === 'Spacebar')
}

/**
 * Chèn `___` vào vị trí con trỏ (thay cho đoạn đang bôi đen), tự thêm khoảng trắng hai bên nếu cần.
 * Trả về nội dung mới và vị trí con trỏ ngay sau ô trống.
 */
export function insertBlankAt(
  text: string,
  selectionStart: number,
  selectionEnd: number
): { value: string; cursor: number } {
  const before = text.slice(0, selectionStart)
  const after = text.slice(selectionEnd)
  const lead = before === '' || /\s$/.test(before) ? '' : ' '
  const trail = /^\s/.test(after) ? '' : ' '
  const value = `${before}${lead}${BLANK_TOKEN}${trail}${after}`
  return { value, cursor: before.length + lead.length + BLANK_TOKEN.length + trail.length }
}

/**
 * Giữ danh sách đáp án khớp với các ô trống trong câu sau mỗi lần sửa.
 * Ô trống nằm trong phần đầu/cuối không đổi giữ nguyên đáp án; ô mới thêm nhận đáp án rỗng,
 * ô bị xoá thì bỏ đáp án tương ứng. Câu chưa có ô trống nào thì giữ nguyên danh sách
 * (câu đang gõ dở, hoặc câu không dùng ký hiệu ô trống).
 */
export function syncBlanksWithContent<T>(
  previousContent: string,
  nextContent: string,
  previousBlanks: readonly T[],
  createEmpty: () => T
): T[] {
  const nextCount = countBlanks(nextContent)
  if (nextCount === 0) return [...previousBlanks]

  const previousCount = countBlanks(previousContent)
  if (previousCount === 0) {
    // Câu vừa có ô trống đầu tiên: dùng lại đáp án đã nhập sẵn theo thứ tự.
    const reused = previousBlanks.slice(0, nextCount)
    while (reused.length < nextCount) reused.push(createEmpty())
    return reused
  }
  // Dữ liệu cũ có thể lệch số lượng; khi đó coi như các ô trống cũ là danh sách hiện có.
  const aligned = previousBlanks.slice(0, previousCount)
  while (aligned.length < previousCount) aligned.push(createEmpty())

  const shorter = Math.min(previousContent.length, nextContent.length)
  let prefix = 0
  while (prefix < shorter && previousContent[prefix] === nextContent[prefix]) prefix += 1
  let suffix = 0
  while (
    suffix < shorter - prefix &&
    previousContent[previousContent.length - 1 - suffix] === nextContent[nextContent.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const keepCap = Math.min(previousCount, nextCount)
  const keptBefore = Math.min(countBlanks(previousContent.slice(0, prefix)), keepCap)
  const keptAfter = Math.min(
    countBlanks(previousContent.slice(previousContent.length - suffix)),
    keepCap - keptBefore
  )
  const added = nextCount - keptBefore - keptAfter

  return [
    ...aligned.slice(0, keptBefore),
    ...Array.from({ length: added }, createEmpty),
    ...aligned.slice(previousCount - keptAfter),
  ]
}
