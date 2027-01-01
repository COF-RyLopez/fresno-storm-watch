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

/** Camera pictures for the open side panel. A picture loads only while it is on screen, then again about once a minute.
 *  A tap acts on the picture itself: one with live video plays right there, any other grows where it is. One is large at a time. */
export function createCameraPanel({ tools, select }: { tools: Promise<Modules["command-reference"]>; select: (id: string) => void }) {
  let shown: { key: string; node: HTMLElement; update: (cameras: LiveCamera[]) => void; stop: () => void } | null = null;

  let large: { shrink: () => void } | null = null;

  /** `row` is the tile's own row in the two-column grid: a large one keeps it, so it grows where it was tapped and its neighbor moves down. */
  function tile(cam: LiveCamera, titled: boolean, row: number) {
    const node = el("figure", undefined, "camera-tile"), stage = el("div", undefined, "camera-stage"), open = el("button", undefined, "camera-picture"), img = el("img"), note = el("p");
    let player: any;
    const films = !!(cam.usable && cam.videoUrl);
    open.type = "button"; open.hidden = !films; img.hidden = true;
    open.setAttribute("aria-label", films ? `Play live video from ${cam.name}` : `Enlarge the picture from ${cam.name}`);
    const grow = (on: boolean) => { node.classList.toggle("large", on); node.style.gridRow = on ? String(row) : ""; if (!films) open.setAttribute("aria-pressed", String(on)); };
    let end = () => {};
    const self = { shrink: () => { end(); grow(false); if (large === self) large = null; } };
    const enlarge = () => { if (large !== self) large?.shrink(); large = self; grow(true); requestAnimationFrame(() => node.scrollIntoView({ block: "nearest" })); };
    if (!films) { open.setAttribute("aria-pressed", "false"); open.onclick = () => { if (large === self) self.shrink(); else enlarge(); }; }
    img.alt = `${PUBLISHERS[cam.publisher]} camera, ${cam.name}. The time is printed on the picture.`;
    open.append(img);
    stage.append(open);
    // Its room is kept while it loads, so nothing moves under a finger.
    stage.classList.toggle("waiting", !films && cam.usable && !!cam.imageUrl);
    node.append(stage);
    if (titled) {
      const name = el("button", undefined, "area-row");
      name.type = "button"; name.append(el("strong", cam.name)); name.onclick = () => select(cam.record);
      node.append(name);
    } else node.append(el("strong", cam.name));
    node.append(note);
    const say = (text: string, old = false) => { note.textContent = text; note.classList.toggle("old", old); };
    let timer: ReturnType<typeof setTimeout> | undefined, visible = false, loaded = 0, blobUrl = "", taken = 0, abort: AbortController | undefined;
    const arrived = () => stage.classList.remove("waiting");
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
        img.src = next.src; img.hidden = open.hidden = false; sayStatus();
        return;
      }
      const r = await fetch(cam.imageUrl!, { credentials: "omit", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
      if (!r.ok || !r.headers.get("content-type")?.startsWith("image/")) throw Error(`Picture HTTP ${r.status}`);
      const url = URL.createObjectURL(await r.blob());
      try {
        const next = await show(url);
        if (signal.aborted) { URL.revokeObjectURL(url); return; }
        if (isPlaceholder(next)) { URL.revokeObjectURL(url); drop(); img.hidden = true; open.hidden = true; say("Caltrans says this camera is temporarily unavailable.", true); return; }
      } catch (error) { URL.revokeObjectURL(url); throw error; }
      drop(); blobUrl = url; img.src = url; img.hidden = open.hidden = false;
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
        await load().then(arrived, error => {
          if (error?.name === "AbortError") return;
          arrived();
          say(img.hidden ? "No picture right now." : `Could not update. ${taken ? `Picture from ${clock(taken)}` : "Check the time on the picture"}`, true);
        });
      }
      clearTimeout(timer);
      if (visible) timer = setTimeout(refresh, Math.max(REFRESH, cam.intervalMs));
    }

    say(cam.usable ? "Loading…" : `${cam.status}.`, !cam.usable);
    if (films) {
      const video = el("video"), stop = el("button", "Stop video", "text-button"), state = el("p");
      // The still stays behind the video until its first frame, so the picture never turns into an empty black box.
      video.controls = true; video.playsInline = true; video.hidden = true; video.setAttribute("aria-label", `Live video, ${cam.name}`);
      video.addEventListener("playing", () => node.classList.add("playing"));
      open.append(el("span", undefined, "camera-play"));
      stop.type = "button"; stop.hidden = true; state.hidden = true; state.setAttribute("role", "status");
      const report = (message: string, active: boolean) => {
        const held = active ? document.activeElement === open : document.activeElement === stop;
        state.textContent = message; state.hidden = !message; stop.hidden = !active; open.inert = active;
        // The picture's time is not the video's time.
        note.hidden = active;
        if (!active) { node.classList.remove("playing"); grow(false); if (large === self) large = null; }
        if (held) (active ? stop : open).focus({ preventScroll: true });
      };
      open.onclick = async () => {
        enlarge(); report("Starting the live video…", true);
        const { createCameraVideo } = await tools.catch(() => ({ createCameraVideo: null }));
        if (large !== self) return;
        if (!createCameraVideo) { report("The video could not start. Tap the picture to try again.", false); return; }
        player ??= createCameraVideo(video, report);
        if (!img.hidden) video.poster = img.src;
        void player.play(cam.videoUrl);
      };
      end = () => { if (player?.active) player.stop(); else report("", false); };
      stop.onclick = () => end();
      stage.append(video); node.append(state, stop);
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

  const clear = () => { shown?.stop(); shown = null; large = null; };
  return {
    clear,
    /** The same pictures come back while the same place stays open, so a new gauge reading does not reload them. */
    section(place: string, cameras: LiveCamera[], titled: boolean) {
      if (!cameras.length) { clear(); return null; }
      const key = JSON.stringify([place, cameras.map(c => [c.id, c.imageUrl, c.videoUrl])]);
      if (shown?.key === key) { shown.update(cameras); return shown.node; }
      clear();
      const node = el("section", undefined, "area-rows"), grid = el("div", undefined, "camera-tiles");
      const tiles = new Map(cameras.map((cam, i) => { const t = tile(cam, titled, 1 + (cameras.length % 2 ? Math.ceil(i / 2) : Math.floor(i / 2))); return [t.node as Element, t] as const; }));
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
