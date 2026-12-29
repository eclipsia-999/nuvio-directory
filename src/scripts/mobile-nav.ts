export function initMobileNav(): void {
  const menuBtn = document.getElementById('mobile-menu-btn') as HTMLButtonElement | null;
  const panel = document.getElementById('mobile-nav');
  const backdrop = document.getElementById('mobile-nav-backdrop');
  const header = document.querySelector<HTMLElement>('header.site-header');
  if (!menuBtn || !panel || !backdrop) return;

  let isOpen = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const syncTop = () => {
    const rawBottom = header ? Math.round(header.getBoundingClientRect().bottom + 8) : 64;
    const clamped = Math.max(56, Math.min(rawBottom, Math.round(window.innerHeight * 0.45)));
    panel.style.setProperty('--mobile-menu-top', `${clamped}px`);
  };

  const close = (restoreFocus = false) => {
    if (!isOpen) return;
    isOpen = false;
    clearTimeout(closeTimer);
    panel.dataset.open = 'false';
    backdrop.dataset.open = 'false';
    menuBtn.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('nav-locked');
    closeTimer = setTimeout(() => {
      if (isOpen) return;
      panel.hidden = true;
      backdrop.hidden = true;
    }, 180);
    if (restoreFocus) menuBtn.focus({ preventScroll: true });
  };

  const open = () => {
    if (isOpen) return;
    isOpen = true;
    clearTimeout(closeTimer);
    syncTop();
    panel.hidden = false;
    backdrop.hidden = false;
    menuBtn.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('nav-locked');
    requestAnimationFrame(() => {
      if (!isOpen) return;
      panel.dataset.open = 'true';
      backdrop.dataset.open = 'true';
      panel.querySelector<HTMLAnchorElement>('a')?.focus({ preventScroll: true });
    });
  };

  menuBtn.addEventListener('click', () => (isOpen ? close(true) : open()));
  backdrop.addEventListener('click', () => close(true));
  panel.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => close(false)));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) close(true); });
  window.addEventListener('resize', () => { if (isOpen && window.innerWidth >= 640) close(false); else if (isOpen) syncTop(); }, { passive: true });
  window.addEventListener('pageshow', () => close(false));
}
