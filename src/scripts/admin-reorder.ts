import { clearDropMarkers, findDropTarget, flipAnimate, hasMoveBefore, moveRowNode } from './admin-reorder-dom';

type ApiPost = (action: string, body: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: any }>;
type Toast = (msg: string, isErr?: boolean) => void;

const EDGE_ZONE = 64;
const MAX_SPEED = 14;

export interface ReorderController {
  setDisabled: (disabled: boolean) => void;
  moveRow: (row: HTMLElement, up: boolean) => void;
  getPosition: (row: HTMLElement) => { index: number; total: number };
}

export function initAdminReorder(container: HTMLElement, apiPost: ApiPost, toast: Toast): ReorderController {
  const hint = document.getElementById('reorder-hint');
  const live = document.getElementById('reorder-status');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const getRows = () => [...container.querySelectorAll<HTMLElement>('[data-row-entry]')];
  let filterDisabled = false;
  let saving = false;
  let dragRow: HTMLElement | null = null;
  let handleEl: HTMLButtonElement | null = null;
  let pointerId: number | null = null;
  let startY = 0;
  let startScrollY = 0;
  let lastY = 0;
  let rafId = 0;
  let lastFrame = 0;
  let dropRef: HTMLElement | null = null;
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
    rows.forEach((row) => {
      const h = row.querySelector<HTMLButtonElement>('[data-drag-handle]');
      if (h) h.disabled = locked;
    });
  };

  const commitReorder = async (row: HTMLElement, ref: HTMLElement | null, focusHandle = false) => {
    const snapshot = getRows();
    if (ref === row.nextElementSibling || ref === row) return;
    const before = new Map(snapshot.map((r) => [r, r.getBoundingClientRect().top]));
    moveRowNode(container, row, ref);
    const updated = getRows();
    syncControls();
    if (focusHandle) row.querySelector<HTMLButtonElement>('[data-drag-handle]')?.focus({ preventScroll: true });
    flipAnimate(updated, before, reduced);
    announce(`${row.dataset.entryName ?? row.dataset.slug ?? 'Entry'} moved to position ${updated.indexOf(row) + 1} of ${updated.length}.`);
    saving = true;
    syncControls();
    const res = await apiPost('reorder-entries', { ids: updated.map((r) => r.dataset.slug ?? '') });
    saving = false;
    if (!res.ok) {
      const back = new Map(getRows().map((r) => [r, r.getBoundingClientRect().top]));
      for (const prev of snapshot) moveRowNode(container, prev, null);
      flipAnimate(getRows(), back, reduced);
      syncControls();
      toast(res.data?.error ?? 'Could not save order.', true);
      return;
    }
    syncControls();
    toast('Order saved');
  };

  const moveRow = (row: HTMLElement, up: boolean, focusHandle = false) => {
    if (isLocked()) return;
    const rows = getRows();
    const idx = rows.indexOf(row);
    if (up && idx > 0) void commitReorder(row, rows[idx - 1]!, focusHandle);
    else if (!up && idx >= 0 && idx < rows.length - 1) void commitReorder(row, rows[idx + 2] ?? null, focusHandle);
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
      ({ ref: dropRef, hasDrop } = findDropTarget(getRows(), dragRow, lastY));
    }
    rafId = requestAnimationFrame(autoScroll);
  };

  const endDrag = (commit: boolean) => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    const row = dragRow;
    const ref = dropRef;
    const shouldCommit = commit && hasDrop;
    dragRow = null;
    handleEl = null;
    pointerId = null;
    lastFrame = 0;
    hasDrop = false;
    dropRef = null;
    document.documentElement.classList.remove('is-reordering');
    clearDropMarkers(container);
    if (!row) return;
    row.style.translate = '';
    row.classList.remove('is-dragging');
    if (shouldCommit) void commitReorder(row, ref);
  };

  container.addEventListener('pointerdown', (e) => {
    const h = (e.target as Element).closest<HTMLButtonElement>('[data-drag-handle]');
    if (!h || h.disabled || isLocked() || pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const row = h.closest<HTMLElement>('[data-row-entry]');
    if (!row) return;
    e.preventDefault();
    pointerId = e.pointerId;
    handleEl = h;
    dragRow = row;
    startY = lastY = e.clientY;
    startScrollY = window.scrollY;
    try { h.setPointerCapture(e.pointerId); } catch {}
    document.documentElement.classList.add('is-reordering');
    row.classList.add('is-dragging');
    rafId = requestAnimationFrame(autoScroll);
  });
  document.addEventListener('pointermove', (e) => {
    if (!dragRow || e.pointerId !== pointerId) return;
    lastY = e.clientY;
    dragRow.style.translate = `0 ${e.clientY - startY + (window.scrollY - startScrollY)}px`;
    ({ ref: dropRef, hasDrop } = findDropTarget(getRows(), dragRow, e.clientY));
  });
  document.addEventListener('pointerup', (e) => { if (dragRow && e.pointerId === pointerId) endDrag(true); });
  document.addEventListener('pointercancel', (e) => { if (dragRow && e.pointerId === pointerId) endDrag(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dragRow) { e.preventDefault(); endDrag(false); announce('Reorder cancelled.'); }
  });
  container.addEventListener('lostpointercapture', () => {
    if (dragRow && handleEl && pointerId !== null && !handleEl.hasPointerCapture(pointerId)) endDrag(false);
  });
  container.addEventListener('keydown', (e) => {
    const h = (e.target as Element).closest<HTMLButtonElement>('[data-drag-handle]');
    if (!h || h.disabled || isLocked() || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const row = h.closest<HTMLElement>('[data-row-entry]');
    if (row) moveRow(row, e.key === 'ArrowUp', true);
  });

  syncControls();
  return {
    setDisabled: (disabled: boolean) => {
      filterDisabled = disabled;
      if (disabled && dragRow) endDrag(false);
      syncControls();
    },
    moveRow: (row, up) => moveRow(row, up),
    getPosition: (row) => {
      const rows = getRows();
      return { index: rows.indexOf(row), total: rows.length };
    },
  };
}
