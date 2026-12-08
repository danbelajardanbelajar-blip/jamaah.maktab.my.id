import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { normalizeWhatsApp, todayInJakarta, validateDetails } from '../public/message.js';
import { createDashboard } from '../src/server.js';
import { demoConfig, liveConfig, operator } from '../test-fixtures/config.js';

const authorization = 'Basic ' + Buffer.from(operator.username + ':' + operator.password).toString('base64');
const form = new URLSearchParams({
  recipientId: 'demo-1',
  prayer: 'Zuhur',
  date: '2026-12-08',
  time: '12:15',
  location: 'Masjid Contoh & Aula',
  notes: 'Baris satu?\r\nBaris dua + #standby',
});

async function serve(t, config, options) {
  const server = await createDashboard(config, options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

function submit(base, params, headers = { authorization }) {
  return fetch(base + '/api/whatsapp', {
    method: 'POST', headers, body: params, redirect: 'manual',
  });
}

test('normalisasi nomor Indonesia dan penolakan format lain', () => {
  for (const number of ['0800-0000-0001', '+62 800-0000-0001', '62800 0000 0001']) {
    assert.equal(normalizeWhatsApp(number), '6280000000001');
  }
  for (const number of ['08', '62080000000001', '08000000001?text=x', '+1 234-56789']) {
    assert.throws(() => normalizeWhatsApp(number));
  }
});

test('tanggal mengikuti pergantian hari di Jakarta dan memvalidasi kalender', () => {
  assert.equal(todayInJakarta(new Date('2026-12-07T17:01:00Z')), '2026-12-08');
  const invalid = new URLSearchParams({ ...Object.fromEntries(form), date: '2026-02-30', time: '24:00' });
  assert.deepEqual(Object.keys(validateDetails(invalid).errors), ['date', 'time']);
});

test('dashboard, kontak dan endpoint dilindungi autentikasi', async t => {
  const base = await serve(t, liveConfig);
  const rootRedirect = await fetch(base + '/', { redirect: 'manual' });
  assert.equal(rootRedirect.status, 303);
  assert.equal(rootRedirect.headers.get('location'), '/login');

  for (const path of ['/api/dashboard', '/dashboard.js']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 401);
    assert.match(response.headers.get('www-authenticate'), /^Basic realm/);
  }
  assert.equal((await submit(base, form, {})).status, 401);
  assert.equal((await fetch(base + '/api/dashboard', { headers: { authorization: 'Basic bm90LXZhbGlk' } })).status, 401);
  const response = await fetch(base + '/api/dashboard', { headers: { authorization } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const contacts = (await response.json()).contacts;
  assert.equal(contacts.length, 2);
  assert.ok(contacts.every(contact => !Object.hasOwn(contact, 'whatsapp')));
});

test('halaman login membuat sesi dan logout menghapus sesi', async t => {
  const base = await serve(t, liveConfig);
  const loginPage = await fetch(base + '/login');
  assert.equal(loginPage.status, 200);
  assert.match(await loginPage.text(), /Masuk Operator/);

  const invalid = await fetch(base + '/login', {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({ username: operator.username, password: 'salah' }),
  });
  assert.equal(invalid.status, 303);
  assert.equal(invalid.headers.get('location'), '/login?error=1');
  assert.equal(invalid.headers.get('set-cookie'), null);

  const valid = await fetch(base + '/login', {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({ username: operator.username, password: operator.password }),
  });
  assert.equal(valid.status, 303);
  assert.equal(valid.headers.get('location'), '/');
  const cookieHeader = valid.headers.get('set-cookie');
  assert.match(cookieHeader, /^jamaah_session=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=43200$/);
  const cookie = cookieHeader.split(';')[0];

  assert.equal((await fetch(base + '/login', { headers: { cookie }, redirect: 'manual' })).status, 303);
  assert.equal((await fetch(base + '/api/dashboard', { headers: { cookie } })).status, 200);
  assert.equal((await submit(base, form, { cookie })).status, 303);

  const logout = await fetch(base + '/logout', {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie },
  });
  assert.equal(logout.status, 303);
  assert.equal(logout.headers.get('location'), '/login?logged_out=1');
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await fetch(base + '/api/dashboard', { headers: { cookie } })).status, 401);
});

test('beberapa akun lokal dapat masuk dan konfigurasi akun tunggal tetap berfungsi', async t => {
  const secondOperator = { username: 'operator-kedua-test', password: 'uji' };
  const base = await serve(t, { ...liveConfig, operators: [operator, secondOperator] });
  for (const account of [operator, secondOperator]) {
    const token = 'Basic ' + Buffer.from(account.username + ':' + account.password).toString('base64');
    const headers = { authorization: token };
    assert.equal((await fetch(base, { headers })).status, 200);
    assert.equal((await submit(base, form, headers)).status, 303);
  }
  await assert.doesNotReject(createDashboard({ ...liveConfig, operators: [operator, secondOperator] }, { requireHttps: true }));
  await assert.rejects(createDashboard({ ...liveConfig, operators: [operator, operator] }));

  const { operators, ...legacyConfig } = liveConfig;
  const legacy = await serve(t, { ...legacyConfig, operator });
  assert.equal((await fetch(legacy, { headers: { authorization } })).status, 200);
});

test('tautan mempertahankan karakter khusus dan menyesuaikan sapaan', async t => {
  const base = await serve(t, liveConfig);
  const response = await submit(base, form);
  assert.equal(response.status, 303);
  const draft = new URL(response.headers.get('location'));
  assert.equal(draft.origin, 'https://wa.me');
  assert.equal(draft.pathname, '/6280000000001');
  const message = draft.searchParams.get('text');
  assert.match(message, /Yth\. Ibu Rina Contoh\nDekan Fakultas Contoh\n\nMohon/);
  assert.match(message, /Selasa, 8 Desember 2026\nWaktu: 12:15 WIB\nTempat: Masjid Contoh & Aula\nCatatan: Baris satu\?\nBaris dua \+ #standby/);
  assert.doesNotMatch(message, /Kontak Contoh A|\r/);

  const optional = new URLSearchParams(form);
  optional.set('recipientId', 'demo-2');
  optional.delete('notes');
  const second = new URL((await submit(base, optional)).headers.get('location'));
  assert.equal(second.pathname, '/6280000000002');
  assert.match(second.searchParams.get('text'), /Yth\. Bapak\/Ibu Dekan\n\nMohon/);
  assert.doesNotMatch(second.searchParams.get('text'), /Catatan:|\nDekan /);
});

test('endpoint menolak data yang kurang dan permintaan lintas situs', async t => {
  const base = await serve(t, liveConfig);
  assert.equal((await submit(base, new URLSearchParams({ recipientId: 'demo-1' }))).status, 400);
  const unknown = new URLSearchParams(form);
  unknown.set('recipientId', 'unknown');
  assert.equal((await submit(base, unknown)).status, 400);
  assert.equal((await submit(base, form, { authorization, 'sec-fetch-site': 'cross-site' })).status, 403);
});

test('mode demo memblokir tautan di server', async t => {
  const base = await serve(t, demoConfig);
  const response = await submit(base, form);
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('location'), null);
});

test('mode produksi memerlukan HTTPS dari reverse proxy', async t => {
  const base = await serve(t, liveConfig, { requireHttps: true });
  assert.equal((await fetch(base, { headers: { authorization } })).status, 403);
  const headers = { authorization, 'x-forwarded-proto': 'https' };
  assert.equal((await fetch(base, { headers })).status, 200);
  assert.equal((await submit(base, form, headers)).status, 303);
});
