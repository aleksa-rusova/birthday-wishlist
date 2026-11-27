import '@fontsource-variable/golos-text';
import './styles.css';

const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const calendar = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' });

export const rubles = (kopecks) => money.format(kopecks / 100);
export const timestamp = (value) => calendar.format(new Date(value));
export const MAX_AMOUNT = 100_000_000;
export const BANKS = [
  { bank: 'sber', label: 'Сбер' },
  { bank: 'tbank', label: 'Т-Банк' },
  { bank: 'vtb', label: 'ВТБ' },
  { bank: 'alfa', label: 'Альфа-Банк' },
];

export function parseAmount(value) {
  const trimmed = value.trim().replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole, fraction = ''] = trimmed.split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return amount <= MAX_AMOUNT ? amount : null;
}

export function element(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : String(value));
  }
  node.append(...children.filter((child) => child != null));
  return node;
}

export function button(text, { style = 'primary', onClick, ...attrs } = {}) {
  return element('button', { type: 'button', class: `button ${style}`, onclick: onClick, ...attrs }, text);
}

export function httpsLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function assetUrl(value) {
  return httpsLink(value) ?? (/^images\/[\w-]+\.(webp|jpg|jpeg|png|avif)$/i.test(value)
    ? `${import.meta.env.BASE_URL}${value}`
    : `${import.meta.env.BASE_URL}images/sketch-hero.webp`);
}

export function outsideLink(label, href, style = 'primary', onClick) {
  return element('a', { class: `button ${style}`, href, target: '_blank', rel: 'noopener noreferrer', onclick: onClick }, label);
}

export function putLocal(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function getLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
