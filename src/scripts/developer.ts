import { initLangInput } from './lang-input';

const post = async (action: string, body: Record<string, unknown>) => {
  try {
    const res = await fetch(`/api/developer/${action}`, {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return await res.json().catch(() => ({ ok: false, error: `Request failed (HTTP ${res.status}).` }));
  } catch {
    return { ok: false, error: 'Network error. Please try again.' };
  }
};

const onSubmit = (form: HTMLFormElement, run: (values: Record<string, string>) => Promise<string>) => {
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector<HTMLButtonElement>('button:not([type="button"])');
    const msg = form.querySelector<HTMLElement>('[data-msg]');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    const isPrimary = btn.className.includes('bg-[var(--cta-bg)]');
    if (isPrimary) btn.classList.add('is-loading');
    if (msg) msg.textContent = 'Working…';
    const out = await run(Object.fromEntries(new FormData(form)) as Record<string, string>);
    if (msg) msg.textContent = out;
    if (isPrimary) btn.classList.remove('is-loading');
    btn.disabled = false;
  });
};

const login = document.querySelector<HTMLFormElement>('#dev-login');
if (login) {
  onSubmit(login, async (v) => {
    const data = await post('login', v);
    if (data.ok) location.reload();
    return data.ok ? 'Signed in.' : (data.error || 'Sign in failed.');
  });
}

document.querySelectorAll<HTMLFormElement>('[data-dev-entry]').forEach((form) => {
  const langs = initLangInput(form.querySelector<HTMLElement>('[data-lang-widget="languages"]'));
  try {
    langs.setValues(JSON.parse(form.dataset.langs ?? '[]'));
  } catch {
    langs.setValues([]);
  }
  onSubmit(form, async (v) => {
    const data = await post('save', { ...v, languages: langs.getValues(), slug: form.dataset.devEntry });
    if (!data.ok) return data.error || 'Save failed.';
    return data.review ? 'Saved. Link changes were sent for review.' : 'Saved.';
  });
});

const password = document.querySelector<HTMLFormElement>('#dev-password');
if (password) {
  onSubmit(password, async (v) => {
    const data = await post('password', v);
    if (data.ok) password.reset();
    return data.ok ? 'Password updated.' : (data.error || 'Update failed.');
  });
}

document.querySelector('#dev-logout')?.addEventListener('click', async () => {
  await post('logout', {});
  location.reload();
});
