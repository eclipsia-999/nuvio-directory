type ApiPost = (action: string, body?: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: any }>;
type SetBusy = (btn: HTMLButtonElement | null | undefined, busy: boolean) => void;
type Toast = (msg: string, isErr?: boolean) => void;

export function initOpsUi(portal: string, apiPost: ApiPost, setBusy: SetBusy, toast: Toast): void {
  const doc = document;
  const fVal = (f: HTMLFormElement, n: string) => ((f.elements.namedItem(n) as HTMLInputElement | null)?.value ?? '').trim();
  const fChk = (f: HTMLFormElement, n: string) => Boolean((f.elements.namedItem(n) as HTMLInputElement | null)?.checked);

  const syncBtn = doc.getElementById('sync-all-btn') as HTMLButtonElement | null;
  if (syncBtn) {
    syncBtn.onclick = async () => {
      const out = doc.getElementById('sync-result')!;
      setBusy(syncBtn, true);
      syncBtn.textContent = 'Syncing...';
      const res = await apiPost('sync-all');
      const s = res.data?.summary;
      out.textContent = res.ok && s
        ? `Sync finished: ${s.verified} verified, ${s.stale} stale, ${s.offline} offline (${s.total} total).`
        : res.data.error;
      out.hidden = false;
      toast(res.ok && s ? 'Sync complete' : 'Sync failed', !(res.ok && s));
      setBusy(syncBtn, false);
      syncBtn.textContent = 'Sync All';
    };
  }

  const annForm = doc.getElementById('announcement-form') as HTMLFormElement | null;
  if (annForm) {
    const pv = doc.getElementById('ann-preview');
    const syncPv = () => {
      if (!pv) return;
      const tone = fVal(annForm, 'tone') || 'info';
      pv.className = `banner-bar rounded-lg border border-[var(--adm-border)] px-3.5 py-2 text-center${tone === 'update' ? ' banner-update' : tone === 'warning' ? ' banner-warning' : ''}`;
      pv.textContent = fVal(annForm, 'message') || 'Banner preview appears here as you type.';
    };
    annForm.addEventListener('input', syncPv);
    annForm.onreset = () => requestAnimationFrame(() => {
      (annForm.elements.namedItem('id') as HTMLInputElement).value = '';
      syncPv();
    });
    annForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = annForm.querySelector<HTMLButtonElement>('button[type="submit"]');
      setBusy(btn, true);
      const id = fVal(annForm, 'id');
      const res = await apiPost('announcement-save', {
        id: id ? Number(id) : undefined,
        message: fVal(annForm, 'message'),
        tone: fVal(annForm, 'tone'),
        linkLabel: fVal(annForm, 'linkLabel'),
        linkUrl: fVal(annForm, 'linkUrl'),
        active: fChk(annForm, 'active'),
        dismissible: fChk(annForm, 'dismissible'),
      });
      if (res.ok) { toast('Announcement saved'); location.reload(); }
      else { toast(res.data.error, true); setBusy(btn, false); }
    };
    doc.querySelectorAll<HTMLButtonElement>('[data-ann-edit]').forEach((b) => {
      b.onclick = () => {
        const a = JSON.parse(b.dataset.annEdit ?? '{}');
        (['id', 'message', 'tone', 'linkLabel', 'linkUrl'] as const).forEach((k) => {
          (annForm.elements.namedItem(k) as HTMLInputElement).value = a[k] != null ? String(a[k]) : '';
        });
        (annForm.elements.namedItem('active') as HTMLInputElement).checked = Boolean(a.active);
        (annForm.elements.namedItem('dismissible') as HTMLInputElement).checked = Boolean(a.dismissible);
        syncPv();
        annForm.scrollIntoView({ behavior: 'smooth' });
      };
    });
    doc.querySelectorAll<HTMLButtonElement>('[data-ann-toggle]').forEach((b) => {
      b.onclick = async () => {
        setBusy(b, true);
        const r = await apiPost('announcement-save', JSON.parse(b.dataset.annToggle ?? '{}'));
        if (r.ok) location.reload();
        else { toast(r.data.error, true); setBusy(b, false); }
      };
    });
    doc.querySelectorAll<HTMLButtonElement>('[data-ann-delete]').forEach((b) => {
      b.onclick = async () => {
        setBusy(b, true);
        const r = await apiPost('announcement-delete', { id: Number(b.dataset.annDelete) });
        if (r.ok) location.reload();
        else { toast(r.data.error, true); setBusy(b, false); }
      };
    });
  }

  const settingsForm = doc.getElementById('settings-form') as HTMLFormElement | null;
  if (settingsForm) {
    settingsForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = settingsForm.querySelector<HTMLButtonElement>('button[type="submit"]');
      setBusy(btn, true);
      const res = await apiPost('settings-save', {
        submissions_open: fChk(settingsForm, 'submissions_open'),
        discord_url: fVal(settingsForm, 'discord_url'),
        website_url: fVal(settingsForm, 'website_url'),
        play_store_url: fVal(settingsForm, 'play_store_url'),
        github_releases_url: fVal(settingsForm, 'github_releases_url'),
        github_tv_releases_url: fVal(settingsForm, 'github_tv_releases_url'),
      });
      toast(res.ok ? 'Settings saved' : res.data.error, !res.ok);
      setBusy(btn, false);
    };
  }

  const testHookBtn = doc.getElementById('test-webhook-btn') as HTMLButtonElement | null;
  if (testHookBtn) {
    testHookBtn.onclick = async () => {
      const label = testHookBtn.textContent ?? 'Test Webhook';
      setBusy(testHookBtn, true);
      testHookBtn.textContent = 'Testing...';
      const res = await apiPost('test-webhook');
      toast(res.data?.message || res.data?.error || (res.ok ? 'Webhook connected' : 'Webhook test failed'), !res.ok);
      setBusy(testHookBtn, false);
      testHookBtn.textContent = label;
    };
  }

  doc.getElementById('revoke-sessions-btn')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget as HTMLButtonElement;
    setBusy(btn, true);
    const res = await apiPost('revoke-sessions');
    if (res.ok) location.href = `/${portal}/`;
    else { toast(res.data.error, true); setBusy(btn, false); }
  });
}
