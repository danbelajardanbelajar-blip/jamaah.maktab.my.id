import { once } from 'node:events';
import { expect, test } from '@playwright/test';
import { createDashboard } from '../src/server.js';
import { demoConfig, liveConfig, operator } from '../test-fixtures/config.js';

async function serve(config, use) {
  const server = await createDashboard(config);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await use('http://127.0.0.1:' + server.address().port);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

async function login(page, base) {
  await page.goto(base);
  await page.getByLabel('Nama pengguna').fill(operator.username);
  await page.getByLabel('Kata sandi').fill(operator.password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(base + '/');
}

test('mengisi, memilih penerima, menyalin, dan membuka draf yang sesuai', async ({ context, page }) => {
  await serve(liveConfig, async base => {
    let draft;
    let interceptDraft;
    const intercepted = new Promise(resolve => { interceptDraft = resolve; });
    await context.route('https://wa.me/**', route => route.abort());
    await context.route(base + '/api/whatsapp', async route => {
      const response = await route.fetch({ maxRedirects: 0 });
      const location = response.headers().location;
      if (response.status() === 303 && location) draft = new URL(location);
      await route.fulfill({ status: 200, body: 'Navigasi dicegat oleh pengujian.' });
      interceptDraft();
    });

    await login(page, base);
    const first = page.getByRole('button', { name: /Buka WhatsApp untuk Kontak Contoh A/ });
    const second = page.getByRole('button', { name: /Buka WhatsApp untuk Kontak Contoh B/ });
    const firstCard = page.getByRole('button', { name: /Kontak Contoh A Unit Contoh/ });
    const secondCard = page.getByRole('button', { name: 'Kontak Contoh B', exact: true });
    await expect(first).toBeEnabled();
    await expect(page.getByLabel('Salat', { exact: true })).toHaveValue('Zuhur');
    await expect(page.getByLabel('Lokasi')).toHaveValue('Masjid KH Soefyan AW');
    await first.click();
    await expect(page.getByText('Masukkan jam yang valid.')).toBeVisible();
    await expect(page.getByLabel('Jam (WIB)')).toBeFocused();

    await page.getByLabel('Tanggal', { exact: true }).fill('2026-12-08');
    await page.getByLabel('Jam (WIB)').fill('12:15');
    await page.getByLabel('Lokasi').fill('Masjid Contoh & Aula');
    await page.getByLabel('Catatan').fill('Baris satu?\nBaris dua + #standby');
    await expect(page.getByText('Selasa, 8 Desember 2026', { exact: true })).toBeVisible();
    await expect(page.locator('#message')).toContainText('Yth. Ibu Rina Contoh');

    await secondCard.focus();
    await page.keyboard.press('Enter');
    await expect(secondCard).toBeFocused();
    await expect(secondCard).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Tanggal', { exact: true })).toHaveValue('2026-12-08');
    await expect(page.getByLabel('Jam (WIB)')).toHaveValue('12:15');
    await expect(page.getByLabel('Lokasi')).toHaveValue('Masjid Contoh & Aula');
    await expect(page.getByLabel('Catatan')).toHaveValue('Baris satu?\nBaris dua + #standby');
    await expect(page.locator('#message')).toContainText('Yth. Bapak/Ibu Dekan');
    await expect(page.locator('#message')).not.toContainText('Dekan Fakultas');

    await firstCard.click();
    await page.getByRole('button', { name: 'Salin Pesan' }).click();
    await expect(page.getByRole('status')).toHaveText('Pesan disalin.');
    const readClipboard = async () => (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n');
    expect(await readClipboard()).toBe(await page.locator('#message').textContent());

    // Open B directly from A's preview, then confirm the redirect and clipboard match B.
    const popupPromise = context.waitForEvent('page');
    await second.click();
    const popup = await popupPromise;
    await intercepted;
    await expect(page.locator('#preview-target')).toHaveText('Untuk Kontak Contoh B');
    await expect(secondCard).toHaveAttribute('aria-pressed', 'true');
    const message = await page.locator('#message').textContent();
    expect(draft.pathname).toBe('/6280000000002');
    expect(draft.searchParams.get('text')).toBe(message);
    await popup.close();
    await page.getByRole('button', { name: 'Salin Pesan' }).click();
    await expect(page.getByRole('status')).toHaveText('Pesan disalin.');
    expect(await readClipboard()).toBe(message);

    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(widths[0]).toBeLessThanOrEqual(widths[1]);
  });
});

test('mode demo tetap menampilkan kontak dengan tombol nonaktif', async ({ page }) => {
  await serve(demoConfig, async base => {
    await login(page, base);
    await expect(page.getByText(/Mode demo/)).toBeVisible();
    const buttons = page.getByRole('button', { name: /Buka WhatsApp/ });
    await expect(buttons).toHaveCount(2);
    for (const button of await buttons.all()) await expect(button).toBeDisabled();
  });
});

test('halaman login memvalidasi kredensial, masuk ke dashboard, dan keluar', async ({ browser }) => {
  await serve(liveConfig, async base => {
    const context = await browser.newContext({ httpCredentials: undefined });
    const page = await context.newPage();
    try {
      await page.goto(base);
      await expect(page).toHaveURL(base + '/login');
      await expect(page.getByRole('heading', { name: 'Masuk Operator' })).toBeVisible();

      await page.getByLabel('Nama pengguna').fill(operator.username);
      await page.getByLabel('Kata sandi').fill('kata-sandi-salah');
      await page.getByRole('button', { name: 'Masuk' }).click();
      await expect(page.getByText('Nama pengguna atau kata sandi tidak valid. Silakan coba lagi.')).toBeVisible();

      const passwordInput = page.getByLabel('Kata sandi');
      const toggle = page.getByRole('button', { name: 'Tampilkan' });
      await toggle.click();
      await expect(passwordInput).toHaveAttribute('type', 'text');
      await expect(page.getByRole('button', { name: 'Sembunyikan' })).toBeVisible();

      await page.getByLabel('Nama pengguna').fill(operator.username);
      await passwordInput.fill(operator.password);
      await page.getByRole('button', { name: 'Masuk' }).click();
      await expect(page).toHaveURL(base + '/');
      await expect(page.getByRole('button', { name: /Buka WhatsApp untuk Kontak Contoh A/ })).toBeEnabled();

      await page.getByRole('button', { name: 'Keluar' }).click();
      await expect(page).toHaveURL(base + '/login');
      await expect(page.getByText('Anda telah keluar dari dashboard.')).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
