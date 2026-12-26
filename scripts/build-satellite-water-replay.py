"""Build the 2023 Tulare Lake replay for Command with the same rules as the live satellite water layer.

Run once and commit the output: python scripts/build-satellite-water-replay.py
Every date is compared with the February 18 and March 2, 2023 passes, before the lake returned.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import importlib.util
import json
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "site/data/satellite-water-2023"
SPEC = importlib.util.spec_from_file_location("satellite_water", ROOT / "scripts/collect-satellite-water.py")
water = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(water)

BASELINE = ("2023-02-18", "2023-03-02")
# Mornings (UTC date) with a complete pass pair. June 6 is left out: the evening pass missed most of the lake (wind).
DATES = ("2023-03-14", "2023-03-26", "2023-04-07", "2023-04-19", "2023-05-01", "2023-05-13", "2023-06-18", "2023-07-12",
         "2023-08-17", "2023-09-22", "2023-10-28", "2023-12-15")
# DWR mapped the same basin every week in 2023 from Sentinel-2 optical images (shallow plus deep inundation).
DWR = "https://utility.arcgis.com/usrsvcs/servers/8c1109a07d314f47b343a27929b7b6cb/rest/services/Disaster/i21_Inundation_Extent/MapServer/0"


def dwr_acres() -> dict[datetime, int]:
    query = {"where": "1=1", "groupByFieldsForStatistics": "End_Date", "f": "json",
             "outStatistics": json.dumps([{"statisticType": "sum", "onStatisticField": "Acres", "outStatisticFieldName": "acres"}])}
    rows = water.read_json(f"{DWR}/query?{urlencode(query)}")["features"]
    return {datetime.fromtimestamp(row["attributes"]["End_Date"] / 1000, timezone.utc): round(row["attributes"]["acres"]) for row in rows}


def main() -> None:
    items = water.search(datetime(2023, 2, 17, tzinfo=timezone.utc), datetime(2023, 12, 16, tzinfo=timezone.utc))
    passes = water.group_passes(items)
    pairs = {f"{pair[1]['time']:%Y-%m-%d}": pair for pair in water.find_pairs(passes)}
    earlier = [entry for entry in passes if f"{entry['time']:%Y-%m-%d}" in BASELINE]
    grid, state = water.grid_for(items), dwr_acres()

    def prepare(day: str) -> dict:
        document = water.build(grid, pairs[day], earlier)
        water.write(OUTPUT / f"{day}.json", document)
        nearest = min(state, key=lambda when: abs(when - pairs[day][1]["time"]))
        return {"date": day, "file": f"{day}.json", "passes": document["passes"], "acres": document["acres"],
                "dwr": {"weekEnding": f"{nearest:%Y-%m-%d}", "acres": state[nearest]}}

    with ThreadPoolExecutor(3) as pool:
        days = list(pool.map(prepare, DATES))
    water.write(OUTPUT / "index.json", {"schemaVersion": water.SCHEMA, "source": water.SOURCE, "dwrSource": DWR,
                                        "comparedWith": list(BASELINE), "days": days})
    for day in days:
        print(day["date"], day["acres"]["new"], day["dwr"])


if __name__ == "__main__":
    main()
