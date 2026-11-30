import type {Bounds} from './module-contracts';

interface FocusPlace { kind: string; features: object[]; watershed?: string }
interface FocusContext { triggers?: object[]; gauges?: object[]; watershed?: object | null }

/** Retain selection intent while context loads; user camera input always takes precedence. */
export function createCommandFocus(bounds: (place: FocusPlace, context: FocusContext) => Bounds | null) {
  let pending = false;
  return {
    get pending() { return pending; },
    request() { pending = true; },
    cancel() { pending = false; },
    resolve(place: FocusPlace, context: FocusContext, contextLoading: boolean) {
      if (!pending || place.kind === 'river' && place.watershed && !context.watershed && contextLoading)
        return undefined;
      pending = false;
      return bounds(place, context);
    },
  };
}

/** Tab/reading keys do not cancel a pending geographic fit. */
export function isMapNavigationKey(key: string) {
  return ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','+','-','='].includes(key);
}

