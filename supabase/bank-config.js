import { readFile } from 'node:fs/promises';

const localConfig = new URL('../.env.bank-links.local.json', import.meta.url);
const bankCodes = new Set(['sber', 'tbank', 'vtb', 'alfa']);

export async function readBankConfig(catalog) {
  const { giftId, banks } = JSON.parse(await readFile(localConfig, 'utf8'));
  if (!catalog.some(({ id, kind }) => id === giftId && kind === 'fund')) {
    throw new Error('В локальных настройках банков укажи ID карточки сбора.');
  }
  const entries = Object.entries(banks ?? {});
  if (!entries.length || entries.some(([bank, url]) => (
    !bankCodes.has(bank) || typeof url !== 'string' || /\s/.test(url) || URL.parse(url)?.protocol !== 'https:'
  ))) {
    throw new Error('В локальных настройках банков нужны названия банков и HTTPS-ссылки.');
  }
  return entries.map(([bank, url]) => ({ giftId, bank, url }));
}
