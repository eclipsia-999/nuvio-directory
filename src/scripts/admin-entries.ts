export function initEntriesUi(
  apiPost: (action: string, body: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: any }>,
  toast: (msg: string, isErr?: boolean) => void,
): void {
  const body = document.getElementById('admin-entries-body');
  if (!body) return;

  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const rows = [...body.querySelectorAll<HTMLTableRowElement>('[data-row-entry]')];
  const filterBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-entry-filter]')];
  const searchEl = $('admin-entry-search') as HTMLInputElement;
  let activeFilter = 'all';

  const applyFilter = () => {
    const q = searchEl.value.trim().toLowerCase();
    for (const r of rows) {
      const vis = r.dataset.visibility ?? '';
      const st = r.dataset.status ?? '';
      const matchTab = activeFilter === 'all' || activeFilter === vis || (activeFilter === 'offline' && st === 'offline');
      const matchQ = !q || (r.dataset.search ?? '').includes(q);
      r.hidden = !(matchTab && matchQ);
    }
    filterBtns.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.entryFilter === activeFilter)));
  };

  filterBtns.forEach((b) => { b.onclick = () => { activeFilter = b.dataset.entryFilter ?? 'all'; applyFilter(); }; });
  searchEl.oninput = applyFilter;
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !(e.metaKey || e.ctrlKey || e.altKey) && !/INPUT|TEXTAREA|SELECT/.test((e.target as Element).tagName)) { e.preventDefault(); searchEl.focus(); }
    else if (e.key === 'Escape' && document.activeElement === searchEl) { searchEl.value ? (searchEl.value = '', applyFilter()) : searchEl.blur(); }
  });

  const modal = $<HTMLDialogElement>('entry-modal');
  const form = $<HTMLFormElement>('entry-form');
  const val = (id: string) => ($<HTMLInputElement>(id)).value.trim();
  const setVal = (id: string, v: string) => { ($<HTMLInputElement>(id)).value = v; };
  const probeStatus = $('e-probe-status');
  const errBox = $('e-error');
  let probedScrapers: Array<{ name: string; icon?: string }> = [];
  let probedAddon: { addonId?: string; version?: string; types?: string[]; resources?: string[] } = {};

  const syncReqCfg = () => {
    const cfg = $<HTMLInputElement>('e-req-config').checked;
    $('e-manifest-wrap').hidden = cfg;
    $('e-config-wrap').hidden = !cfg;
  };
  $<HTMLInputElement>('e-req-config').onchange = syncReqCfg;

  const openModal = (entry?: Record<string, any>) => {
    form.reset(); errBox.hidden = true; probeStatus.textContent = '';
    probedScrapers = Array.isArray(entry?.scrapers) ? entry.scrapers : [];
    probedAddon = { addonId: entry?.addonId, version: entry?.version, types: entry?.types, resources: entry?.resources };
    $('entry-modal-title').textContent = entry ? `Edit ${entry.name}` : 'Add Entry';
    setVal('e-slug', entry?.slug ?? '');
    ($<HTMLInputElement>('e-slug')).readOnly = Boolean(entry);
    setVal('e-kind', entry?.kind ?? 'plugin');
    setVal('e-name', entry?.name ?? '');
    setVal('e-author', entry?.author ?? '');
    setVal('e-desc', entry?.description ?? '');
    $<HTMLInputElement>('e-req-config').checked = Boolean(entry?.requiresConfig);
    $<HTMLInputElement>('e-oss').checked = Boolean(entry?.openSource);
    setVal('e-manifest', entry?.manifestUrl ?? '');
    setVal('e-configure', entry?.configureUrl ?? '');
    setVal('e-config-note', entry?.configNote ?? '');
    setVal('e-icon', entry?.iconUrl ?? '');
    setVal('e-website', entry?.websiteUrl ?? '');
    setVal('e-repo', entry?.repoUrl ?? '');
    setVal('e-license', entry?.license ?? '');
    setVal('e-visibility', entry?.visibility ?? 'live');
    setVal('e-order', String(entry?.order ?? 100));
    setVal('e-admin-note', entry?.adminNote ?? '');
    const langs = new Set<string>(Array.isArray(entry?.languages) ? entry.languages : ['multi']);
    form.querySelectorAll<HTMLInputElement>('input[name="e-lang"]').forEach((cb) => { cb.checked = langs.has(cb.value); });
    syncReqCfg();
    modal.showModal();
  };

  $('add-entry-btn').onclick = () => openModal();

  $('e-probe-btn').onclick = async () => {
    const url = val('e-manifest');
    if (!url) { probeStatus.textContent = 'Enter a manifest URL first.'; return; }
    const probeBtn = $<HTMLButtonElement>('e-probe-btn');
    probeBtn.disabled = true; probeBtn.classList.add('is-loading');
    probeStatus.textContent = 'Probing manifest...';
    const res = await apiPost('probe', { kind: val('e-kind'), url, requiresConfig: false });
    probeBtn.disabled = false; probeBtn.classList.remove('is-loading');
    if (!res.ok || !res.data?.result?.parsed) {
      probeStatus.textContent = `Probe failed: ${res.data?.result?.error ?? res.data?.error ?? 'Unreachable'}`;
      return;
    }
    const p = res.data.result.parsed;
    if (p.name && !val('e-name')) setVal('e-name', p.name);
    if (p.description && !val('e-desc')) setVal('e-desc', p.description);
    if (Array.isArray(p.scrapers)) {
      probedScrapers = p.scrapers;
      probeStatus.textContent = `Verified: ${p.scrapers.length} scrapers found.`;
    } else {
      probedAddon = { addonId: p.addonId, version: p.version, types: p.types, resources: p.resources };
      probeStatus.textContent = `Verified: ${p.addonId} v${p.version}`;
    }
  };

  form.onsubmit = async (ev) => {
    ev.preventDefault(); errBox.hidden = true;
    const languages = [...form.querySelectorAll<HTMLInputElement>('input[name="e-lang"]:checked')].map((x) => x.value);
    if (!languages.length) { errBox.textContent = 'Select at least one language.'; errBox.hidden = false; return; }
    const reqCfg = $<HTMLInputElement>('e-req-config').checked;
    const payload = {
      slug: val('e-slug'), kind: val('e-kind'), name: val('e-name'), author: val('e-author'),
      description: val('e-desc'), languages, requiresConfig: reqCfg,
      manifestUrl: reqCfg ? '' : val('e-manifest'), configureUrl: reqCfg ? val('e-configure') : '',
      configNote: reqCfg ? val('e-config-note') : '', openSource: $<HTMLInputElement>('e-oss').checked,
      repoUrl: val('e-repo'), license: val('e-license'), websiteUrl: val('e-website'), iconUrl: val('e-icon'),
      visibility: val('e-visibility'), order: Number(val('e-order') || 100), adminNote: val('e-admin-note'),
      scrapers: probedScrapers, ...probedAddon,
    };
    const btn = $<HTMLButtonElement>('e-save-btn');
    btn.disabled = true; btn.classList.add('is-loading');
    const res = await apiPost('entry', payload);
    if (!res.ok) {
      btn.disabled = false; btn.classList.remove('is-loading');
      errBox.textContent = res.data?.error ?? 'Save failed.'; errBox.hidden = false;
      return;
    }
    modal.close(); location.reload();
  };

  const holdDialog = $<HTMLDialogElement>('hold-dialog');
  const delDialog = $<HTMLDialogElement>('delete-dialog');
  let activeSlug = '';

  body.onclick = async (ev) => {
    const t = (ev.target as Element).closest<HTMLButtonElement>('button');
    if (!t) return;
    if (t.dataset.editEntry) { openModal(JSON.parse(t.dataset.editEntry)); return; }
    if (t.dataset.visSlug && t.dataset.visNext) {
      t.disabled = true; t.classList.add('is-loading');
      const res = await apiPost('visibility', { slug: t.dataset.visSlug, visibility: t.dataset.visNext });
      if (res.ok) location.reload(); else { t.disabled = false; t.classList.remove('is-loading'); toast(res.data?.error ?? 'Update failed.', true); }
      return;
    }
    if (t.dataset.holdSlug) {
      activeSlug = t.dataset.holdSlug;
      $('hold-target').textContent = t.dataset.holdName ?? activeSlug;
      setVal('hold-note', '');
      holdDialog.showModal();
      return;
    }
    if (t.dataset.delSlug) {
      activeSlug = t.dataset.delSlug;
      $('delete-target').textContent = t.dataset.delName ?? activeSlug;
      delDialog.showModal();
      return;
    }
    if (t.hasAttribute('data-row-probe')) {
      const url = t.dataset.url ?? '';
      if (!url) { toast('Missing endpoint URL.', true); return; }
      t.disabled = true; t.classList.add('is-loading');
      const res = await apiPost('probe', { kind: t.dataset.kind, url, requiresConfig: t.dataset.cfg === 'true' });
      t.disabled = false; t.classList.remove('is-loading');
      const parsed = res.data?.result?.parsed;
      if (res.ok) {
        toast(Array.isArray(parsed?.scrapers) ? `OK · ${parsed.scrapers.length} scrapers` : parsed?.addonId ? `OK · ${parsed.addonId} v${parsed.version}` : 'Endpoint reachable');
      } else {
        toast(`Failed: ${res.data?.result?.error ?? res.data?.error ?? 'Unreachable'}`, true);
      }
    }
  };

  $<HTMLFormElement>('hold-form').onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = (ev.currentTarget as HTMLFormElement).querySelector<HTMLButtonElement>('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.classList.add('is-loading'); }
    const res = await apiPost('visibility', { slug: activeSlug, visibility: 'held', adminNote: val('hold-note') });
    if (res.ok) { holdDialog.close(); location.reload(); } else { if (btn) { btn.disabled = false; btn.classList.remove('is-loading'); } toast(res.data?.error ?? 'Failed.', true); }
  };

  $<HTMLFormElement>('delete-form').onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = (ev.currentTarget as HTMLFormElement).querySelector<HTMLButtonElement>('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.classList.add('is-loading'); }
    const res = await apiPost('delete-entry', { slug: activeSlug });
    if (res.ok) { delDialog.close(); location.reload(); } else { if (btn) { btn.disabled = false; btn.classList.remove('is-loading'); } toast(res.data?.error ?? 'Failed.', true); }
  };
}
