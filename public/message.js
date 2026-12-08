export const prayers = ['Subuh', 'Zuhur', 'Asar', 'Magrib', 'Isya'];
export const limits = { location: 150, notes: 500 };

const jakartaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const eventDate = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

export function todayInJakarta(now = new Date()) {
  const parts = Object.fromEntries(jakartaDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}

export function normalizeWhatsApp(number) {
  const compact = number.replace(/[ -]/g, '');
  if (!/^(?:0|\+?62)8\d{7,11}$/.test(compact)) {
    throw new Error('Nomor WhatsApp Indonesia tidak valid.');
  }
  return compact.replace(/^(?:0|\+?62)/, '62');
}

export function formatDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return null;
  const instant = new Date(date + 'T00:00:00+07:00');
  if (Number.isNaN(instant.valueOf()) || todayInJakarta(instant) !== date) return null;
  return eventDate.format(instant);
}

export function validateDetails(input) {
  const prayer = input.get('prayer') ?? '';
  const date = input.get('date') ?? '';
  const time = input.get('time') ?? '';
  const location = input.get('location')?.trim() ?? '';
  const notes = input.get('notes')?.trim() ?? '';
  const errors = {};
  const dateLabel = formatDate(date);

  if (!prayers.includes(prayer)) errors.prayer = 'Pilih salat.';
  if (!dateLabel) errors.date = 'Masukkan tanggal yang valid.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) errors.time = 'Masukkan jam yang valid.';
  if (!location) errors.location = 'Isi lokasi salat.';
  else if (location.length > limits.location) errors.location = 'Gunakan maksimal 150 karakter.';
  if (notes.length > limits.notes) errors.notes = 'Gunakan maksimal 500 karakter.';

  if (Object.keys(errors).length) return { errors };

  return { errors, details: { prayer, dateLabel, time, location, notes } };
}

export function composeMessage(contact, details) {
  const greeting = ['Yth. ' + (contact.officialRecipient || 'Bapak/Ibu Dekan')];
  if (contact.officialFaculty) greeting.push('Dekan ' + contact.officialFaculty);
  const schedule = [
    'Hari, tanggal: ' + details.dateLabel,
    'Waktu: ' + details.time + ' WIB',
    'Tempat: ' + details.location,
  ];
  if (details.notes) schedule.push('Catatan: ' + details.notes);

  return [
    'Assalamu’alaikum warahmatullahi wabarakatuh.',
    greeting.join('\n'),
    'Mohon bantuan Bapak/Ibu untuk mengoordinasikan penyampaian pengingat melalui para Ketua Program Studi kepada dosen, staf, dan mahasiswa agar mengikuti salat ' + details.prayer + ' berjamaah.',
    schedule.join('\n'),
    'Terima kasih atas bantuan dan kerja sama Bapak/Ibu.',
    'Wassalamu’alaikum warahmatullahi wabarakatuh.',
    'Bidang Ketakmiran\nLPPAI UNISDA',
  ].join('\n\n');
}
