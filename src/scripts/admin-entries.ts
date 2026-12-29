import { initEntryForm } from './admin-entry-form';
import { initAdminReorder } from './admin-reorder';

type ApiPost = (action: string, body: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: any }>;

export function initEntriesUi(apiPost: ApiPost, toast: (msg: string, isErr?: boolean) => void): void {
  const list = document.getElementById('admin-entries-body');
  if (!list) return;

  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const filterBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-entry-filter]')];
  const searchEl = $('admin-entry-search') as HTMLInputElement;
  const reorder = initAdminReorder(list, apiPost, toast);
  const { openModal } = initEntryForm(apiPost);
  const canEdit = list.dataset.dbReady === 'true';
  let activeFilter = 'all';

  const applyFilter = () => {
    const q = searchEl.value.trim().toLowerCase();
    const isFiltered = activeFilter !== 'all' || q.length > 0;
    for (const r of list.querySelectorAll<HTMLElement>('[data-row-entry]')) {
      const vis = r.dataset.visibility ?? '';
      const st = r.dataset.status ?? '';
      const matchTab = activeFilter === 'all' || activeFilter === vis || (activeFilter === 'offline' && st === 'offline');
      r.hidden = !(matchTab && (!q || (r.dataset.search ?? '').includes(q)));
    }
    filterBtns.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.entryFilter === activeFilter)));
    reorder.setDisabled(isFiltered);
  };

  filterBtns.forEach((b) => { b.onclick = () => { activeFilter = b.dataset.entryFilter ?? 'all'; applyFilter(); }; });
  searchEl.oninput = applyFilter;
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !(e.metaKey || e.ctrlKey || e.altKey) && !/INPUT|TEXTAREA|SELECT/.test((e.target as Element).tagName)) {
      e.preventDefault();
      searchEl.focus();
    } else if (e.key === 'Escape' && document.activeElement === searchEl) {
      if (searchEl.value) { searchEl.value = ''; applyFilter(); } else searchEl.blur();
    }
  });

  $('add-entry-btn').onclick = () => openModal();

  const holdDialog = $<HTMLDialogElement>('hold-dialog');
  const delDialog = $<HTMLDialogElement>('delete-dialog');
  const sheet = document.getElementById('entry-action-sheet') as HTMLDialogElement | null;
  let activeSlug = '';
  let activeRow: HTMLElement | null = null;
  let activeEntry: Record<string, any> | null = null;

  const probeRow = async (row: HTMLElement, btn?: HTMLButtonElement) => {
    const url = row.dataset.probeUrl ?? '';
    if (!url) { toast('Missing endpoint URL.', true); return; }
    if (btn) { btn.disabled = true; btn.classList.add('is-loading'); }
    const res = await apiPost('probe', { kind: row.dataset.kind, url, requiresConfig: row.dataset.cfg === 'true' });
    if (btn) { btn.disabled = false; btn.classList.remove('is-loading'); }
    const parsed = res.data?.result?.parsed;
    toast(res.ok ? (Array.isArray(parsed?.scrapers) ? `OK · ${parsed.scrapers.length} scrapers` : parsed?.addonId ? `OK · ${parsed.addonId} v${parsed.version}` : 'Endpoint reachable') : `Failed: ${res.data?.result?.error ?? res.data?.error ?? 'Unreachable'}`, !res.ok);
  };

  const toggleVis = async (slug: string, next: string, btn?: HTMLButtonElement) => {
    if (btn) { btn.disabled = true; btn.classList.add('is-loading'); }
    const res = await apiPost('visibility', { slug, visibility: next });
    if (res.ok) location.reload();
    else { if (btn) { btn.disabled = false; btn.classList.remove('is-loading'); } toast(res.data?.error ?? 'Update failed.', true); }
  };

  const openHold = (slug: string, name: string) => {
    activeSlug = slug;
    $('hold-target').textContent = name;
    ($<HTMLTextAreaElement>('hold-note')).value = '';
    holdDialog.showModal();
  };

  const openDelete = (slug: string, name: string) => {
    activeSlug = slug;
    $('delete-target').textContent = name;
    delDialog.showModal();
  };

  const openActionSheet = (row: HTMLElement) => {
    if (!sheet) return;
    activeRow = row;
    activeEntry = row.dataset.entryJson ? JSON.parse(row.dataset.entryJson) : null;
    const vis = row.dataset.visibility ?? 'live';
    const isFiltered = activeFilter !== 'all' || searchEl.value.trim().length > 0;
    const { index, total } = reorder.getPosition(row);
    const img = sheet.querySelector<HTMLImageElement>('[data-sheet-icon]');
    const mono = sheet.querySelector<HTMLElement>('[data-sheet-mono]');
    const iconSrc = activeEntry?.iconUrl ?? '';
    if (img && mono) {
      if (iconSrc) { img.src = iconSrc; img.hidden = false; mono.hidden = true; }
      else { img.hidden = true; mono.textContent = row.dataset.initials ?? '?'; mono.hidden = false; }
    }
    $('sheet-entry-name').textContent = row.dataset.entryName ?? '';
    $('sheet-entry-meta').textContent = row.dataset.sheetMeta ?? '';
    const visBtn = sheet.querySelector<HTMLButtonElement>('[data-sheet-action="vis"]');
    if (visBtn) {
      visBtn.textContent = vis === 'live' ? 'Pause Listing' : 'Resume Listing';
      visBtn.disabled = !canEdit;
    }
    const holdBtn = sheet.querySelector<HTMLButtonElement>('[data-sheet-action="hold"]');
    if (holdBtn) {
      holdBtn.textContent = vis === 'held' ? 'Release Hold' : 'Hold Listing';
      holdBtn.disabled = !canEdit;
    }
    sheet.querySelector<HTMLButtonElement>('[data-sheet-action="edit"]')!.disabled = !canEdit;
    sheet.querySelector<HTMLButtonElement>('[data-sheet-action="delete"]')!.disabled = !canEdit;
    sheet.querySelector<HTMLButtonElement>('[data-sheet-action="up"]')!.disabled = !canEdit || isFiltered || index <= 0;
    sheet.querySelector<HTMLButtonElement>('[data-sheet-action="down"]')!.disabled = !canEdit || isFiltered || index >= total - 1;
    sheet.showModal();
  };

  sheet?.addEventListener('click', (ev) => {
    const btn = (ev.target as Element).closest<HTMLButtonElement>('[data-sheet-action]');
    if (!btn || !activeRow) return;
    const action = btn.dataset.sheetAction;
    const row = activeRow;
    const entry = activeEntry;
    const slug = row.dataset.slug ?? '';
    const name = row.dataset.entryName ?? slug;
    sheet.close();
    if (action === 'edit' && entry) openModal(entry);
    else if (action === 'probe') void probeRow(row);
    else if (action === 'vis') void toggleVis(slug, row.dataset.visibility === 'live' ? 'paused' : 'live');
    else if (action === 'hold') { if (row.dataset.visibility === 'held') void toggleVis(slug, 'live'); else openHold(slug, name); }
    else if (action === 'up') reorder.moveRow(row, true);
    else if (action === 'down') reorder.moveRow(row, false);
    else if (action === 'delete') openDelete(slug, name);
  });

  list.onclick = (ev) => {
    const target = ev.target as Element;
    const row = target.closest<HTMLElement>('[data-row-entry]');
    if (!row) return;
    const btn = target.closest<HTMLButtonElement>('button');
    if (btn) {
      if (btn.hasAttribute('data-drag-handle')) return;
      if (btn.hasAttribute('data-row-menu')) { openActionSheet(row); return; }
      if (btn.dataset.rowAction === 'edit' && row.dataset.entryJson) openModal(JSON.parse(row.dataset.entryJson));
      else if (btn.dataset.rowAction === 'probe') void probeRow(row, btn);
      else if (btn.dataset.rowAction === 'vis') void toggleVis(row.dataset.slug ?? '', row.dataset.visibility === 'live' ? 'paused' : 'live', btn);
      else if (btn.dataset.rowAction === 'hold') { if (row.dataset.visibility === 'held') void toggleVis(row.dataset.slug ?? '', 'live', btn); else openHold(row.dataset.slug ?? '', row.dataset.entryName ?? ''); }
      else if (btn.dataset.rowAction === 'delete') openDelete(row.dataset.slug ?? '', row.dataset.entryName ?? '');
      return;
    }
    if (canEdit && row.dataset.entryJson) openModal(JSON.parse(row.dataset.entryJson));
  };

  const bindDialogForm = (formId: string, action: string, bodyFn: () => Record<string, unknown>, dlg: HTMLDialogElement) => {
    $<HTMLFormElement>(formId).onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = (ev.currentTarget as HTMLFormElement).querySelector<HTMLButtonElement>('button[type="submit"]');
      if (btn) { btn.disabled = true; btn.classList.add('is-loading'); }
      const res = await apiPost(action, bodyFn());
      if (res.ok) { dlg.close(); location.reload(); }
      else { if (btn) { btn.disabled = false; btn.classList.remove('is-loading'); } toast(res.data?.error ?? 'Failed.', true); }
    };
  };
  bindDialogForm('hold-form', 'visibility', () => ({ slug: activeSlug, visibility: 'held', adminNote: ($<HTMLTextAreaElement>('hold-note')).value.trim() }), holdDialog);
  bindDialogForm('delete-form', 'delete-entry', () => ({ slug: activeSlug }), delDialog);
}
