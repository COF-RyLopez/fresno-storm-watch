/** Minimal Mapbox Vector Tile (v2) reader for the county ground painter: layers, feature type, the string and number
 *  properties a style asks for, and geometry as command streams. No dependencies, so it runs in a worker and in Node. */

/** @returns {Map<string, {extent: number, features: {type: number, props: Record<string, string|number|boolean>, geometry: Uint32Array}[]}>} */
export function readTile(bytes, wantedKeys = null) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const layers = new Map();
  let pos = 0;
  const varint = () => {
    let v = 0, shift = 0, b;
    do { b = buf[pos++]; v += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
    return v;
  };
  const skip = wire => { if (wire === 0) varint(); else if (wire === 1) pos += 8; else if (wire === 2) { const n = varint(); pos += n; } else if (wire === 5) pos += 4; else throw Error('bad wire type ' + wire); };
  const text = new TextDecoder();
  const str = (end) => { const s = text.decode(buf.subarray(pos, end)); pos = end; return s; };
  const packed = end => { const out = []; while (pos < end) out.push(varint()); return out; };
  while (pos < buf.length) {
    const tag = varint(), field = tag >> 3, wire = tag & 7;
    if (field !== 3 || wire !== 2) { skip(wire); continue; }
    const end = varint() + pos, keys = [], values = [], raw = [];
    let name = '', extent = 4096;
    while (pos < end) {
      const t = varint(), f = t >> 3, w = t & 7;
      if (f === 1) { const e = varint() + pos; name = str(e); }
      else if (f === 2) { const e = varint() + pos; raw.push([pos, e]); pos = e; }
      else if (f === 3) { const e = varint() + pos; keys.push(str(e)); }
      else if (f === 4) {
        const e = varint() + pos; let value = null;
        while (pos < e) {
          const vt = varint(), vf = vt >> 3, vw = vt & 7;
          if (vf === 1) { const se = varint() + pos; value = str(se); }
          else if (vf === 2) { value = new DataView(buf.buffer, buf.byteOffset + pos, 4).getFloat32(0, true); pos += 4; }
          else if (vf === 3) { value = new DataView(buf.buffer, buf.byteOffset + pos, 8).getFloat64(0, true); pos += 8; }
          else if (vf === 4 || vf === 5) value = varint();
          else if (vf === 6) { const z = varint(); value = z % 2 ? -(z + 1) / 2 : z / 2; }
          else if (vf === 7) value = !!varint();
          else skip(vw);
        }
        values.push(value);
      }
      else if (f === 5) extent = varint();
      else skip(w);
    }
    const features = [];
    for (const [a, e] of raw) {
      pos = a;
      let type = 0, tags = [], geometry = [];
      while (pos < e) {
        const t = varint(), f = t >> 3, w = t & 7;
        if (f === 2) { const pe = varint() + pos; tags = packed(pe); }
        else if (f === 3) type = varint();
        else if (f === 4) { const pe = varint() + pos; geometry = packed(pe); }
        else skip(w);
      }
      const props = {};
      for (let i = 0; i + 1 < tags.length; i += 2) {
        const key = keys[tags[i]];
        if (!wantedKeys || wantedKeys.has(key)) props[key] = values[tags[i + 1]];
      }
      features.push({ type, props, geometry: Uint32Array.from(geometry) });
    }
    pos = end;
    layers.set(name, { extent, features });
  }
  return layers;
}

/** Replay a geometry command stream onto a path-like target (moveTo, lineTo, closePath) in tile units. */
export function tracePath(geometry, target) {
  let x = 0, y = 0;
  const zz = n => (n >>> 1) ^ -(n & 1);
  for (let i = 0; i < geometry.length;) {
    const c = geometry[i++], id = c & 7, count = c >>> 3;
    if (id === 7) { target.closePath(); continue; }
    for (let j = 0; j < count; j++) {
      x += zz(geometry[i++]); y += zz(geometry[i++]);
      id === 1 ? target.moveTo(x, y) : target.lineTo(x, y);
    }
  }
}
