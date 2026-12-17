import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateiname, loeschenBis, vollstaendig } from '../src/sicherung.js';

test('dateiname: deutsche Zeit, ohne verbotene Zeichen', () => {
  assert.equal(dateiname(new Date('2028-01-05T17:30:00Z')), 'sicherung-2028-01-05-1830-vor-Loeschung.json');
  assert.equal(dateiname(new Date('2027-12-31T23:05:00Z')), 'sicherung-2028-01-01-0005-vor-Loeschung.json');
});

test('loeschenBis: 6 Monate, auch am Monatsende', () => {
  assert.equal(loeschenBis(new Date('2026-12-17T12:00:00Z')), '17.06.2027');
  assert.equal(loeschenBis(new Date('2027-08-31T12:00:00Z')), '29.02.2028');
  assert.equal(loeschenBis(new Date('2028-03-31T12:00:00Z')), '30.09.2028');
});

test('vollstaendig: alle Tabellen nötig', () => {
  const d = Object.fromEntries(['auth_users', 'profiles', 'contacts', 'admins', 'evenings', 'attendance', 'matches', 'ausbullen', 'getraenke', 'getraenk_buchungen', 'getraenk_zahlungen', 'getraenke_einstellung', 'spielstaerke_aus'].map((t) => [t, []]));
  d.profiles = [{}]; d.auth_users = [{}];
  assert.equal(vollstaendig(JSON.stringify(d)), true);
  assert.equal(vollstaendig(JSON.stringify({ ...d, matches: undefined })), false);
  assert.equal(vollstaendig(JSON.stringify({ ...d, profiles: [] })), false);
  assert.equal(vollstaendig('{"profiles":['), false);
});
