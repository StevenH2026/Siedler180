import { test } from 'node:test';
import assert from 'node:assert/strict';
import { standVon } from '../src/stand.js';

const spiel = { id: 'm1', spieler_a: 'a', spieler_b: 'b', legs_a: null, legs_b: null, bestaetigt_von: null, board: null, zugeordnet_am: null, gestartet_am: null, spielmodus: null };
const abend = { status: 'geplant', boards: 3, spielmodus: '301so' };
const basis = { abendId: 'e1', abend, spiele: [spiel, { ...spiel, id: 'm2' }], bull: [] };

test('standVon: zusätzliche Felder und andere Reihenfolge ändern nichts', () => {
  const geladen = { ...basis, abend: { ...abend, ort: 'Siedlerkeller' }, spiele: [{ ...spiel, id: 'm2', a: { anzeigename: 'X' } }, { ...spiel, runde: 1 }] };
  assert.equal(standVon(geladen), standVon(basis));
});

test('standVon: Board-Zuteilung, Start, Ergebnis und Bestätigung fallen auf', () => {
  for (const neu of [{ board: 2, zugeordnet_am: 't' }, { gestartet_am: 't' }, { legs_a: 2, legs_b: 0 }, { bestaetigt_von: 'b' }]) {
    assert.notEqual(standVon({ ...basis, spiele: [{ ...spiel, ...neu }, basis.spiele[1]] }), standVon(basis), JSON.stringify(neu));
  }
  assert.notEqual(standVon({ ...basis, bull: [{ group_name: 'Gruppe A', player_id: 'a', rang: 1 }] }), standVon(basis));
  assert.notEqual(standVon({ ...basis, abendId: 'e2' }), standVon(basis));
});
