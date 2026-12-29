export { checkPublicHttpsUrl as checkHttpsUrl } from '../lib/url';

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const previousFocus = document.activeElement as HTMLElement | null;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.readOnly = true;
    textarea.className = 'sr-only';
    document.body.append(textarea);
    textarea.select();
    try {
      const legacy = (document as unknown as Record<string, ((cmd: string) => boolean) | undefined>).execCommand;
      return legacy ? Boolean(legacy.call(document, 'copy')) : false;
    } catch {
      return false;
    } finally {
      textarea.remove();
      previousFocus?.focus({ preventScroll: true });
    }
  }
}
