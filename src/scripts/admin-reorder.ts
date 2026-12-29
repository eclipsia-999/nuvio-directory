type ApiPost = (action: string, body: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: any }>;
type Toast = (msg: string, isErr?: boolean) => void;

const EDGE_ZONE = 64;
const MAX_SPEED = 14;
const hasMoveBefore = typeof Element !== 'undefined' && 'moveBefore' in Element.prototype;

function moveRowNode(body: HTMLElement, row: HTMLElement, ref: HTMLElement | null): void {
  if (hasMoveBefore) (body as HTMLElement & { moveBefore: (n: Node, c: Node | null) => void }).moveBefore(row, ref);
  else if (ref) ref.before(row);
  else body.append(row);
}

export function initAdminReorder(
  body: HTMLElement,
  apiPost: ApiPost,
  toast: Toast,
): { setDisabled: (disabled: boolean) => void } {
  const hint = document.getElementById('reorder-hint');
  const live = document.getElementById('reorder-status');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const getRows = () => [...body.querySelectorAll<HTMLTableRowElement>('[data-row-entry]')];
  let filterDisabled = false;
  let saving = false;
  let dragRow: HTMLTableRowElement | null = null;
  let handleEl: HTMLButtonElement | null = null;
  let pointerId: number | null = null;
  let startY = 0, startScrollY = 0, lastY = 0, rafId = 0, lastFrame = 0;
  let dropRef: HTMLTableRowElement | null = null;
  let hasDrop = false;

  const isLocked = () => filterDisabled || saving || getRows().length < 2;
  const announce = (msg: string) => {
    if (!live) return;
    live.textContent = '';
    setTimeout(() => { live.textContent = msg; }, hasMoveBefore ? 30 : 480);
  };
  const syncControls = () => {
    const rows = getRows();
    const locked = isLocked();
    if (hint) hint.hidden = !(filterDisabled && rows.length >= 2);
    rows.forEach((row, idx) => {
      const h = row.querySelector<HTMLButtonElement>('[data-drag-handle]');
      const up = row.querySelector<HTMLButtonElement>('[data-move-dir="up"]');
      const down = row.querySelector<HTMLButtonElement>('[data-move-dir="down"]');
      if (h) h.disabled = locked;
      if (up) up.disabled = locked || idx === 0;
      if (down) down.disabled = locked || idx === rows.length - 1;
    });
  };
  const clearMarkers = () => {
    body.querySelectorAll<HTMLElement>('[data-drop-pos]').forEach((el) => delete el.dataset.dropPos);
    dropRef = null;
    hasDrop = false;
  };
  const flipAnimate = (before: Map<HTMLElement, number>) => {
    if (reduced) return;
    for (const row of getRows()) {
      const dy = (before.get(row) ?? row.getBoundingClientRect().top) - row.getBoundingClientRect().top;
      if (Math.abs(dy) >= 1) row.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
  };
  const commitReorder = async (row: HTMLTableRowElement, ref: HTMLTableRowElement | null, focusBtn?: HTMLButtonElement | null) => {
    const snapshot = getRows();
    if (ref === row.nextElementSibling || ref === row) return;
    const before = new Map(snapshot.map((r) => [r, r.getBoundingClientRect().top]));
    moveRowNode(body, row, ref);
    const updated = getRows();
    syncControls();
    if (focusBtn) {
      const alt = focusBtn.disabled ? row.querySelector<HTMLButtonElement>(focusBtn.dataset.moveDir === 'up' ? '[data-move-dir="down"]' : '[data-move-dir="up"]') : focusBtn;
      (alt ?? row.querySelector<HTMLButtonElement>('[data-drag-handle]'))?.focus({ preventScroll: true });
    }
    flipAnimate(before);
    announce(`${row.dataset.entryName ?? row.dataset.slug ?? 'Entry'} moved to position ${updated.indexOf(row) + 1} of ${updated.length}.`);
    saving = true;
    syncControls();
    const res = await apiPost('reorder-entries', { ids: updated.map((r) => r.dataset.slug ?? '') });
    saving = false;
    if (!res.ok) {
      const back = new Map(getRows().map((r) => [r, r.getBoundingClientRect().top]));
      for (const prev of snapshot) moveRowNode(body, prev, null);
      flipAnimate(back);
      syncControls();
      toast(res.data?.error ?? 'Could not save order.', true);
      return;
    }
    syncControls();
    toast('Order saved');
  };
  const updateDrop = (clientY: number) => {
    if (!dragRow) return;
    const rows = getRows().filter((r) => r !== dragRow);
    clearMarkers();
    if (!rows.length) return;
    const ref = rows.find((r) => { const rect = r.getBoundingClientRect(); return clientY < rect.top + rect.height / 2; }) ?? null;
    if (ref === dragRow.nextElementSibling) return;
    (ref ?? rows[rows.length - 1]!).dataset.dropPos = ref ? 'before' : 'after';
    dropRef = ref;
    hasDrop = true;
  };
  const autoScroll = (now: number) => {
    if (!dragRow) return;
    const dt = lastFrame ? Math.min(32, now - lastFrame) / 16 : 1;
    lastFrame = now;
    const vh = window.innerHeight;
    const delta = lastY < EDGE_ZONE
      ? -((EDGE_ZONE - lastY) / EDGE_ZONE) * MAX_SPEED * dt
      : lastY > vh - EDGE_ZONE ? ((lastY - (vh - EDGE_ZONE)) / EDGE_ZONE) * MAX_SPEED * dt : 0;
    if (delta) {
      window.scrollBy(0, delta);
      dragRow.style.translate = `0 ${lastY - startY + (window.scrollY - startScrollY)}px`;
      updateDrop(lastY);
    }
    rafId = requestAnimationFrame(autoScroll);
  };
  const endDrag = (commit: boolean) => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    const row = dragRow, ref = dropRef, shouldCommit = commit && hasDrop;
    dragRow = null; handleEl = null; pointerId = null; lastFrame = 0;
    document.documentElement.classList.remove('is-reordering');
    clearMarkers();
    if (!row) return;
    row.style.translate = '';
    row.classList.remove('is-dragging');
    if (shouldCommit) void commitReorder(row, ref);
  };
  const moveStep = (row: HTMLTableRowElement, up: boolean, btn: HTMLButtonElement) => {
    const rows = getRows();
    const idx = rows.indexOf(row);
    if (up && idx > 0) void commitReorder(row, rows[idx - 1]!, btn);
    else if (!up && idx < rows.length - 1) void commitReorder(row, rows[idx + 2] ?? null, btn);
  };

  body.addEventListener('pointerdown', (e) => {
    const h = (e.target as Element).closest<HTMLButtonElement>('[data-drag-handle]');
    if (!h || h.disabled || isLocked() || pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const row = h.closest<HTMLTableRowElement>('[data-row-entry]');
    if (!row) return;
    e.preventDefault();
    pointerId = e.pointerId; handleEl = h; dragRow = row; startY = lastY = e.clientY; startScrollY = window.scrollY;
    try { h.setPointerCapture(e.pointerId); } catch {}
    document.documentElement.classList.add('is-reordering');
    row.classList.add('is-dragging');
    rafId = requestAnimationFrame(autoScroll);
  });
  document.addEventListener('pointermove', (e) => {
    if (!dragRow || e.pointerId !== pointerId) return;
    lastY = e.clientY;
    dragRow.style.translate = `0 ${e.clientY - startY + (window.scrollY - startScrollY)}px`;
    updateDrop(e.clientY);
  });
  document.addEventListener('pointerup', (e) => { if (dragRow && e.pointerId === pointerId) endDrag(true); });
  document.addEventListener('pointercancel', (e) => { if (dragRow && e.pointerId === pointerId) endDrag(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dragRow) { e.preventDefault(); endDrag(false); announce('Reorder cancelled.'); }
  });
  body.addEventListener('lostpointercapture', () => {
    if (dragRow && handleEl && pointerId !== null && !handleEl.hasPointerCapture(pointerId)) endDrag(false);
  });
  body.addEventListener('keydown', (e) => {
    const h = (e.target as Element).closest<HTMLButtonElement>('[data-drag-handle]');
    if (!h || h.disabled || isLocked() || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const row = h.closest<HTMLTableRowElement>('[data-row-entry]');
    if (row) moveStep(row, e.key === 'ArrowUp', h);
  });
  body.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('[data-move-dir]');
    if (!btn || btn.disabled || isLocked()) return;
    const row = btn.closest<HTMLTableRowElement>('[data-row-entry]');
    if (row) moveStep(row, btn.dataset.moveDir === 'up', btn);
  });

  syncControls();
  return {
    setDisabled: (disabled: boolean) => {
      filterDisabled = disabled;
      if (disabled && dragRow) endDrag(false);
      syncControls();
    },
  };
}
