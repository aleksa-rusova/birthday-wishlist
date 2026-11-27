import { createClient } from '@supabase/supabase-js';
import wishlist from './wishlist.json';

export const isDemo = import.meta.env.MODE !== 'live';
export const isBankPreview = import.meta.env.MODE === 'bank-preview';
export const demoStorageKey = isBankPreview ? 'birthday-wishlist-bank-preview' : 'birthday-wishlist-preview-v2';

const client = isDemo ? null : createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  { auth: { detectSessionInUrl: false } },
);

async function rpc(name, parameters) {
  const { data, error } = await client.rpc(`wishlist_${name}`, parameters);
  if (error) throw error;
  return data;
}

function demoState() {
  try {
    const saved = JSON.parse(localStorage.getItem(demoStorageKey));
    if (saved) return saved;
  } catch {
    // Keep the demo catalog readable when browser storage is unavailable.
  }
  return {
    reservations: [],
    transfers: [],
    fundBanks: [...__PREVIEW_BANKS__],
  };
}

function saveDemo(update) {
  const run = () => {
    const state = demoState();
    const result = update(state);
    localStorage.setItem(demoStorageKey, JSON.stringify(state));
    return result;
  };
  return navigator.locks ? navigator.locks.request(demoStorageKey, run) : Promise.resolve().then(run);
}

export async function getCatalog(tokens) {
  if (!isDemo) return rpc('catalog', { p_tokens: tokens });
  const state = demoState();
  return wishlist.map((gift) => {
    const booking = state.reservations.find(({ giftId }) => giftId === gift.id);
    const banks = (state.fundBanks ?? []).filter(({ giftId }) => giftId === gift.id);
    return {
      ...gift, reserved: Boolean(booking), mine: Boolean(booking && tokens.includes(booking.token)),
      ...previewProgress(gift.id, banks, state.transfers),
      banks: banks.filter(({ url }) => url).map(({ bank, url }) => ({ bank, url })),
    };
  });
}

function previewProgress(giftId, banks, transfers) {
  const reconciled = banks.filter(({ received }) => received != null);
  const checkedAt = reconciled.map((entry) => entry.checkedAt).sort().at(-1) ?? null;
  const collected = reconciled.length ? reconciled.reduce((sum, entry) => sum + entry.received, 0)
    : transfers.filter((entry) => entry.giftId === giftId && entry.status === 'confirmed')
      .reduce((sum, entry) => sum + entry.confirmedAmount, 0);
  return { collected, checkedAt };
}

export async function reserveGift(giftId, token) {
  if (!isDemo) return rpc('reserve', { p_gift: giftId, p_token: token });
  return saveDemo((state) => {
    const gift = wishlist.find(({ id, kind }) => id === giftId && kind === 'reserve');
    if (!gift) throw new Error('gift_unavailable');
    const current = state.reservations.find((booking) => booking.giftId === giftId);
    if (current) return current.token === token;
    const banks = (state.fundBanks ?? []).filter((entry) => entry.giftId === giftId);
    if (gift.amount != null && previewProgress(giftId, banks, state.transfers).collected >= gift.amount) return false;
    state.reservations.push({ id: crypto.randomUUID(), giftId, token, createdAt: new Date().toISOString() });
    return true;
  });
}

export async function releaseGift(giftId, token) {
  if (!isDemo) return rpc('release', { p_gift: giftId, p_token: token });
  return saveDemo((state) => {
    state.reservations = state.reservations.filter((booking) => booking.giftId !== giftId || booking.token !== token);
  });
}

export async function adminSession() {
  if (isDemo) return true;
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return Boolean(data.session);
}

export async function signIn(email, password) {
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signOut() {
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export async function adminData() {
  if (!isDemo) return rpc('admin_data');
  const state = demoState();
  const withTitle = (record) => ({ ...record, title: wishlist.find(({ id }) => id === record.giftId)?.title ?? record.giftId });
  return {
    reservations: state.reservations.map(withTitle).reverse(),
    transfers: state.transfers.map(withTitle).reverse(),
    funds: wishlist.map(({ id, title, amount }) => {
      const banks = (state.fundBanks ?? []).filter(({ giftId }) => giftId === id);
      return { id, title, amount, banks, ...previewProgress(id, banks, state.transfers) };
    }),
  };
}

export async function saveFundBank(giftId, bank, { url, received, previous }) {
  if (!isDemo) return rpc('admin_save_bank', {
    p_gift: giftId, p_bank: bank, p_url: url, p_received: received, p_previous: previous,
  });
  return saveDemo((state) => {
    state.fundBanks ??= [];
    const index = state.fundBanks.findIndex((entry) => entry.giftId === giftId && entry.bank === bank);
    const existing = state.fundBanks[index];
    if ((existing?.url ?? null) === url && (existing?.received ?? null) === received) return true;
    if ((existing?.updatedAt ?? null) !== previous) return false;
    const updatedAt = new Date().toISOString();
    const checkedAt = received == null ? null : (existing?.received === received ? existing.checkedAt : updatedAt);
    const replacement = { giftId, bank, url, received, updatedAt, checkedAt };
    if (index === -1) state.fundBanks.push(replacement);
    else state.fundBanks[index] = replacement;
    return true;
  });
}

export async function adminRelease(id) {
  if (!isDemo) return rpc('admin_release', { p_reservation: id });
  return saveDemo((state) => {
    const activeCount = state.reservations.length;
    state.reservations = state.reservations.filter((booking) => booking.id !== id);
    return state.reservations.length !== activeCount;
  });
}
