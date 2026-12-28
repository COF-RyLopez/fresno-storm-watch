/** Which map Command draws on. The flat MapLibre map is the default everywhere: one calm picture, the same on a phone and a
 *  desktop. The three.js county scene opens only when the URL asks for it with ?renderer=three (Views menu). */
export type RendererId = "three" | "maplibre";
export type RendererReason = "requested" | "default" | "failed";

export const MODULE: Record<RendererId, "county-scene-map" | "watch-terrain-map"> = {
  three: "county-scene-map",
  maplibre: "watch-terrain-map",
};

export function chooseRenderer(search: string): { id: RendererId; reason: RendererReason } {
  const asked = new URLSearchParams(search).get("renderer");
  return asked === "three" || asked === "maplibre" ? { id: asked, reason: "requested" } : { id: "maplibre", reason: "default" };
}

/** Link to the same place with the other map. The parameter is always explicit so the choice survives a reload. */
export function switchHref(pathname: string, search: string, hash: string, current: RendererId): string {
  const params = new URLSearchParams(search);
  params.set("renderer", current === "three" ? "maplibre" : "three");
  return `${pathname}?${params}${hash}`;
}

export function switchLabel(current: RendererId): string {
  return current === "three" ? "Use the standard map" : "Use the 3D map";
}

/** The 3D map's ground: drawn from Overture map data (the default) or aerial photos (?ground=aerial). Mirrors groundMode
 *  in site/lib/county-scene-map.js, which reads the same parameter. */
export type GroundId = "map" | "aerial";
export function chooseGround(search: string): GroundId {
  return new URLSearchParams(search).get("ground") === "aerial" ? "aerial" : "map";
}

/** Link to the same place with the other ground. "map" is the default, so it drops the parameter. */
export function groundSwitchHref(pathname: string, search: string, hash: string, current: GroundId): string {
  const params = new URLSearchParams(search);
  if (current === "map") params.set("ground", "aerial"); else params.delete("ground");
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ""}${hash}`;
}

export function groundSwitchLabel(current: GroundId): string {
  return current === "map" ? "Show aerial photos on the ground" : "Show the map ground (streets, parks, water)";
}

/** One line under the map when the standard map is shown in place of the 3D one; empty when nothing to say. */
export function fallbackNote(reason: RendererReason): string {
  return reason === "failed" ? "The 3D map could not start on this computer, so the standard map is shown." : "";
}
