import { composeMessage, formatDate, prayers, todayInJakarta, validateDetails } from './message.js';

const form = document.querySelector('#reminder');
const list = document.querySelector('#contacts');
const copyButton = document.querySelector('#copy');
const status = document.querySelector('#status');
const preview = document.querySelector('#message');
const dateLabel = document.querySelector('#date-label');
const template = document.querySelector('#contact-card');
const cards = new Map();
let selected;
let showErrors = false;

for (const prayer of prayers) form.elements.prayer.add(new Option(prayer, prayer, false, prayer === 'Zuhur'));
form.elements.date.value = todayInJakarta();

function render() {
  const { details, errors } = validateDetails(new FormData(form));
  dateLabel.textContent = formatDate(form.elements.date.value) ?? '';
  for (const field of ['prayer', 'date', 'time', 'location', 'notes']) {
    const error = document.querySelector('#error-' + field);
    error.textContent = showErrors ? errors[field] ?? '' : '';
    error.hidden = !error.textContent;
    form.elements[field].setAttribute('aria-invalid', String(!error.hidden));
  }

  const message = selected && details ? composeMessage(selected, details) : '';
  preview.textContent = message;
  preview.hidden = !message;
  document.querySelector('#preview-empty').hidden = Boolean(message);
  copyButton.disabled = !message;
  return errors;
}

function select(contact) {
  if (selected) cards.get(selected.id).setAttribute('aria-pressed', 'false');
  selected = contact;
  cards.get(contact.id).setAttribute('aria-pressed', 'true');
  document.querySelector('#preview-target').textContent = 'Untuk ' + contact.contactLabel;
  status.textContent = '';
  return render();
}

async function loadContacts() {
  try {
    const response = await fetch('/api/dashboard');
    if (!response.ok) throw new Error();
    const { demo, contacts } = await response.json();
    document.querySelector('#demo').hidden = !demo;
    for (const contact of contacts) {
      const card = template.content.cloneNode(true);
      const selectButton = card.querySelector('.contact-select');
      const openButton = card.querySelector('.primary');
      card.querySelector('.avatar').textContent = contact.contactLabel.trim().slice(0, 1).toLocaleUpperCase('id-ID');
      card.querySelector('.contact-name').textContent = contact.contactLabel;
      const unit = card.querySelector('.contact-unit');
      unit.textContent = contact.listedUnit;
      unit.hidden = !contact.listedUnit;
      selectButton.addEventListener('click', () => select(contact));
      openButton.value = contact.id;
      openButton.disabled = demo;
      openButton.setAttribute('aria-label', 'Buka WhatsApp untuk ' + contact.contactLabel);
      cards.set(contact.id, selectButton);
      list.append(card);
    }

    form.addEventListener('submit', (event) => {
      const contact = contacts.find(({ id }) => id === event.submitter?.value);
      if (demo || !contact) {
        event.preventDefault();
        return;
      }
      showErrors = true;
      const errors = select(contact);
      const firstInvalid = form.querySelector('[aria-invalid="true"]');
      if (Object.keys(errors).length) {
        event.preventDefault();
        firstInvalid.focus();
      }
    });

    select(contacts[0]);
  } catch {
    document.querySelector('#load-error').hidden = false;
  } finally {
    list.setAttribute('aria-busy', 'false');
  }
}

form.addEventListener('input', () => {
  status.textContent = '';
  render();
});

copyButton.addEventListener('click', async () => {
  const message = preview.textContent;
  try {
    await navigator.clipboard.writeText(message);
    if (message === preview.textContent) status.textContent = 'Pesan disalin.';
  } catch {
    if (message !== preview.textContent) return;
    const range = document.createRange();
    range.selectNodeContents(preview);
    preview.focus();
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    status.textContent = 'Salin teks yang dipilih secara manual.';
  }
});

render();
loadContacts();
