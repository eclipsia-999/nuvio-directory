export const hasMoveBefore = typeof Element !== 'undefined' && 'moveBefore' in Element.prototype;

export function moveRowNode(container: HTMLElement, row: HTMLElement, ref: HTMLElement | null): void {
  if (hasMoveBefore) {
    (container as HTMLElement & { moveBefore: (n: Node, c: Node | null) => void }).moveBefore(row, ref);
    return;
  }
  if (ref) ref.before(row);
  else container.append(row);
}

export function clearDropMarkers(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>('[data-drop-pos]').forEach((el) => delete el.dataset.dropPos);
}

export function findDropTarget(
  rows: HTMLElement[],
  dragRow: HTMLElement,
  clientY: number,
): { ref: HTMLElement | null; hasDrop: boolean } {
  const candidates = rows.filter((r) => r !== dragRow);
  clearDropMarkers(dragRow.parentElement ?? document.body);
  if (!candidates.length) return { ref: null, hasDrop: false };
  const ref = candidates.find((r) => {
    const rect = r.getBoundingClientRect();
    return clientY < rect.top + rect.height / 2;
  }) ?? null;
  if (ref === dragRow.nextElementSibling) return { ref: null, hasDrop: false };
  (ref ?? candidates[candidates.length - 1]!).dataset.dropPos = ref ? 'before' : 'after';
  return { ref, hasDrop: true };
}

export function flipAnimate(rows: HTMLElement[], before: Map<HTMLElement, number>, reduced: boolean): void {
  if (reduced) return;
  for (const row of rows) {
    const oldTop = before.get(row);
    const dy = (oldTop ?? row.getBoundingClientRect().top) - row.getBoundingClientRect().top;
    if (Math.abs(dy) >= 1) {
      row.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], {
        duration: 180,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    }
  }
}
