import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { composeMessage, normalizeWhatsApp, validateDetails } from '../public/message.js';

const root = new URL('../', import.meta.url);
const staticFiles = new Map([
  ['/', ['public/index.html', 'text/html']],
  ['/login', ['public/login.html', 'text/html']],
  ['/login.js', ['public/login.js', 'text/javascript']],
  ['/dashboard.js', ['public/dashboard.js', 'text/javascript']],
  ['/message.js', ['public/message.js', 'text/javascript']],
  ['/dashboard.css', ['public/dashboard.css', 'text/css']],
]);
const publicRoutes = new Set(['/login', '/login.js', '/dashboard.css']);
const SESSION_COOKIE = 'jamaah_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export function parseConfig(config, { requireStrongPasswords = false } = {}) {
  const { mode, contacts } = config;
  const operators = config.operators ?? [config.operator];
  const passwordPattern = requireStrongPasswords ? /^[!-~]{20,128}$/ : /^[!-~]{1,128}$/;
  if (!['live', 'demo'].includes(mode) || !Array.isArray(operators) || operators.length === 0 ||
      operators.some(operator => typeof operator?.username !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(operator.username) ||
        typeof operator.password !== 'string' || !passwordPattern.test(operator.password)) ||
      new Set(operators.map(({ username }) => username)).size !== operators.length) {
    throw new Error('Isi mode dan kredensial operator yang valid di konfigurasi privat.');
  }
  if (!Array.isArray(contacts) || contacts.length === 0) throw new Error('Isi daftar kontak.');
  const ids = new Set();
  const parsedContacts = contacts.map((contact, index) => {
    const { id, contactLabel, listedUnit, officialRecipient, officialFaculty, whatsapp } = contact;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || ids.has(id) ||
        typeof contactLabel !== 'string' || !contactLabel.trim() ||
        [listedUnit, officialRecipient, officialFaculty, whatsapp].some(value => typeof value !== 'string')) {
      throw new Error('Konfigurasi kontak ke-' + (index + 1) + ' tidak valid.');
    }
    ids.add(id);
    return {
      id, contactLabel: contactLabel.trim(), listedUnit: listedUnit.trim(),
      officialRecipient: officialRecipient.trim(), officialFaculty: officialFaculty.trim(),
      whatsapp: normalizeWhatsApp(whatsapp),
    };
  });

  return { mode, operators, contacts: parsedContacts };
}

const digest = (value) => createHash('sha256').update(value).digest();

function parseCookie(header, name) {
  if (typeof header !== 'string' || !header) return '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return '';
}

