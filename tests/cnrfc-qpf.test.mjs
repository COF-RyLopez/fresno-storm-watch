import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCnrfcQpf,splitProducts,dailyQpf,parseAsosHourly,observedTotal,scoreDaily,CNRFC_PRODUCTS} from '../scripts/lib/cnrfc-qpf.mjs';
import {recordKey,recordPath} from '../scripts/lib/forecast-archive.mjs';

const H=3_600_000;
const QPS=`857
FSUS46 KRSA 111419
QPSRSA

.BR RSA 20261211 Z /DC12111400
.BR1  /DH18/PPQFE/DRH+06/PPQFE/DRH+12/PPQFE/DRH+18/PPQFE
.BR2 /DRH+24/PPQFE/DRH+30/PPQFE/DRH+36/PPQFE/DRH+42/PPQFE
.BR3 /DRH+48/PPQFE/DRH+54/PPQFE/DRH+60/PPQFE/DRH+66/PPQFE
:
:     ==== ==== ==== ====
LMT   0.05/0.00/0.00/0.00/0.00/0.00/0.00/0.00/0.00/0.00/0.00/0.00
FAT   0.10/0.20/0.00/0.05/0.00/0.00/0.00/0.00/0.30/0.30/0.30/0.10
.END
.BR RSA 20261211 Z /DC12111400
.BR1   /DH12/HZIFE/DRH+06/HZIFE
FAT    9.4/ 9.8`;

test('CNRFC point QPF parses the 6-hour block and ignores the freezing-level block', () => {
  const [fat,...rest]=parseCnrfcQpf(QPS,'QPSRSA',CNRFC_PRODUCTS[0].keep);
  assert.equal(rest.length,0);
  assert.equal(fat.issued,'2026-12-11T14:00:00.000Z');
  assert.equal(fat.t0,'2026-12-11T12:00:00.000Z');
  assert.equal(fat.values.length,12);
  assert.deepEqual(dailyQpf(fat,3).map(d=>[d.lead,d.inches]),[[1,0.35],[2,0],[3,1]]);
});

test('basin QPF keeps rows by section heading, and the year rolls over at New Year', () => {
  const text=`.BR RSA 20261231 Z /DC01010100
.BR1  /DH18/PPQFE/DRH+06/PPQFE
:----  Tulare ---------
PFTC1 0.10/0.20: 0.30
:----  Klamath --------
GERO3 0.00/0.00: 0.00
.END`;
  const rows=parseCnrfcQpf(text,'HD0RSA',{sections:new Set(['Tulare'])});
  assert.deepEqual(rows.map(r=>[r.id,r.section]),[['PFTC1','Tulare']]);
  assert.equal(rows[0].issued,'2027-01-01T01:00:00.000Z');
});

test('IEM multi-product text splits on start-of-product markers', () => {
  assert.equal(splitProducts(`\u0001\n${QPS}\n\u0003\u0001\n${QPS}\n\u0003`).length,2);
});

test('cnrfc-qpf records get their own key and folder in the archive', () => {
  const [fat]=parseCnrfcQpf(QPS,'QPSRSA',CNRFC_PRODUCTS[0].keep,0);
  assert.equal(recordKey(fat),'cnrfc-qpf|QPSRSA|FAT|2026-12-11T14:00:00.000Z');
  assert.equal(recordPath(fat),'cnrfc-qpf/2026/2026-12-11.jsonl');
});

test('airport hourly rain sums a 12Z day and needs 20 reports', () => {
  const lines=['station,valid,p01i'];
  for(let h=0;h<24;h++)lines.push(`FAT,2026-12-01 ${String((12+h)%24).padStart(2,'0')}:53,${h===3?'0.25':h===4?'T':'0.00'}`.replace('2026-12-01',h>=12?'2026-12-02':'2026-12-01'));
  const obs=parseAsosHourly(lines.join('\n'));
  assert.equal(observedTotal(obs,Date.UTC(2026,11,1,12),Date.UTC(2026,11,2,12)),0.25);
  assert.equal(observedTotal(parseAsosHourly(lines.slice(0,10).join('\n')),Date.UTC(2026,11,1,12),Date.UTC(2026,11,2,12)),null);
});

test('daily scores count hits, misses and false alarms at the threshold', () => {
  const s=scoreDaily([{forecast:0.2,observed:0.3},{forecast:0,observed:0.15},{forecast:0.12,observed:0},{forecast:0,observed:0}],0.1);
  assert.deepEqual([s.hits,s.misses,s.falseAlarms,s.correctDry,s.hitRate,s.falseAlarmRatio,s.totalBias],[1,1,1,1,0.5,0.5,0.71]);
});
