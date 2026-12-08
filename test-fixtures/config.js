import { readFileSync } from 'node:fs';

const demo = JSON.parse(readFileSync(new URL('../config/operator.example.json', import.meta.url), 'utf8'));

export const operator = { username: 'operator-uji', password: 'khusus-otomasi-fiktif-2026' };
export const demoConfig = { ...demo, operators: [operator] };
export const liveConfig = {
  ...demoConfig,
  mode: 'live',
  contacts: [
    {
      ...demo.contacts[0],
      officialRecipient: 'Ibu Rina Contoh',
      officialFaculty: 'Fakultas Contoh',
      whatsapp: '+62 800-0000-0001',
    },
    demo.contacts[1],
  ],
};