function sessionCookieHeader(value, { requireHttps = false, maxAge } = {}) {
  const parts = [`${SESSION_COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (typeof maxAge === 'number') parts.push(`Max-Age=${maxAge}`);
  if (requireHttps) parts.push('Secure');
  return parts.join('; ');
}

function send(response, status, body, contentType = 'text/plain', headers = {}) {
  response.writeHead(status, { 'Content-Type': contentType + '; charset=utf-8', ...headers });
  response.end(body);
}

async function readForm(request) {
  const chunks = [];
  let bytes = 0;
  let tooLarge = false;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 8192) tooLarge = true;
    if (!tooLarge) chunks.push(chunk);
  }
  if (tooLarge) return null;
  const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  // Textareas submitted by HTML forms use CRLF. Match the browser preview.
  for (const [key, value] of form) form.set(key, value.replaceAll('\r\n', '\n'));
  return form;
}

export async function createDashboard(config, { requireHttps = false } = {}) {
  const { mode, operators, contacts } = parseConfig(config, { requireStrongPasswords: requireHttps });
  const authorizations = operators.map(({ username, password }) => digest(username + ':' + password));
  const sessions = new Map();
  const dashboard = JSON.stringify({
    demo: mode === 'demo',
    contacts: contacts.map(({ whatsapp, ...contact }) => contact),
  });
  const assets = new Map(await Promise.all([...staticFiles].map(async ([route, [file, type]]) =>
    [route, [await readFile(new URL(file, root)), type]]
  )));

  function verifyCredentials(presented) {
    const presentedDigest = digest(presented);
    let authorized = false;
    for (const authorization of authorizations) {
      if (timingSafeEqual(presentedDigest, authorization)) authorized = true;
    }
    return authorized;
  }

  function hasValidSession(request) {
    const token = parseCookie(request.headers.cookie, SESSION_COOKIE);
    if (!token) return false;
    const key = digest(token).toString('base64');
    const session = sessions.get(key);
    if (!session) return false;
    if (session.expiresAt <= Date.now()) {
      sessions.delete(key);
      return false;
    }
    return true;
  }

  function isAuthorized(request) {
    if (hasValidSession(request)) return true;
    const header = request.headers.authorization ?? '';
    if (!/^Basic [A-Za-z0-9+/]+={0,2}$/i.test(header)) return false;
    return verifyCredentials(Buffer.from(header.slice(6), 'base64'));
  }

  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'");

    if (requireHttps && request.headers['x-forwarded-proto'] !== 'https') {
      return send(response, 403, 'Gunakan HTTPS.');
    }

    const route = request.url.split('?')[0];
    const authorized = isAuthorized(request);

    if (request.method === 'POST' && route === '/login') {
      if (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin') {
        return send(response, 403, 'Masuk dari halaman login.');
      }
      if (request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') {
        return send(response, 415, 'Format formulir tidak didukung.');
      }
      const form = await readForm(request);
      if (!form) return send(response, 413, 'Formulir terlalu besar.');
      const username = form.get('username') ?? '';
      const password = form.get('password') ?? '';
      if (!verifyCredentials(username + ':' + password)) {
        return send(response, 303, '', 'text/plain', { Location: '/login?error=1' });
      }
      const now = Date.now();
      if (sessions.size > 100) {
        for (const [key, session] of sessions) {
          if (session.expiresAt <= now) sessions.delete(key);
        }
      }
      const token = randomBytes(32).toString('base64url');
      sessions.set(digest(token).toString('base64'), { username, expiresAt: now + SESSION_TTL_MS });
      return send(response, 303, '', 'text/plain', {
        Location: '/',
        'Set-Cookie': sessionCookieHeader(token, { requireHttps, maxAge: SESSION_TTL_MS / 1000 }),
      });
    }

    if (request.method === 'POST' && route === '/logout') {
      if (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin') {
        return send(response, 403, 'Keluar dari dashboard.');
      }
      const token = parseCookie(request.headers.cookie, SESSION_COOKIE);
      if (token) sessions.delete(digest(token).toString('base64'));
      return send(response, 303, '', 'text/plain', {
        Location: '/login?logged_out=1',
        'Set-Cookie': sessionCookieHeader('', { requireHttps, maxAge: 0 }),
      });
    }

    if (!authorized) {
      if (request.method === 'GET' && publicRoutes.has(route)) {
        const [body, type] = assets.get(route);
        return send(response, 200, body, type);
      }
      if (request.method === 'GET' && route === '/') {
        return send(response, 303, '', 'text/plain', { Location: '/login' });
      }
      return send(response, 401, 'Autentikasi operator diperlukan.', 'text/plain', {
        'WWW-Authenticate': 'Basic realm="LPPAI UNISDA", charset="UTF-8"',
      });
    }

    if (request.method === 'GET' && route === '/login') {
      return send(response, 303, '', 'text/plain', { Location: '/' });
    }
    if (request.method === 'GET' && assets.has(route)) {
      const [body, type] = assets.get(route);
      return send(response, 200, body, type);
    }
    if (request.method === 'GET' && route === '/api/dashboard') {
      return send(response, 200, dashboard, 'application/json');
    }
    if (request.method !== 'POST' || route !== '/api/whatsapp') {
      return send(response, 404, 'Halaman tidak ditemukan.');
    }

    if (mode === 'demo') return send(response, 403, 'WhatsApp dinonaktifkan dalam mode demo.');
    if (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin') {
      return send(response, 403, 'Buka draf dari dashboard.');
    }
    if (request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') {
      return send(response, 415, 'Format formulir tidak didukung.');
    }

    try {
      const form = await readForm(request);
      if (!form) return send(response, 413, 'Formulir terlalu besar.');
      const contact = contacts.find(({ id }) => id === form.get('recipientId'));
      const { details } = validateDetails(form);
      if (!contact || !details) return send(response, 400, 'Periksa detail pengingat dan penerima.');
      const draft = 'https://wa.me/' + contact.whatsapp + '?text=' + encodeURIComponent(composeMessage(contact, details));
      return send(response, 303, '', 'text/plain', { Location: draft });
    } catch {
      return send(response, 400, 'Formulir tidak dapat dibaca.');
    }
  });
}

async function main() {
  const path = process.env.JAMAAH_CONFIG || new URL('config/operator.local.json', root);
  const config = JSON.parse(await readFile(path, 'utf8'));
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT harus antara 1 dan 65535.');
  const server = await createDashboard(config, { requireHttps: process.env.NODE_ENV === 'production' });
  server.listen(port, '127.0.0.1', () => console.log('Dashboard aktif di 127.0.0.1:' + port));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    if (error instanceof SyntaxError) console.error('JSON konfigurasi operator tidak valid.');
    else if (error.code === 'ENOENT') console.error('Siapkan config/operator.local.json atau atur JAMAAH_CONFIG.');
    else console.error(error.message);
    process.exitCode = 1;
  });
}
