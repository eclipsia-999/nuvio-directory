import { MAX_LANGUAGES, normalizeLanguage } from '../lib/languages';

export interface LangInputController {
  getValues: () => string[];
  getLabels: () => string[];
  setValues: (raws: string[]) => void;
  clearError: () => void;
}

export function initLangInput(
  root: HTMLElement | null,
  onChange?: () => void,
): LangInputController {
  const empty: LangInputController = {
    getValues: () => [],
    getLabels: () => [],
    setValues: () => {},
    clearError: () => {},
  };
  if (!root) return empty;

  const isPublic = root.dataset.langWidget === 'languages';
  const presetChecks = [...root.querySelectorAll<HTMLInputElement>('[data-lang-presets] input[type="checkbox"]')];
  const customList = root.querySelector<HTMLElement>('[data-lang-custom-list]');
  const input = root.querySelector<HTMLInputElement>('[data-lang-custom-input]');
  const addBtn = root.querySelector<HTMLButtonElement>('[data-lang-add-btn]');
  const errorEl = root.querySelector<HTMLElement>('[data-lang-error]');
  const max = Number(root.dataset.maxLangs || MAX_LANGUAGES);
  const byLabel = new Map<string, HTMLInputElement>();
  const byValue = new Map<string, HTMLInputElement>();
  for (const cb of presetChecks) {
    byValue.set(cb.value.toLowerCase(), cb);
    if (cb.dataset.label) byLabel.set(cb.dataset.label.toLowerCase(), cb);
  }

  let customLangs: string[] = [];

  const clearError = () => {
    if (!errorEl) return;
    errorEl.textContent = '';
    errorEl.hidden = true;
    input?.removeAttribute('aria-invalid');
  };

  const showError = (msg: string) => {
    if (!errorEl) return;
    errorEl.textContent = msg;
    errorEl.hidden = false;
    input?.setAttribute('aria-invalid', 'true');
  };

  const totalCount = () => presetChecks.filter((cb) => cb.checked).length + customLangs.length;

  const renderCustom = () => {
    if (!customList) return;
    customList.replaceChildren();
    for (const label of customLangs) {
      const chip = document.createElement('span');
      chip.className = isPublic
        ? 'inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[var(--cta-bg)] bg-[var(--cta-bg)] pl-3.5 pr-1 text-[12.5px] font-medium text-[var(--cta-text)] sm:min-h-[32px]'
        : 'inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[var(--cta-bg)] bg-[var(--cta-bg)] pl-2.5 pr-1 text-[11.5px] font-medium text-[var(--cta-text)] sm:min-h-[28px]';
      const txt = document.createElement('span');
      txt.textContent = label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-label', `Remove ${label}`);
      btn.className = 'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[15px] leading-none opacity-85 transition-opacity hover:opacity-100 sm:h-6 sm:w-6';
      btn.textContent = '×';
      btn.onclick = () => {
        customLangs = customLangs.filter((item) => item.toLowerCase() !== label.toLowerCase());
        renderCustom();
        clearError();
        onChange?.();
      };
      chip.append(txt, btn);
      customList.append(chip);
    }
  };

  const addFromInput = () => {
    if (!input) return;
    const raw = input.value.trim();
    if (!raw) {
      clearError();
      return;
    }
    const normalized = normalizeLanguage(raw);
    if (!normalized) {
      showError('Use 2-32 letters (e.g. Malayalam or Portuguese (PT)).');
      return;
    }
    const presetCb = byLabel.get(normalized.toLowerCase()) ?? byValue.get(raw.toLowerCase());
    if (presetCb) {
      if (!presetCb.checked && totalCount() >= max) {
        showError(`You can add up to ${max} languages per entry.`);
        return;
      }
      presetCb.checked = true;
      input.value = '';
      clearError();
      onChange?.();
      return;
    }
    if (customLangs.some((c) => c.toLowerCase() === normalized.toLowerCase())) {
      input.value = '';
      showError(`"${normalized}" is already added.`);
      return;
    }
    if (totalCount() >= max) {
      showError(`You can add up to ${max} languages per entry.`);
      return;
    }
    customLangs.push(normalized);
    input.value = '';
    renderCustom();
    clearError();
    onChange?.();
  };

  addBtn?.addEventListener('click', addFromInput);
  input?.addEventListener('input', () => { if (errorEl && !errorEl.hidden) clearError(); });
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      addFromInput();
    }
  });

  for (const cb of presetChecks) {
    cb.addEventListener('change', () => {
      if (cb.checked && totalCount() > max) {
        cb.checked = false;
        showError(`You can add up to ${max} languages per entry.`);
        return;
      }
      clearError();
    });
  }

  return {
    getValues: () => [
      ...presetChecks.filter((cb) => cb.checked).map((cb) => cb.value),
      ...customLangs,
    ],
    getLabels: () => [
      ...presetChecks.filter((cb) => cb.checked).map((cb) => cb.dataset.label || cb.value),
      ...customLangs,
    ],
    setValues: (raws: string[]) => {
      presetChecks.forEach((cb) => { cb.checked = false; });
      customLangs = [];
      const seenCustom = new Set<string>();
      for (const raw of raws) {
        const direct = byValue.get(raw.trim().toLowerCase());
        if (direct) {
          direct.checked = true;
          continue;
        }
        const normalized = normalizeLanguage(raw);
        if (!normalized) continue;
        const matched = byLabel.get(normalized.toLowerCase());
        if (matched) {
          matched.checked = true;
          continue;
        }
        const key = normalized.toLowerCase();
        if (!seenCustom.has(key) && totalCount() < max) {
          seenCustom.add(key);
          customLangs.push(normalized);
        }
      }
      if (input) input.value = '';
      renderCustom();
      clearError();
    },
    clearError,
  };
}
