/** An upright phone: the map fills the screen, one bar floats over its top and one panel over its foot, and everything else is in a menu.
 *  Computers, tablets and a phone on its side keep their own layout. Rules: docs/command-weather-layout.md, "Upright phones". */
export const UPRIGHT_PHONE = "(max-width:700px) and (min-height:521px)";
type Room = { top: number; bottom: number; left: number; right: number };
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function createPhoneLayout({ changed, resized, find, week, key, wide, fit }: {
  /** The window became an upright phone, or stopped being one. */
  changed(on: boolean): void;
  /** The panel over the foot of the map changed height. */
  resized(): void;
  find(): void; week(): void; key(): void; wide(): void; fit(): void;
}) {
  const query = matchMedia(UPRIGHT_PHONE), sheet = $("phone-menu") as HTMLElement & { open: boolean };
  const nav = document.querySelector<HTMLElement>('.command-header nav[aria-label="Main destinations"]')!;
  // The page's own parts move, so each has one set of contents and one set of handlers on every screen.
  const moves = ([[nav, "phone-menu-top"], [$("important"), "phone-menu-top"], [$("day-more"), "phone-week"], [$("day-cards"), "phone-week"],
    [$("header-menus"), "phone-menu-more"], [$("eoc-clock"), "phone-menu-more"], [$("weather-legend"), "phone-key-body"]] as const).map(([node, to]) => {
    const home = document.createComment("");
    node.before(home);
    return { node, to, home };
  });
  const close = () => { sheet.open = false; };
  function place() {
    for (const { node, to, home } of moves) if (query.matches) $(to).append(node); else home.after(node);
    if (!query.matches) close();
    changed(query.matches);
  }
  $("phone-menu-open").onclick = () => { $("menu-wide").hidden = $("map-wide").hidden || document.body.classList.contains("alert-open"); sheet.open = true; };
  $("phone-menu-panel").addEventListener("calcitePanelClose", () => { close(); ($("phone-menu-panel") as any).closed = false; });
  // Anything chosen in the menu is shown behind it. Folds and settings stay open.
  sheet.addEventListener("click", e => { if ((e.target as HTMLElement).closest("button, a, .day-bars")) close(); });
  // A closing sheet hands the keyboard back to the menu button, so the search field takes it after that.
  $("menu-find").onclick = () => { sheet.addEventListener("calciteSheetClose", () => setTimeout(() => $("find-place").focus(), 60), { once: true }); find(); };
  $("menu-week").onclick = week;
  $("menu-key").onclick = key;
  $("menu-wide").onclick = wide;
  $("phone-fit").onclick = fit;
  /** How far up the map its foot is covered. */
  const covered = () => {
    const foot = $("command-map").getBoundingClientRect().bottom;
    return Math.max(0, ...["forecast-dock", "day-view"].map(id => $(id).getBoundingClientRect()).filter(box => box.height).map(box => foot - box.top));
  };
  const watch = new ResizeObserver(() => {
    $("map-panel").style.setProperty("--dock-height", `${$("forecast-dock").offsetHeight}px`);
    $("map-panel").style.setProperty("--foot", `${covered()}px`);
    if (query.matches) resized();
  });
  watch.observe($("forecast-dock")); watch.observe($("day-view"));
  query.addEventListener("change", place);
  return {
    place,
    get on() { return query.matches; },
    /** The clear part of the map, between the bar and the panel. */
    room(padding = 24): Room { const side = Math.min(padding, 24); return { top: 66 + side / 2, bottom: covered() + Math.max(14, side), left: side, right: side }; },
    /** A dot on the menu: something in it is new. */
    news(on: boolean) { $("phone-menu-open").toggleAttribute("data-news", on); $("phone-menu-open").setAttribute("aria-label", on ? "Menu, forecast changes inside" : "Menu"); },
  };
}
