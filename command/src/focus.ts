import type {Bounds} from './module-contracts';

interface FocusPlace { id?: string; kind: string; features: object[]; watershed?: string }
interface FocusContext { triggers?: object[]; gauges?: object[]; watershed?: object | null }

/** Retain selection intent while context loads; user camera input always takes precedence. */
export function createCommandFocus(bounds: (place: FocusPlace, context: FocusContext) => Bounds | null) {
  let pending = false;
  let target: string | undefined;
  const settled = new Set<string>();
  return {
    get pending() { return pending; },
    request(id?: string) { pending = true; target = id; },
    cancel(id = target) { pending = false; target = id; if (id) settled.add(id); },
    canCache(id: string) { return settled.has(id); },
    resolve(place: FocusPlace, context: FocusContext, contextLoading: boolean) {
      if (!pending || target && place.id && target !== place.id) return undefined;
      target = place.id;
      if (place.kind === 'river' && place.watershed && !context.watershed && contextLoading) {
        if (target) settled.delete(target);
        return undefined;
      }
      pending = false;
      if (target) settled.add(target);
      return bounds(place, context);
    },
  };
}

/** Tab/reading keys do not cancel a pending geographic fit. */
export function isMapNavigationKey(key: string) {
  return ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','+','-','='].includes(key);
}

/** Keyboard activation generates a zero-detail click; pointer clicks were handled before selection. */
export function bindFocusInput({map, window: globalTarget, cancel, globalArrows}: {
  map: EventTarget; window: EventTarget; cancel(): void; globalArrows(): boolean;
}) {
  const mapKey = (event: Event) => { if (isMapNavigationKey((event as KeyboardEvent).key)) cancel(); };
  const globalKey = (event: Event) => {
    if (globalArrows() && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes((event as KeyboardEvent).key)) cancel();
  };
  const keyboardClick = (event: Event) => { if ((event as MouseEvent).detail === 0) cancel(); };
  for (const name of ['pointerdown','wheel']) map.addEventListener(name, cancel, {capture:true,passive:true});
  map.addEventListener('click', keyboardClick, true);
  map.addEventListener('keydown', mapKey, true);
  globalTarget.addEventListener('keydown', globalKey, true);
  return () => {
    for (const name of ['pointerdown','wheel']) map.removeEventListener(name, cancel, true);
    map.removeEventListener('click', keyboardClick, true);
    map.removeEventListener('keydown', mapKey, true);
    globalTarget.removeEventListener('keydown', globalKey, true);
  };
}

