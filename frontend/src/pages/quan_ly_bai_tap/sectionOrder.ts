/**
 * Thứ tự hiển thị giữa các phần Listening/Reading và các câu hỏi tự do (không thuộc phần nào).
 *
 * Mỗi phần lưu `position` = số câu hỏi tự do đứng trước nó. Phần không có `position`
 * (bài tập cũ) được coi là 0, tức nằm ở đầu bài như trước đây. `position` lớn hơn số câu
 * tự do hiện có thì phần nằm cuối bài. Các phần cùng `position` giữ thứ tự trong mảng.
 */
export type OrderedItem<S, Q> =
  | { kind: 'section'; section: S }
  | { kind: 'question'; question: Q }

export function sectionPosition(section: { position?: number }): number {
  const value = section.position
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

export function orderSectionsAndQuestions<S extends { position?: number }, Q>(
  sections: readonly S[],
  freeQuestions: readonly Q[]
): OrderedItem<S, Q>[] {
  const items: OrderedItem<S, Q>[] = []
  const lastSlot = freeQuestions.length
  const sectionsAt = (slot: number) =>
    sections.filter((section) => Math.min(sectionPosition(section), lastSlot) === slot)

  for (let slot = 0; slot <= lastSlot; slot += 1) {
    for (const section of sectionsAt(slot)) items.push({ kind: 'section', section })
    const question = freeQuestions[slot]
    if (slot < lastSlot && question !== undefined) items.push({ kind: 'question', question })
  }
  return items
}
