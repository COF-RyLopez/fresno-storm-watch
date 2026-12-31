import type { LiveCamera } from "./contracts";
import type { Modules } from "./module-contracts";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (className) n.className = className;
  return n;
};
const PUBLISHERS = { caltrans: "Caltrans", alertcalifornia: "ALERTCalifornia | UC San Diego" };
const REFRESH = 60_000;
const clock = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit",
  ...(Date.now() - ms > 12 * 3600_000 ? { weekday: "short", month: "short", day: "numeric" } : {}) }).format(ms);

/** Caltrans answers with a white "Temporarily Unavailable" card, as a normal picture with a new time. Nearly all of it is pure white. */
function isPlaceholder(img: HTMLImageElement) {
  const canvas = el("canvas"), w = canvas.width = 32, h = canvas.height = 24, draw = canvas.getContext("2d", { willReadFrequently: true });
  if (!draw) return false;
  draw.drawImage(img, 0, 0, w, h);
  const { data } = draw.getImageData(0, 0, w, h);
  let white = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i]! > 248 && data[i + 1]! > 248 && data[i + 2]! > 248) white++;
  return white / (w * h) > 0.55;
}

/** Camera pictures for the open side panel. A picture loads only while it is on screen, then again about once a minute. */
export function createCameraPanel({ tools, select }: { tools: Promise<Modules["command-reference"]>; select: (id: string) => void }) {
  let shown: { key: string; node: HTMLElement; update: (cameras: LiveCamera[]) => void; stop: () => void } | null = null;

  function tile(cam: LiveCamera, titled: boolean) {
    const node = el("figure", undefined, "camera-tile"), open = el("button", undefined, "camera-picture"), img = el("img"), note = el("p");
    open.type = "button"; open.hidden = true;
    open.setAttribute("aria-label", `Enlarge the picture from ${cam.name}`); open.setAttribute("aria-pressed", "false");
    open.onclick = () => open.setAttribute("aria-pressed", String(node.classList.toggle("large")));
    img.alt = `${PUBLISHERS[cam.publisher]} camera, ${cam.name}. The time is printed on the picture.`;
    open.append(img);
    node.append(open);
    if (titled) {
      const name = el("button", undefined, "area-row");
      name.type = "button"; name.append(el("strong", cam.name)); name.onclick = () => select(cam.record);
      node.append(name);
    } else node.append(el("strong", cam.name));
    node.append(note);
    const say = (text: string, old = false) => { note.textContent = text; note.classList.toggle("old", old); };
    let timer: ReturnType<typeof setTimeout> | undefined, visible = false, loaded = 0, blobUrl = "", taken = 0, abort: AbortController | undefined;
    const sayStatus = () => say(cam.status, !cam.status.startsWith("Online"));
    const drop = () => { if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = ""; };
    const show = async (src: string) => { const next = new Image(); next.referrerPolicy = "no-referrer"; next.src = src; await next.decode(); return next; };

    async function load() {
      abort?.abort();
      const { signal } = abort = new AbortController();
      if (cam.publisher === "alertcalifornia") {
        // This server does not let a page read the picture's own time, so the status comes from the publisher's list.
        const next = await show(`${cam.imageUrl}?rqts=${Math.floor(Date.now() / 1000)}`);
        if (signal.aborted) return;
        img.src = next.src; open.hidden = false; sayStatus();
        return;
      }
      const r = await fetch(cam.imageUrl!, { credentials: "omit", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
      if (!r.ok || !r.headers.get("content-type")?.startsWith("image/")) throw Error(`Picture HTTP ${r.status}`);
      const url = URL.createObjectURL(await r.blob());
      try {
        const next = await show(url);
        if (signal.aborted) { URL.revokeObjectURL(url); return; }
        if (isPlaceholder(next)) { URL.revokeObjectURL(url); drop(); open.hidden = true; say("Caltrans says this camera is temporarily unavailable.", true); return; }
      } catch (error) { URL.revokeObjectURL(url); throw error; }
      drop(); blobUrl = url; img.src = url; open.hidden = false;
      const modified = Date.parse(r.headers.get("last-modified") || "");
      taken = Number.isFinite(modified) ? modified : 0;
      const old = !taken || Date.now() - taken > Math.max(600_000, cam.intervalMs * 3);
      say(!taken ? "Check the time on the picture" : old ? `Old picture, ${clock(taken)}` : clock(taken), old);
    }
    async function refresh() {
      clearTimeout(timer);
      if (!visible || !cam.usable || !cam.imageUrl) return;
      if (!document.hidden && Date.now() - loaded >= REFRESH - 1000) {
        loaded = Date.now();
        await load().catch(error => {
          if (error?.name === "AbortError") return;
          say(open.hidden ? "No picture right now." : `Could not update. ${taken ? `Picture from ${clock(taken)}` : "Check the time on the picture"}`, true);
        });
      }
      clearTimeout(timer);
      if (visible) timer = setTimeout(refresh, Math.max(REFRESH, cam.intervalMs));
    }

    let player: any;
    say(cam.usable ? "Loading…" : `${cam.status}.`, !cam.usable);
    if (cam.usable && cam.videoUrl) {
      const video = el("video"), play = el("button", "Play video", "text-button"), state = el("p");
      video.controls = true; video.playsInline = true; video.hidden = true; play.type = "button"; state.hidden = true;
      play.onclick = async () => {
        const { createCameraVideo } = await tools;
        player ??= createCameraVideo(video, (message: string, active: boolean) => {
          state.textContent = message; state.hidden = !active && message === "Video stopped"; play.textContent = active ? "Stop video" : "Play video";
          node.classList.toggle("large", active);
        });
        if (player.active) player.stop(); else void player.play(cam.videoUrl);
      };
      node.append(video, state, play);
    }
    if (cam.pageUrl) {
      const live = el("a", "Open on ALERTCalifornia");
      live.href = cam.pageUrl; live.target = "_blank"; live.rel = "noopener noreferrer";
      node.append(live);
    }
    return { node,
      /** The publisher's list came round again: a camera may have turned or gone offline. */
      update(status: string) { cam = { ...cam, status }; if (cam.publisher === "alertcalifornia" && !open.hidden) sayStatus(); },
      seen(on: boolean) { if (visible === on) return; visible = on; if (on) void refresh(); else clearTimeout(timer); },
      stop() { visible = false; clearTimeout(timer); abort?.abort(); player?.stop(); drop(); } };
  }

  const clear = () => { shown?.stop(); shown = null; };
  return {
    clear,
    /** The same pictures come back while the same place stays open, so a new gauge reading does not reload them. */
    section(place: string, cameras: LiveCamera[], titled: boolean) {
      if (!cameras.length) { clear(); return null; }
      const key = JSON.stringify([place, cameras.map(c => [c.id, c.imageUrl, c.videoUrl])]);
      if (shown?.key === key) { shown.update(cameras); return shown.node; }
      clear();
      const node = el("section", undefined, "area-rows"), grid = el("div", undefined, "camera-tiles");
      const tiles = new Map(cameras.map(cam => { const t = tile(cam, titled); return [t.node as Element, t] as const; }));
      grid.append(...tiles.keys());
      if (titled) node.append(el("h3", "Cameras"));
      node.append(grid, el("p", `Pictures: ${[...new Set(cameras.map(c => PUBLISHERS[c.publisher]))].join(", ")}`, "camera-credit"));
      const watch = new IntersectionObserver(entries => { for (const e of entries) tiles.get(e.target)?.seen(e.isIntersecting); });
      for (const t of tiles.keys()) watch.observe(t);
      shown = { key, node, update: next => { [...tiles.values()].forEach((t, i) => t.update(next[i]!.status)); }, stop: () => { watch.disconnect(); for (const t of tiles.values()) t.stop(); } };
      return node;
    },
  };
}
