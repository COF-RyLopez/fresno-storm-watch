"""Build the March 2023 storm replay from public archives. Run once; it is not part of the live update.

python scripts/build-storm-2023-replay.py --cache work/storm-2023     (pip install eccodes numpy)

Every record carries the time it became known, not only the time it describes:
  rain       when NOAA put the hourly file in its public archive (S3 Last-Modified)
  forecast   when the HRRR file reached the public archive
  warnings   the NWS issue time
  reports    the time of the NWS product that carried the report, often hours after the event
  closures   when County staff entered the record (created_date)
  river forecast  when the river forecast center posted its file (Last-Modified)
  rivers     the reading's own hour. CDEC and USGS do not say when a 2023 reading was first posted.
"""
import argparse, csv, gzip, io, json, math, re, time, zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

import numpy as np

UTC, PT, PST = timezone.utc, ZoneInfo('America/Los_Angeles'), timezone(timedelta(hours=-8))
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'services/staff-command/replay'
START = datetime(2023, 3, 7, tzinfo=PT).astimezone(UTC)
END = datetime(2023, 3, 16, tzinfo=PT).astimezone(UTC)
HOURS = int((END - START).total_seconds() // 3600)
WEST, NORTH, STEP, NX, NY = -121.0, 37.65, .03, 91, 60          # cell centers; covers the county
LON = WEST + np.arange(NX) * STEP
LAT = NORTH - np.arange(NY) * STEP
MRMS = 'https://noaa-mrms-pds.s3.amazonaws.com/CONUS/MultiSensor_QPE_01H_Pass1_00.00'
HRRR = 'https://noaa-hrrr-bdp-pds.s3.amazonaws.com'
IEM = 'https://mesonet.agron.iastate.edu'
ROADS = 'https://utility.arcgis.com/usrsvcs/servers/d3081a918b7f41219077449bcaa9146d/rest/services/Hosted/Fresno_County_Road_Closures/FeatureServer'
GAUGES = [
    # CDEC's "MCK" is a different creek, near Merced. The Kings River's Mill Creek is NWS gauge MLPC1, kept by IEM as the NWS relayed it.
    ('MLPC1', 'Mill Creek near Piedra', 'flow', -119.3409, 36.819, 'nws', None),
    ('PNF-IN', 'Flow into Pine Flat Lake', 'flow', -119.325, 36.833, 'cdec', 76),
    ('PNF-OUT', 'Release from Pine Flat Dam', 'flow', -119.325, 36.833, 'cdec', 23),
    ('11224500', 'Los Gatos Creek near Coalinga', 'flow', -120.4707, 36.2147, 'usgs', None),
    ('11253310', 'Cantua Creek', 'flow', -120.4335, 36.4022, 'usgs', None),
    ('11255575', 'Panoche Creek at I-5', 'flow', -120.6321, 36.6525, 'usgs', None),
    ('11251000', 'San Joaquin River below Friant', 'flow', -119.7243, 36.9844, 'usgs', None),
]
CACHE = Path('work/storm-2023')


def iso(t):
    return t.astimezone(UTC).strftime('%Y-%m-%dT%H:%MZ')


def get(url, name, byte_range=None):
    """Cached bytes plus the archive's own Last-Modified time."""
    f, m = CACHE / name, CACHE / (name + '.modified')
    if not f.exists():
        for attempt in range(4):
            try:
                request = Request(url, headers={'User-Agent': 'storm-replay-builder', **({'Range': f'bytes={byte_range}'} if byte_range else {})})
                with urlopen(request, timeout=120) as r:
                    body, modified = r.read(), r.headers.get('Last-Modified') or ''
                break
            except Exception as e:
                if attempt == 3 or getattr(e, 'code', 0) == 404: raise
                time.sleep(2 ** attempt)
        m.write_text(modified); f.write_bytes(body)
    stamp = m.read_text()
    return f.read_bytes(), parsedate_to_datetime(stamp) if stamp else None


def grib(body):
    import eccodes as ec
    h = ec.codes_new_from_message(body)
    try:
        ec.codes_set(h, 'missingValue', -999)
        return {k: ec.codes_get(h, k) for k in ('Ni' if ec.codes_get(h, 'gridType') == 'regular_ll' else 'Nx', 'gridType')}, ec.codes_get_values(h), h
    except Exception:
        ec.codes_release(h); raise


def rain_hour(i):
    import eccodes as ec
    end = START + timedelta(hours=i + 1)
    name = f"MRMS_MultiSensor_QPE_01H_Pass1_00.00_{end:%Y%m%d-%H}0000.grib2.gz"
    try:
        body, known = get(f'{MRMS}/{end:%Y%m%d}/{name}', name)
    except Exception as e:
        return end, None, None, str(e)
    _, v, h = grib(gzip.decompress(body))
    ni, nj = ec.codes_get(h, 'Ni'), ec.codes_get(h, 'Nj')
    la, lo = ec.codes_get(h, 'latitudeOfFirstGridPointInDegrees'), ec.codes_get(h, 'longitudeOfFirstGridPointInDegrees')
    ec.codes_release(h)
    v = v.reshape(nj, ni); lo = lo - 360 if lo > 180 else lo
    out = np.full((NY, NX), np.nan)
    for y in range(NY):                                       # mean of the 3 by 3 km-size cells under each display cell
        r = int(round((la - LAT[y]) / .01))
        for x in range(NX):
            c = int(round((LON[x] - lo) / .01)); b = v[r-1:r+2, c-1:c+2]; b = b[b >= 0]
            if b.size: out[y, x] = b.mean() / 25.4
    return end, known, out, None


def forecast_run(run):
    import eccodes as ec
    path = f"hrrr.{run:%Y%m%d}/conus/hrrr.t{run:%H}z.wrfsfcf24.grib2"; key = path.replace('/', '_')
    try:
        idx = get(f'{HRRR}/{path}.idx', key + '.idx')[0].decode().splitlines()
        n = next(i for i, l in enumerate(idx) if ':APCP:surface:0-1 day acc' in l)
        a, b = int(idx[n].split(':')[1]), int(idx[n+1].split(':')[1]) - 1
        body, known = get(f'{HRRR}/{path}', key + '.apcp', f'{a}-{b}')
    except Exception as e:
        return run, None, None, str(e)
    _, v, h = grib(body)
    lats, lons = ec.codes_get_array(h, 'latitudes'), ec.codes_get_array(h, 'longitudes'); ec.codes_release(h)
    lons = np.where(lons > 180, lons - 360, lons)
    keep = (lats > 35.6) & (lats < 37.9) & (lons > -121.3) & (lons < -118)
    la, lo, v = lats[keep], lons[keep], v[keep]
    out = np.empty((NY, NX))
    for y in range(NY):
        for x in range(NX):
            out[y, x] = v[np.argmin((la - LAT[y])**2 + ((lo - LON[x]) * .8)**2)] / 25.4
    return run, known, out, None


def cached(build, when, name):
    """Decoding takes a minute, so keep each finished grid beside the downloads."""
    f = CACHE / f'{name}.npz'
    if f.exists():
        z = np.load(f); return when, datetime.fromisoformat(str(z['known'])), z['grid'], None
    r = build()
    if r[2] is not None: np.savez_compressed(f, grid=r[2], known=r[1].isoformat())
    return r


def inside(ring, x, y):
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < (x2-x1) * (y-y1) / (y2-y1) + x1: hit = not hit
    return hit


def rounded(c, n=3):
    return [rounded(v, n) for v in c] if isinstance(c[0], (list, tuple)) else [round(c[0], n), round(c[1], n)]


def warnings(county):
    q = urlencode({'sts': iso(START - timedelta(days=1)), 'ets': iso(END), 'wfo': 'HNX'})
    feats = json.loads(get(f'{IEM}/geojson/sbw.py?{q}', 'sbw.json')[0])['features']
    cells = [(x, y) for x in LON for y in LAT if inside(county, x, y)]
    found = {}
    for f in feats:
        p = f['properties']
        if p['phenomena'] not in ('FF', 'FA', 'SV', 'TO'): continue
        polys = f['geometry']['coordinates'] if f['geometry']['type'] == 'MultiPolygon' else [f['geometry']['coordinates']]
        if not any(inside(r[0], x, y) for r in polys for x, y in cells): continue
        a, b = p['polygon_begin'], p['polygon_end']
        if p['status'] in ('CAN', 'EXP') or a >= b: continue
        key = f"{p['phenomena']}.{p['significance']}.{p['eventid']}"
        w = found.setdefault(key, {'id': key, 'name': p['ps'], 'shapes': []})
        w['shapes'].append({'from': a[:16] + 'Z', 'to': b[:16] + 'Z', 'rings': [rounded(r[0]) for r in polys], 'product': p['product_id']})
    for w in found.values():
        w['shapes'].sort(key=lambda s: s['from']); w['issued'] = w['shapes'][0]['from']; w['ended'] = max(s['to'] for s in w['shapes'])
    return sorted(found.values(), key=lambda w: w['issued'])


def zone_alerts():
    """Watches and zone-wide warnings that named a Fresno County forecast zone."""
    zones = json.loads((ROOT / 'site/data/nws-zones.json').read_text())['zones']
    names = {('FA', 'A'): 'Flood Watch', ('FF', 'A'): 'Flash Flood Watch', ('WS', 'A'): 'Winter Storm Watch', ('WS', 'W'): 'Winter Storm Warning', ('WW', 'Y'): 'Winter Weather Advisory',
             ('WI', 'Y'): 'Wind Advisory', ('HW', 'A'): 'High Wind Watch', ('HW', 'W'): 'High Wind Warning'}
    events = json.loads(get(f'{IEM}/json/vtec_events_bywfo.py?wfo=HNX&start=2022-12-25T00:00Z&end=2023-04-05T00:00Z', 'vtec.json')[0])['events']
    found = {}
    for e in events:
        k = (e['phenomena'], e['significance'])
        if k not in names or e['ugc'] not in zones or e['expire'] < iso(START) or e['product_issued'] >= iso(END): continue
        a = found.setdefault((*k, e['eventid']), {'name': names[k], 'issued': e['product_issued'][:16] + 'Z', 'begins': e['issue'][:16] + 'Z', 'ends': e['expire'][:16] + 'Z', 'zones': []})
        a['issued'] = min(a['issued'], e['product_issued'][:16] + 'Z'); a['ends'] = max(a['ends'], e['expire'][:16] + 'Z'); a['zones'].append(zones[e['ugc']]['name'])
    return sorted(found.values(), key=lambda a: a['issued'])


def reports():
    q = urlencode({'sts': START.strftime('%Y%m%d%H%M'), 'ets': END.strftime('%Y%m%d%H%M'), 'wfos': 'HNX'})
    out = {}
    for f in json.loads(get(f'{IEM}/geojson/lsr.php?{q}', 'lsr.json')[0])['features']:
        p = f['properties']
        if p['county'] != 'FRESNO' or p['state'] != 'CA': continue
        known = datetime.strptime(p['product_id'][:12], '%Y%m%d%H%M').replace(tzinfo=UTC)
        if known >= END: continue                                             # a later correction
        r = {'type': {'TSTM WND DMG': 'Wind damage', 'NON-TSTM WND GST': 'Strong gust'}.get(p['typetext'], p['typetext'].capitalize()), 'at': p['valid'][:16] + 'Z', 'known': iso(known), 'place': p['city'], 'source': p['source'].capitalize(),
             'size': f"{p['magnitude']} {p['unit'] or ''}".strip(), 'text': readable(re.sub(r'\s+', ' ', p['remark'] or '').strip()), 'xy': [round(p['lon'], 3), round(p['lat'], 3)]}
        key = (r['type'], r['at'], *r['xy'])
        if key not in out or r['known'] < out[key]['known']: out[key] = r
    return sorted(out.values(), key=lambda r: r['known'])


def readable(text):
    """NWS reports are typed in capitals. Sentence case, with road names capitalized again."""
    t = text.lower()
    t = re.sub(r'\b((?:[nsew] )?(?:[a-z]+ ){0,1}[a-z]+)(?= (?:rd|ave|ln|lane|dr|drive|road|way)\b)',
               lambda m: ' '.join(w if w in ('on', 'at', 'of', 'near', 'or', 'from', 'to', 'the', 'and', 'by', 'north', 'south', 'east', 'west') else w.capitalize() for w in m[0].split()), t)
    t = re.sub(r'\b(rd|ave|ln|dr)\b', lambda m: m[0].capitalize(), t)
    t = re.sub(r'\b(chp|sr|nb|sb|eb|wb|nws|pge|hwy)\b', lambda m: m[0].upper(), t)
    t = re.sub(r'\b(mill creek|fresno|biola|dunlap|twitter|ventura|shaver lake|huntington lake|big creek|tamarack creek|reedley|selma|piedra|linson|lodge|cedar|maple|elm|temperance|wallace|sunflower|panoche|manley|juniper|acorn|alder springs|joaquin ridge|indian guide|hopewell|bonanza|cardinal|quartz)\b', lambda m: m[0].title(), t)
    t = t.replace('CHP Reports', 'CHP reports').replace('Facing Other', 'facing other').replace('HWY', 'Hwy').replace('Bonanza drive', 'Bonanza Drive').replace('Hopewell road', 'Hopewell Road')
    return re.sub(r'(^|[.] )([a-z])', lambda m: m[1] + m[2].upper(), t)


def meters(a, b):
    return math.hypot((a[0]-b[0]) * 89000, (a[1]-b[1]) * 111000)


def closures():
    stamp = lambda v: iso(datetime.fromtimestamp(v / 1000, UTC)) if v is not None else None
    rows = []
    for layer, kind in ((1, 'line'), (0, 'point')):
        q = urlencode({'where': '1=1', 'outFields': 'objectid,blocknm,locdesc,blocktype,comment,fullclose,startdate,enddate,created_date', 'outSR': 4326, 'f': 'json'})
        for f in json.loads(get(f'{ROADS}/{layer}/query?{q}', f'roads-{layer}.json')[0])['features']:
            a, g = f['attributes'], f.get('geometry')
            if not g or not a['blocknm'] or a['startdate'] is None or a['fullclose'] == 'No': continue
            start, end, entered = stamp(a['startdate']), stamp(a['enddate']), stamp(a['created_date'])
            if start >= iso(END) or entered >= iso(END) or (end and end < iso(START)) or start < '2023-02-01': continue
            if re.search(r'structure fire', a['comment'] or '', re.I): continue
            geom = [rounded(p, 4) for p in g['paths']] if kind == 'line' else [round(g['x'], 4), round(g['y'], 4)]
            rows.append({'id': f"{kind}-{a['objectid']}", 'kind': kind, 'road': a['blocknm'].strip().title(), 'where': (a['locdesc'] or '').strip(), 'why': (a['comment'] or '').strip(),
                         'start': start, 'end': end, 'entered': entered, 'geom': geom})
    lines = [r for r in rows if r['kind'] == 'line']
    # Points mark the two ends of a line that is already drawn; keep one only where the road has no line of its own for those days.
    near = lambda p: any(r['road'][:5] == p['road'][:5] and r['start'] <= (p['end'] or '9') and p['start'] <= (r['end'] or '9') and min(meters(v, p['geom']) for path in r['geom'] for v in path) < 9000 for r in lines)
    return sorted(lines + [r for r in rows if r['kind'] == 'point' and not near(r)], key=lambda r: r['entered'])


def rivers():
    out = []
    for gid, name, what, lon, lat, src, sensor in GAUGES:
        hourly = [None] * (HOURS + 1)
        if src == 'cdec':
            q = urlencode({'Stations': gid.split('-')[0], 'SensorNums': sensor, 'dur_code': 'H', 'Start': '2023-03-06', 'End': '2023-03-17'})
            for r in json.loads(get(f'https://cdec.water.ca.gov/dynamicapp/req/JSONDataServlet?{q}', f'cdec-{gid}.json')[0]):
                if r['value'] in (None, -9999) or r['value'] < 0: continue
                t = datetime.strptime(r['date'], '%Y-%m-%d %H:%M').replace(tzinfo=PST)          # CDEC stays on standard time
                i = (t - START).total_seconds() / 3600
                if 0 <= i <= HOURS and i == int(i): hourly[int(i)] = r['value']
        elif src == 'nws':
            q = urlencode({'station': gid, 'kind': 'obs', 'sts': iso(START), 'ets': iso(END + timedelta(hours=1)), 'tz': 'UTC', 'fmt': 'csv'})
            stage = [None] * (HOURS + 1)
            for _, when, flow, feet in list(csv.reader(io.StringIO(get(f'{IEM}/cgi-bin/request/hml.py?{q}', f'hml-{gid}.csv')[0].decode())))[1:]:
                i = (datetime.strptime(when, '%Y-%m-%d %H:%M').replace(tzinfo=UTC) - START).total_seconds() / 3600
                if 0 <= i <= HOURS and i == int(i):
                    hourly[int(i)] = round(float(flow) * 1000) if flow else None; stage[int(i)] = float(feet) if feet else None
        else:
            q = urlencode({'format': 'json', 'sites': gid, 'parameterCd': '00060', 'startDT': iso(START), 'endDT': iso(END)})
            for s in json.loads(get(f'https://waterservices.usgs.gov/nwis/iv/?{q}', f'usgs-{gid}.json')[0])['value']['timeSeries']:
                for v in s['values'][0]['value']:
                    i = (datetime.fromisoformat(v['dateTime']) - START).total_seconds() / 3600
                    if 0 <= i <= HOURS and i == int(i) and float(v['value']) >= 0: hourly[int(i)] = float(v['value'])
        out.append({'id': gid, 'name': name, 'unit': 'cfs', 'xy': [lon, lat], 'source': {'cdec': 'CDEC', 'usgs': 'USGS', 'nws': 'NWS'}[src], 'values': hourly, **({'stage': stage} if src == 'nws' else {})})
    return out


def river_forecast(run):
    """One California Nevada River Forecast Center issue: hourly flow for the next five days."""
    name = f'{run:%Y%m%d%H}_Tulare_csv_export.zip'
    try: body, known = get(f'https://www.cnrfc.noaa.gov/csv/{name}', name)
    except HTTPError as e:
        if e.code == 404: return None
        raise
    if body[:2] != b'PK': return None                                        # no issue at that hour
    if known > run + timedelta(hours=12): return None
    with zipfile.ZipFile(io.BytesIO(body)) as z: rows = list(csv.reader(io.StringIO(z.read(z.namelist()[0]).decode())))
    head = [h.strip() for h in rows[0]]; out = {'run': iso(run), 'known': iso(known)}
    for key, column in (('MLPC1', 'MLPC1'), ('PNF-IN', 'PFTC1')):
        c, ahead = head.index(column), []
        for r in rows[2:]:
            t = datetime.strptime(r[0], '%Y-%m-%d %H:%M:%S').replace(tzinfo=UTC)
            if t > run and t <= run + timedelta(days=5) and r[c]: ahead.append((t, round(float(r[c]) * 1000)))
        peak = max(ahead, key=lambda a: a[1])
        out[key] = {'from': iso(ahead[0][0]), 'values': [a[1] for a in ahead], 'peak': peak[1], 'peakAt': iso(peak[0])}
        assert all(b[0] - a[0] == timedelta(hours=1) for a, b in zip(ahead, ahead[1:]))
    return out


def pack(grids, top):
    """One byte a cell: hundredths of an inch for hours, tenths for the day totals. 255 is no data."""
    scale = 254 / top
    a = np.stack(grids); over = int(np.nansum(a > top))
    b = np.where(np.isnan(a), 255, np.clip(np.round(np.nan_to_num(a) * scale), 0, 254)).astype(np.uint8)
    return b.tobytes(), over


def main():
    global CACHE
    p = argparse.ArgumentParser(); p.add_argument('--cache', type=Path, default=CACHE); CACHE = p.parse_args().cache
    CACHE.mkdir(parents=True, exist_ok=True); OUT.mkdir(parents=True, exist_ok=True)
    county = json.loads((ROOT / 'site/data/print-map.json').read_text())['fresno']
    county = max(county, key=len); county = county if county[0] == county[-1] else county + [county[0]]
    with ThreadPoolExecutor(8) as pool:
        # Start a day early, so the 24-hour total is whole from the first hour.
        rain = list(pool.map(lambda i: cached(lambda: rain_hour(i), START + timedelta(hours=i + 1), f'rain{i}'), range(-24, HOURS)))
        first = START.replace(hour=0) - timedelta(hours=12)
        runs = list(pool.map(lambda r: cached(lambda: forecast_run(r), r, f'run{r:%d%H}'), [first + timedelta(hours=6*i) for i in range(int((END - first).total_seconds() // 21600) + 1)]))
        issues = [START.replace(hour=0) - timedelta(hours=12) + timedelta(hours=6*i) for i in range(4 * 11)]
        flows = [f for f in pool.map(river_forecast, [t for t in issues if t < END]) if f and f['known'] < iso(END)]
    blank = np.full((NY, NX), np.nan)
    for r in rain + runs:
        if r[3]: print('missing', r[0], r[3])
    runs = [r for r in runs if r[2] is not None and r[1] < END]
    hour_bytes, over = pack([r[2] if r[2] is not None else blank for r in rain], 2.54)
    run_bytes, over_run = pack([r[2] for r in runs], 25.4)
    (OUT / 'rain.bin.gz').write_bytes(gzip.compress(hour_bytes, 9, mtime=0))
    (OUT / 'forecast.bin.gz').write_bytes(gzip.compress(run_bytes, 9, mtime=0))
    mask = [[int(inside(county, x, y)) for x in LON] for y in LAT]
    data = {'version': 1, 'start': iso(START), 'hours': HOURS,
            'grid': {'west': WEST, 'north': NORTH, 'step': STEP, 'nx': NX, 'ny': NY, 'county': ''.join(str(c) for row in mask for c in row)},
            'rain': {'file': 'rain.bin.gz', 'top': 2.54, 'hours': [{'end': iso(r[0]), 'known': iso(r[1]) if r[1] else None} for r in rain]},
            'forecast': {'file': 'forecast.bin.gz', 'top': 25.4, 'runs': [{'run': iso(r[0]), 'known': iso(r[1])} for r in runs]},
            'warnings': warnings(county), 'alerts': zone_alerts(), 'reports': reports(), 'closures': closures(), 'rivers': rivers(), 'riverForecasts': flows}
    (OUT / 'replay.json').write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False) + '\n')
    print({k: len(v) for k, v in data.items() if isinstance(v, list)}, 'hours', len(rain), 'runs', len(runs), 'over scale', over, over_run)


if __name__ == '__main__': main()
