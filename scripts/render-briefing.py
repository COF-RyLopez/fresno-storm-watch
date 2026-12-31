"""Render unaltered NWS PDF pages into small, version-addressed app previews."""
from __future__ import annotations
import hashlib
import json
import logging
import math
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
import pypdfium2 as pdfium

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "site" / "data"

def render_pages(path: Path, expected_sha: str) -> list[dict[str, object]]:
    """Verify source bytes, then render at most 40 pages without changing content."""
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    if actual != expected_sha:
        raise ValueError("PDF bytes do not match the saved revision")
    target = DATA / "briefing-previews" / actual
    target.mkdir(parents=True, exist_ok=True)
    pages = []
    with pdfium.PdfDocument(str(path)) as document:
        if not 1 <= len(document) <= 40:
            raise ValueError("PDF page count exceeds the preview limit")
        for number in range(len(document)):
            page = document[number]
            try:
                width, height = page.get_width(), page.get_height()
                if not all(math.isfinite(v) and v > 0 for v in (width, height)) or not 100 <= 1200 * height / width <= 5000:
                    raise ValueError("PDF page aspect ratio exceeds the preview limit")
                bitmap = page.render(scale=1200 / width)
                try:
                    image = bitmap.to_pil().convert("RGB")
                finally:
                    bitmap.close()
            finally:
                page.close()
            if image.height > 5000:
                raise ValueError("PDF page aspect ratio exceeds the preview limit")
            destination = target / f"{number + 1}.webp"
            temporary = target / f"{number + 1}.tmp"
            image.save(temporary, format="WEBP", quality=88, method=4)
            temporary.replace(destination)
            pages.append({"path": f"./data/briefing-previews/{actual}/{number + 1}.webp", "width": image.width, "height": image.height})
    return pages

LEVELS = ("None", "Minor", "Moderate", "Major", "Extreme")
AREAS = {"sierra": ("Sierra", "Nevada"), "valley": ("San", "Joaquin", "Valley")}

def words(textpage) -> list[tuple[str, float, float]]:
    """(word, middle x, middle y) for every word on a page, in reading order."""
    result, letters, boxes = [], "", []
    for index, letter in enumerate(textpage.get_text_range() + " "):
        if letter.strip():
            letters += letter
            boxes.append(textpage.get_charbox(index))
        elif letters:
            result.append((letters, (min(b[0] for b in boxes) + max(b[2] for b in boxes)) / 2, (min(b[1] for b in boxes) + max(b[3] for b in boxes)) / 2))
            letters, boxes = "", []
    return result

def read_risk(found: list[tuple[str, float, float]]) -> dict[str, object] | None:
    """The first page's risk table: one level per day for the Sierra and for the Valley. None unless every cell and date is read."""
    text = " ".join(word for word, _, _ in found)
    printed = re.search(r"\b(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat), ([A-Z][a-z]{2}) (\d{1,2}), (\d{4}) (\d{1,2}):(\d{2}) ?([ap])m (PST|PDT)\b", text, re.IGNORECASE)
    dates = [(word, x, y) for (day, _, _), (word, x, y) in zip(found, found[1:])
             if re.fullmatch(r"Sun|Mon|Tue|Wed|Thu|Fri|Sat", day) and re.fullmatch(r"\d{1,2}/\d{1,2}", word)]
    if not printed or not 5 <= len(dates) <= 8 or max(y for *_, y in dates) - min(y for *_, y in dates) > 3:
        return None
    month, day, year, hour, minute, half, zone = printed.groups()
    local = datetime.strptime(f"{month} {day} {year} {hour}:{minute} {half}m", "%b %d %Y %I:%M %p")
    issued = local.replace(tzinfo=timezone(timedelta(hours=-7 if zone.upper() == "PDT" else -8)))
    days = [local.date() + timedelta(days=n) for n in range(len(dates))]
    if [f"{d.month}/{d.day}" for d in days] != [word for word, _, _ in dates]:
        return None
    top, left = dates[0][2], dates[0][1] - 40
    rows = {}
    for name, label in {**AREAS, "kern": ("Kern", "County")}.items():
        spots = [found[i][2] for i in range(len(found) - len(label)) if tuple(w for w, _, _ in found[i:i + len(label)]) == label
                 and found[i][1] < left and found[i][2] < top]
        if not spots:
            return None
        rows[name] = max(spots)  # the table comes before the details below it
    if not rows["valley"] > rows["sierra"] > rows["kern"]:
        return None
    levels: dict[str, list] = {name: [None] * len(days) for name in AREAS}
    for word, x, y in found:
        level = word.strip("()")
        if level not in LEVELS or x < left or not rows["kern"] < y < top:
            continue
        # A row's levels sit no higher than its label's first line plus a line of text, and above the next label.
        name = "valley" if y > rows["sierra"] + 12 else "sierra"
        column = min(range(len(dates)), key=lambda i: abs(dates[i][1] - x))
        if levels[name][column] is not None:
            return None
        levels[name][column] = level
    if any(level is None for row in levels.values() for level in row):
        # A cell that names only fog is not rated by the NWS; anything else unread means the table changed.
        levels = {name: [level or "Not rated" for level in row] for name, row in levels.items()}
        if any(row[:4].count("Not rated") for row in levels.values()):
            return None
    return {"issued": issued.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "days": [d.isoformat() for d in days], **levels}

def risk_table(path: Path) -> dict[str, object] | None:
    with pdfium.PdfDocument(str(path)) as document:
        page = document[0]
        try:
            textpage = page.get_textpage()
            try:
                return read_risk(words(textpage))
            finally:
                textpage.close()
        finally:
            page.close()

def main() -> None:
    """Refresh public preview metadata for the current public PDF."""
    metadata_path = DATA / "hanford-briefing.json"
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    document = metadata.get("document")
    if not document:
        logging.warning("No verified public PDF available for preview")
        return
    try:
        document["previews"] = render_pages(DATA / "hanford-briefing-current.pdf", document["sha256"])
        document["previewError"] = None
        logging.info("Public briefing preview: %s pages, revision %s", len(document["previews"]), document["sha256"])
    except (ValueError, OSError, pdfium.PdfiumError) as error:
        document["previews"] = []
        document["previewError"] = "Page previews unavailable; open the original PDF."
        logging.warning("PDF preview failed: %s", error)
    document["risk"] = None
    try:
        document["risk"] = risk_table(DATA / "hanford-briefing-current.pdf")
        logging.info("Public briefing risk table: %s", document["risk"] or "not in the layout we know")
    except (ValueError, OSError, pdfium.PdfiumError) as error:
        logging.warning("Risk table not read: %s", error)
    temporary = metadata_path.with_suffix(".tmp")
    temporary.write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    temporary.replace(metadata_path)

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    main()
