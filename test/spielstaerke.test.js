import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auswertung, linie, mitVorzeichen } from '../src/spielstaerke.js';

const v = [
  { abend: 'e1', beginn_at: '2026-12-01T18:00:00Z', sieg: true, wert: 1025 },
  { abend: 'e1', beginn_at: '2026-12-01T18:00:00Z', sieg: false, wert: 1004 },
  { abend: 'e2', beginn_at: '2026-12-08T18:00:00Z', sieg: false, wert: 985 },
];

test('auswertung: je Abend Siege, Endwert und Veränderung', () => {
  const r = auswertung(v);
  assert.equal(r.wert, 985);
  assert.equal(r.spiele, 3);
  assert.deepEqual(r.abende.map((a) => [a.siege, a.spiele, a.wert, a.aenderung]), [[1, 2, 1004, 4], [0, 1, 985, -19]]);
  assert.equal(auswertung([]), null);
});

test('mitVorzeichen', () => {
  assert.deepEqual([12, 0, -7].map(mitVorzeichen), ['+12', '±0', '−7']);
});

test('linie: beginnt beim Startwert, bleibt im Feld, höherer Wert liegt höher', () => {
  const l = linie(v, { breite: 300, hoehe: 120, links: 30 });
  assert.equal(l.punkte.length, 4);
  assert.equal(l.punkte[0].wert, 1000);
  assert.equal(l.punkte[0].y, l.startY);
  for (const p of l.punkte) assert.ok(p.x >= 30 && p.x <= 300 && p.y >= 0 && p.y <= 120);
  assert.ok(l.punkte[1].y < l.punkte[3].y);
});
