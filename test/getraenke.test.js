import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centAus, euro, kassentage, letzteEigene, monatText, monatVon, offenJeSpieler, positionenText, summeVon } from '../src/getraenke.js';

const b = (o) => ({ id: 'x', spieler_id: 'a', abend_id: 'e1', getraenk_id: 'bier', name: 'Bier', preis_cent: 150, anzahl: 1, erstellt_am: '2027-01-20T19:00:00Z', erstellt_von: 'a', zahlung_id: null, ...o });

test('euro: deutsches Format', () => {
  assert.equal(euro(0), '0,00 €');
  assert.equal(euro(150), '1,50 €');
  assert.equal(euro(5), '0,05 €');
  assert.equal(euro(123456), '1.234,56 €');
});

test('centAus: übliche Eingaben, ohne Rundungsfehler', () => {
  for (const [t, c] of [['1,50', 150], ['1.5', 150], ['2', 200], ['2 €', 200], ['0,29', 29], ['1,15', 115], ['100', 10000]]) assert.equal(centAus(t), c, t);
  for (const t of ['', 'abc', '-1', '1,505', '100,01', '1.000,00', null]) assert.equal(centAus(t), null, String(t));
});

test('Summen und Text, alter und neuer Preis getrennt gerechnet', () => {
  const l = [b(), b({ anzahl: 2 }), b({ preis_cent: 180 }), b({ name: 'Cola', preis_cent: 100 })];
  assert.equal(summeVon(l), 450 + 180 + 100);
  assert.equal(positionenText(l), '3× Bier, 1× Bier, 1× Cola');
});

test('letzteEigene: nur selbst gebucht, dieser Abend, unbezahlt', () => {
  const l = [b({ id: '1' }), b({ id: '2', erstellt_am: '2027-01-20T20:00:00Z' }), b({ id: '3', erstellt_am: '2027-01-20T21:00:00Z', erstellt_von: 'admin' }),
    b({ id: '4', erstellt_am: '2027-01-20T22:00:00Z', zahlung_id: 'z' }), b({ id: '5', erstellt_am: '2027-01-27T22:00:00Z', abend_id: 'e2' })];
  assert.equal(letzteEigene(l, { getraenkId: 'bier', abendId: 'e1', userId: 'a' }).id, '2');
  assert.equal(letzteEigene(l, { getraenkId: 'cola', abendId: 'e1', userId: 'a' }), null);
});

test('offenJeSpieler: ohne Bezahltes, höchster Betrag zuerst', () => {
  const r = offenJeSpieler([b(), b({ spieler_id: 'c', anzahl: 3 }), b({ spieler_id: 'd', zahlung_id: 'z' })]);
  assert.deepEqual(r.map((x) => [x.spielerId, x.cent]), [['c', 450], ['a', 150]]);
});

test('kassentage: Summe je Tag und Zahlart', () => {
  const r = kassentage([{ bezahlt_am: '2027-01-20', art: 'bar', betrag_cent: 300 }, { bezahlt_am: '2027-01-25', art: 'ueberweisung', betrag_cent: 400 }, { bezahlt_am: '2027-01-20', art: 'karte', betrag_cent: 250 }]);
  assert.deepEqual(r.map((t) => [t.tag, t.cent, t.arten]), [
    ['2027-01-25', 400, { bar: 0, karte: 0, ueberweisung: 400 }], ['2027-01-20', 550, { bar: 300, karte: 250, ueberweisung: 0 }]]);
});

test('Monat in deutscher Zeit', () => {
  assert.equal(monatVon('2027-01-31T23:30:00Z'), '2027-02');
  assert.equal(monatText('2027-02'), 'Februar 2027');
});
