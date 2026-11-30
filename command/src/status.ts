interface StatusOptions {
  get?: (id: string) => HTMLElement;
  resize(): void;
}

/** Persistent, dismissible feedback in the shell footer, never over map evidence. */
export function createCommandStatus({get = id => document.getElementById(id)!, resize}: StatusOptions) {
  const region = get('save-message'), text = get('save-message-text');
  let captureId: string | undefined;
  function clear() {
    const wasVisible = !region.hidden;
    captureId = undefined;
    region.hidden = true;
    text.textContent = '';
    if (wasVisible) resize();
  }
  get('save-message-close').onclick = clear;
  return {
    show(message: string, relatedCapture?: string) {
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
