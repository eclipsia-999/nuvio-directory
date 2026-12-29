export type ToastTone = 'info' | 'success' | 'error' | 'warning';

export type ToastFn = (msg: string, toneOrErr?: ToastTone | boolean, key?: string) => void;

const MAX_TOASTS = 3;
const ICON_PATHS: Record<ToastTone, string> = {
  success: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.4 2.4 4.6-5"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>',
  warning: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
};

function makeIcon(tone: ToastTone): SVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICON_PATHS[tone];
  return svg;
}

export function createToastHost(hostId = 'admin-toast-host'): ToastFn {
  const host = document.getElementById(hostId);
  const byKey = new Map<string, HTMLElement>();

  const dismiss = (el: HTMLElement, key?: string) => {
    if (el.dataset.state === 'closing') return;
    el.dataset.state = 'closing';
    if (key && byKey.get(key) === el) byKey.delete(key);
    const remove = () => el.remove();
    el.addEventListener('transitionend', remove, { once: true });
    setTimeout(remove, 260);
  };

  return (msg, toneOrErr = 'info', key) => {
    if (!host) return;
    const tone: ToastTone = typeof toneOrErr === 'boolean' ? (toneOrErr ? 'error' : 'success') : toneOrErr;
    const dedupeKey = key ?? `msg:${tone}:${msg}`;
    if (byKey.has(dedupeKey)) {
      byKey.get(dedupeKey)!.remove();
      byKey.delete(dedupeKey);
    }
    while (host.children.length >= MAX_TOASTS) {
      host.firstElementChild?.remove();
    }

    const item = document.createElement('div');
    item.className = 'adm-toast-item';
    item.dataset.tone = tone;
    item.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    item.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite');

    const icon = document.createElement('span');
    icon.className = 'adm-toast-icon';
    icon.append(makeIcon(tone));

    const text = document.createElement('span');
    text.className = 'min-w-0 flex-1 break-words';
    text.textContent = msg;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'adm-toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '×';
    closeBtn.onclick = (ev) => { ev.stopPropagation(); dismiss(item, dedupeKey); };
    item.onclick = () => dismiss(item, dedupeKey);

    item.append(icon, text, closeBtn);
    host.append(item);
    byKey.set(dedupeKey, item);

    const ttl = tone === 'error' || tone === 'warning' ? 5500 : 3200;
    let timer = setTimeout(() => dismiss(item, dedupeKey), ttl);
    const pause = () => clearTimeout(timer);
    const resume = () => {
      clearTimeout(timer);
      timer = setTimeout(() => dismiss(item, dedupeKey), 1800);
    };
    item.addEventListener('pointerenter', pause);
    item.addEventListener('pointerleave', resume);
    item.addEventListener('focusin', pause);
    item.addEventListener('focusout', resume);

    requestAnimationFrame(() => { item.dataset.state = 'open'; });
  };
}
