import { initEntriesUi } from './admin-entries';
import { initOpsUi } from './admin-ops';

const doc = document;
const portal = doc.body.dataset.adminPortal ?? '';
const toastEl = doc.getElementById('admin-toast');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const toast = (msg: string, isErr = false) => {
  if (!toastEl) return;
  clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.classList.toggle('text-[var(--adm-off)]', isErr);
  toastEl.hidden = false;
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3200);
};

const apiPost = async (action: string, body: Record<string, unknown> = {}) => {
  try {
    const res = await fetch(`/${portal}/api/${action}`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && !data.error) data.error = `Request failed (HTTP ${res.status}).`;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: 'Network error. Please try again.' } };
  }
};

const setBusy = (btn: HTMLButtonElement | null | undefined, busy: boolean) => {
  if (!btn) return;
  btn.disabled = busy;
  btn.classList.toggle('is-loading', busy);
};

const hideImg = (el: EventTarget | null) => {
  if (!(el instanceof HTMLImageElement) || !('imgFallback' in el.dataset)) return;
  el.hidden = true;
  el.nextElementSibling?.removeAttribute('hidden');
};
doc.addEventListener('error', (e) => hideImg(e.target), true);
for (const i of doc.images) if (i.complete && i.naturalWidth < 2) hideImg(i);

if (!('closedBy' in HTMLDialogElement.prototype)) {
  doc.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]').forEach((dialog) => {
    dialog.addEventListener('click', (ev) => {
      if (ev.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      const inside = r.top <= ev.clientY && ev.clientY <= r.bottom && r.left <= ev.clientX && ev.clientX <= r.right;
      if (!inside) dialog.close();
    });
  });
}

const toggleTheme = () => {
  const next = doc.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('nuvio-theme', next); } catch {}
  doc.documentElement.dataset.theme = next;
};
doc.getElementById('theme-toggle')?.addEventListener('click', toggleTheme);
doc.querySelectorAll('[data-theme-btn]').forEach((el) => el.addEventListener('click', toggleTheme));

const drawer = doc.getElementById('admin-drawer') as HTMLDialogElement | null;
const drawerOpen = doc.getElementById('admin-drawer-open');
if (drawer && drawerOpen) {
  drawerOpen.onclick = () => { drawer.showModal(); drawerOpen.setAttribute('aria-expanded', 'true'); };
  doc.getElementById('admin-drawer-close')?.addEventListener('click', () => drawer.close());
  drawer.addEventListener('close', () => drawerOpen.setAttribute('aria-expanded', 'false'));
}
doc.querySelectorAll<HTMLButtonElement>('[data-close-dialog]').forEach((btn) => {
  btn.onclick = () => (doc.getElementById(btn.dataset.closeDialog!) as HTMLDialogElement | null)?.close();
});
doc.querySelectorAll<HTMLButtonElement>('[data-admin-logout]').forEach((btn) => {
  btn.onclick = async () => {
    setBusy(btn, true);
    const res = await apiPost('logout');
    if (res.ok || res.status === 401) location.href = `/${portal}/`;
    else { toast(res.data.error, true); setBusy(btn, false); }
  };
});

const loginForm = doc.getElementById('admin-login-form') as HTMLFormElement | null;
if (loginForm) {
  const tokenInput = doc.getElementById('admin-token-input') as HTMLInputElement;
  const toggleBtn = doc.getElementById('toggle-token-btn') as HTMLButtonElement;
  const errBox = doc.getElementById('login-error')!;
  const submitBtn = doc.getElementById('login-submit') as HTMLButtonElement;
  toggleBtn.onclick = () => {
    const show = tokenInput.type === 'password';
    tokenInput.type = show ? 'text' : 'password';
    toggleBtn.textContent = show ? 'Hide' : 'Show';
    toggleBtn.setAttribute('aria-pressed', String(show));
    toggleBtn.setAttribute('aria-label', show ? 'Hide token' : 'Show token');
  };
  loginForm.onsubmit = async (ev) => {
    ev.preventDefault();
    errBox.hidden = true;
    const token = tokenInput.value.trim();
    if (!token) { errBox.textContent = 'Enter your access token.'; errBox.hidden = false; tokenInput.focus(); return; }
    setBusy(submitBtn, true);
    submitBtn.textContent = 'Signing in...';
    const res = await apiPost('login', { token });
    if (res.ok) { window.location.assign(`/${loginForm.dataset.portal || portal}/`); return; }
    errBox.textContent = res.data?.error || 'Sign in failed. Please try again.';
    errBox.hidden = false;
    setBusy(submitBtn, false);
    submitBtn.textContent = 'Sign In';
    tokenInput.focus();
  };
}

initEntriesUi(apiPost, toast);
initOpsUi(portal, apiPost, setBusy, toast);

const rejectDialog = doc.getElementById('reject-dialog') as HTMLDialogElement | null;
let rejectId = 0;
doc.querySelectorAll<HTMLButtonElement>('[data-sub-probe]').forEach((btn) => {
  btn.onclick = async () => {
    setBusy(btn, true);
    const msg = btn.closest('article')?.querySelector('[data-probe-msg]');
    if (msg) msg.textContent = 'Probing...';
    const res = await apiPost('probe', { kind: btn.dataset.kind, url: btn.dataset.url, requiresConfig: btn.dataset.cfg === 'true' });
    setBusy(btn, false);
    if (!msg) return;
    const p = res.data?.result?.parsed;
    msg.textContent = res.ok
      ? (p?.scrapers ? `OK · ${p.scrapers.length} scrapers` : p?.addonId ? `OK · ${p.addonId} v${p.version}` : 'Reachable')
      : `Failed: ${res.data?.result?.error ?? res.data.error}`;
  };
});
doc.querySelectorAll<HTMLButtonElement>('[data-sub-review]').forEach((btn) => {
  btn.onclick = async () => {
    const decision = btn.dataset.subReview!;
    const id = Number(btn.dataset.id);
    const reviewNote = btn.closest('article')?.querySelector<HTMLInputElement>('[data-sub-note]')?.value.trim() ?? '';
    if (decision === 'reject' && rejectDialog) {
      rejectId = id;
      (doc.getElementById('reject-note') as HTMLTextAreaElement).value = reviewNote;
      rejectDialog.showModal();
      return;
    }
    setBusy(btn, true);
    const res = await apiPost('submission-review', { id, decision, ...(reviewNote ? { reviewNote } : {}) });
    if (res.ok) location.reload();
    else { toast(res.data.error, true); setBusy(btn, false); }
  };
});
const rejectForm = doc.getElementById('reject-form') as HTMLFormElement | null;
if (rejectForm && rejectDialog) {
  rejectForm.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = rejectForm.querySelector<HTMLButtonElement>('button[type="submit"]');
    setBusy(btn, true);
    const reviewNote = (doc.getElementById('reject-note') as HTMLTextAreaElement).value.trim();
    const res = await apiPost('submission-review', { id: rejectId, decision: 'reject', reviewNote });
    if (res.ok) { rejectDialog.close(); location.reload(); }
    else { setBusy(btn, false); toast(res.data.error, true); }
  };
}
