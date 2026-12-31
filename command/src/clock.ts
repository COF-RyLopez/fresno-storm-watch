/** The running clock in the header: 24-hour time in Fresno, whatever time zone the device is set to. */
const format = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles", hourCycle: "h23", timeZoneName: "short",
  weekday: "short", month: "short", day: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});

export function clockParts(at: Date): { time: string; zone: string; date: string } {
  const p = Object.fromEntries(format.formatToParts(at).map(x => [x.type, x.value]));
  return { time: `${p.hour}:${p.minute}:${p.second}`, zone: p.timeZoneName, date: `${p.weekday}, ${p.month} ${p.day}` };
}

export function startClock(root: HTMLElement): void {
  const [time, zone, date] = ["time", "zone", "date"].map(k => root.querySelector<HTMLElement>(`[data-clock="${k}"]`)!);
  const tick = () => {
    const now = new Date(), c = clockParts(now);
    time.textContent = c.time;
    zone.textContent = c.zone;
    date.textContent = c.date;
    // Wait for the next whole second each time, so it never drifts or skips one.
    setTimeout(tick, 1000 - now.getMilliseconds());
  };
  tick();
  root.hidden = false;
}
