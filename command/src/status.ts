interface StatusOptions {
  get?: (id: string) => HTMLElement;
  activeElement?: () => Element | null;
  focusFallback?: () => HTMLElement | null;
  resize(): void;
}

/** Persistent, dismissible feedback in the shell footer, never over map evidence. */
export function createCommandStatus({get = id => document.getElementById(id)!, resize,
  activeElement = () => globalThis.document?.activeElement ?? null,
  focusFallback = () => globalThis.document?.querySelector<HTMLElement>('button[data-view][aria-current="page"]') ?? null,
}: StatusOptions) {
  const region = get('save-message'), text = get('save-message-text');
  let captureId: string | undefined;
  let returnFocus: HTMLElement | null = null;
  function eligible(node: Element | null): node is HTMLElement {
    return !!node && node !== globalThis.document?.body && node !== globalThis.document?.documentElement &&
      'focus' in node && node.isConnected && !node.hasAttribute('disabled') &&
      !node.closest('[hidden],[inert],[aria-hidden="true"]') && node.getClientRects().length > 0;
  }
  function clear() {
    const wasVisible = !region.hidden;
    captureId = undefined;
    region.hidden = true;
    text.textContent = '';
    returnFocus = null;
    if (wasVisible) resize();
  }
  get('save-message-close').onclick = () => {
    const target = eligible(returnFocus) ? returnFocus : focusFallback();
    clear();
    if (eligible(target)) target.focus({preventScroll:true});
  };
  return {
    show(message: string, relatedCapture?: string) {
      const active = activeElement();
      if (active && !region.contains(active)) returnFocus = eligible(active) ? active : null;
      captureId = relatedCapture;
      text.textContent = message;
      region.hidden = false;
      resize();
    },
    clear,
    reconcileCaptures(captures: ReadonlyArray<{id: string}>) {
      if (captureId && !captures.some(capture => capture.id === captureId)) clear();
    },
  };
}
