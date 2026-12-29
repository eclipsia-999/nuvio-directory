import type { ToastFn } from './admin-toast';
import { copyText } from './client';

type ApiPost = (action: string, body?: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: any }>;
type SetBusy = (btn: HTMLButtonElement | null | undefined, busy: boolean) => void;
type CloseDlg = (dlg: HTMLDialogElement | null) => void;

const toSlugs = (v: string) => v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

export function initDevelopersUi(apiPost: ApiPost, toast: ToastFn, setBusy: SetBusy, closeDialog: CloseDlg): void {
  const form = document.querySelector<HTMLFormElement>('#developer-form');
  if (!form) return;
  const secret = document.getElementById('developer-secret');
  const secretCode = document.getElementById('developer-secret-value');
  const copyBtn = document.getElementById('dev-secret-copy') as HTMLButtonElement | null;
  const doneBtn = secret?.querySelector<HTMLButtonElement>('[data-dev-done]') ?? null;
  const confirmDialog = document.getElementById('dev-confirm-dialog') as HTMLDialogElement | null;
  const confirmForm = document.getElementById('dev-confirm-form') as HTMLFormElement | null;
  const confirmTitle = document.getElementById('dev-confirm-title');
  const confirmDesc = document.getElementById('dev-confirm-desc');
  const confirmSubmit = document.getElementById('dev-confirm-submit') as HTMLButtonElement | null;

  let pendingOp: { id: number; op: 'reset' | 'delete'; name: string; slugs: string[] } | null = null;

  const showSecret = (username: string, password: string) => {
    if (!secret || !secretCode) return;
    secretCode.textContent = `${location.origin}/developer/ · ${username} · ${password}`;
    secret.hidden = false;
    secret.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  copyBtn?.addEventListener('click', async () => {
    const text = secretCode?.textContent?.trim() ?? '';
    if (!text) return;
    const ok = await copyText(text);
    toast(ok ? 'Credentials copied' : 'Copy failed', ok ? 'success' : 'error', 'dev-copy');
  });

  doneBtn?.addEventListener('click', () => location.reload());

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = document.getElementById('dev-create-btn') as HTMLButtonElement | null;
    if (btn?.getAttribute('aria-busy') === 'true') return;
    setBusy(btn, true);
    const values = new FormData(form);
    const res = await apiPost('developer-create', {
      username: String(values.get('username') ?? ''),
      slugs: toSlugs(String(values.get('slugs') ?? '')),
    });
    setBusy(btn, false);
    if (!res.ok) {
      toast(res.data?.error ?? 'Could not create account.', 'error', 'dev');
      return;
    }
    form.reset();
    showSecret(String(res.data.username), String(res.data.password));
    toast(`Created ${res.data.username}`, 'success', 'dev');
  });

  const runUpdate = async (
    id: number,
    op: string,
    name: string,
    slugs: string[],
    btn?: HTMLButtonElement | null,
  ) => {
    setBusy(btn, true);
    const res = await apiPost('developer-update', { id, op, slugs });
    setBusy(btn, false);
    if (!res.ok) {
      toast(res.data?.error ?? 'Update failed.', 'error', 'dev');
      return;
    }
    if (op === 'reset') {
      showSecret(name, String(res.data.password));
      toast(`Password reset for ${name}`, 'success', 'dev');
    } else if (op === 'slugs') {
      toast(`Saved entries for ${name}`, 'success', 'dev');
    } else {
      location.reload();
    }
  };

  document.querySelectorAll<HTMLButtonElement>('[data-dev-op]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const row = btn.closest<HTMLElement>('[data-dev-id]');
      const op = btn.dataset.devOp ?? '';
      const name = row?.dataset.devName ?? '';
      const id = Number(row?.dataset.devId ?? 0);
      if (!row || !id || !op) return;
      const input = row.querySelector<HTMLInputElement>('input');
      const slugs = toSlugs(input?.value ?? '');
      if ((op === 'delete' || op === 'reset') && confirmDialog && confirmTitle && confirmDesc && confirmSubmit) {
        pendingOp = { id, op, name, slugs };
        confirmTitle.textContent = op === 'delete' ? 'Delete Developer' : 'Reset Password';
        confirmDesc.textContent = op === 'delete'
          ? `Permanently delete ${name} and remove their pending link requests?`
          : `Reset the password for ${name}? Active sessions will be signed out immediately.`;
        confirmSubmit.textContent = op === 'delete' ? 'Delete' : 'Reset Password';
        confirmSubmit.className = op === 'delete'
          ? 'adm-btn adm-btn-danger h-10 sm:h-9'
          : 'adm-btn adm-btn-primary h-10 sm:h-9';
        confirmDialog.showModal();
        return;
      }
      if (btn.getAttribute('aria-busy') === 'true') return;
      void runUpdate(id, op, name, slugs, btn);
    });
  });

  confirmForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!pendingOp || confirmSubmit?.getAttribute('aria-busy') === 'true') return;
    const { id, op, name, slugs } = pendingOp;
    pendingOp = null;
    closeDialog(confirmDialog);
    await runUpdate(id, op, name, slugs, confirmSubmit);
  });
}
