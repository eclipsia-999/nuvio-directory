import { initLangInput } from './lang-input';

type ApiPost = (action: string, body: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: any }>;

export function initEntryForm(apiPost: ApiPost): { openModal: (entry?: Record<string, any>) => void } {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const modal = $<HTMLDialogElement>('entry-modal');
  const form = $<HTMLFormElement>('entry-form');
  const langInput = initLangInput(form.querySelector<HTMLElement>('[data-lang-widget="e-lang"]'));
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
    form.reset();
    errBox.hidden = true;
    probeStatus.textContent = '';
    probedScrapers = Array.isArray(entry?.scrapers) ? entry.scrapers : [];
    probedAddon = { addonId: entry?.addonId, version: entry?.version, types: entry?.types, resources: entry?.resources };
    $('entry-modal-title').textContent = entry ? `Edit ${entry.name}` : 'New Entry';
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
    setVal('e-admin-note', entry?.adminNote ?? '');
    langInput.setValues(Array.isArray(entry?.languages) ? entry.languages : ['multi']);
    syncReqCfg();
    modal.showModal();
  };

  const runProbe = async (btnId: string, urlId: string, reqCfg: boolean) => {
    const url = val(urlId);
    if (!url) {
      probeStatus.textContent = `Enter a ${reqCfg ? 'configuration' : 'manifest'} URL first.`;
      return;
    }
    const probeBtn = $<HTMLButtonElement>(btnId);
    probeBtn.disabled = true;
    probeBtn.classList.add('is-loading');
    probeStatus.textContent = reqCfg ? 'Checking setup page...' : 'Probing manifest...';
    const res = await apiPost('probe', { kind: val('e-kind'), url, requiresConfig: reqCfg });
    probeBtn.disabled = false;
    probeBtn.classList.remove('is-loading');
    if (reqCfg) {
      probeStatus.textContent = res.ok ? 'Reachable · setup page responded.' : `Probe failed: ${res.data?.result?.error ?? res.data?.error ?? 'Unreachable'}`;
      return;
    }
    if (!res.ok || !res.data?.result?.parsed) {
      probeStatus.textContent = `Probe failed: ${res.data?.result?.error ?? res.data?.error ?? 'Unreachable'}`;
      return;
    }
    const p = res.data.result.parsed;
    if (p.name && !val('e-name')) setVal('e-name', p.name);
    if (p.description && !val('e-desc')) setVal('e-desc', p.description);
    if (Array.isArray(p.scrapers)) {
      probedScrapers = p.scrapers;
      probeStatus.textContent = `Reachable · ${p.scrapers.length} scrapers`;
    } else {
      probedAddon = { addonId: p.addonId, version: p.version, types: p.types, resources: p.resources };
      probeStatus.textContent = `Reachable · ${p.addonId} v${p.version}`;
    }
  };

  $('e-probe-btn').onclick = () => void runProbe('e-probe-btn', 'e-manifest', false);
  $('e-probe-cfg-btn').onclick = () => void runProbe('e-probe-cfg-btn', 'e-configure', true);

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    errBox.hidden = true;
    const languages = langInput.getValues();
    if (!languages.length) {
      errBox.textContent = 'Select or add at least one language.';
      errBox.hidden = false;
      return;
    }
    const reqCfg = $<HTMLInputElement>('e-req-config').checked;
    const payload = {
      slug: val('e-slug'), kind: val('e-kind'), name: val('e-name'), author: val('e-author'),
      description: val('e-desc'), languages, requiresConfig: reqCfg,
      manifestUrl: reqCfg ? '' : val('e-manifest'), configureUrl: reqCfg ? val('e-configure') : '',
      configNote: reqCfg ? val('e-config-note') : '', openSource: $<HTMLInputElement>('e-oss').checked,
      repoUrl: val('e-repo'), license: val('e-license'), websiteUrl: val('e-website'), iconUrl: val('e-icon'),
      visibility: val('e-visibility'), adminNote: val('e-admin-note'),
      scrapers: probedScrapers, ...probedAddon,
    };
    const btn = $<HTMLButtonElement>('e-save-btn');
    btn.disabled = true;
    btn.classList.add('is-loading');
    const res = await apiPost('entry', payload);
    if (!res.ok) {
      btn.disabled = false;
      btn.classList.remove('is-loading');
      errBox.textContent = res.data?.error ?? 'Save failed.';
      errBox.hidden = false;
      return;
    }
    modal.close();
    location.reload();
  };

  return { openModal };
}
