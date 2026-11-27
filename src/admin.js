import { BANKS, button, element, httpsLink, parseAmount, rubles, timestamp } from './ui.js';
import { adminData, adminRelease, adminSession, demoStorageKey, isDemo, saveFundBank, signIn, signOut } from './store.js';

const status = document.querySelector('#admin-status');
const login = document.querySelector('#login');
const content = document.querySelector('#admin-content');
const funds = document.querySelector('#funds');
const reservations = document.querySelector('#reservations');
const historyPanel = document.querySelector('#history-panel');
const history = document.querySelector('#history');
const logout = document.querySelector('#logout');
const refresh = document.querySelector('#admin-refresh');
let busy = false;
let loadVersion = 0;

document.querySelector('#demo-tag').hidden = !isDemo;
logout.hidden = isDemo;

function notify(message = '') {
  status.hidden = !message;
  status.textContent = message;
}

function entry(title, note, metadata) {
  return element('div', {},
    element('h3', {}, title),
    note ? element('p', {}, note) : null,
    element('p', { class: 'help' }, metadata),
  );
}

function bankForm(fund, bank, openKey) {
  const current = fund.banks.find((record) => record.bank === bank.bank);
  const key = `${fund.id}-${bank.bank}`;
  const link = element('input', {
    type: 'url', name: 'url', placeholder: 'https://', value: current?.url ?? '', autocomplete: 'off',
  });
  const amount = element('input', {
    name: 'amount', type: 'text', inputmode: 'decimal', maxlength: 10,
    value: current?.received == null ? '' : String(current.received / 100).replace('.', ','),
  });
  link.addEventListener('input', () => link.setCustomValidity(''));
  amount.addEventListener('input', () => amount.setCustomValidity(''));
  const save = button('Сохранить', { type: 'submit' });
  return element('details', { class: 'admin-bank', name: 'bank-settings', 'data-bank-key': key, open: key === openKey },
    element('summary', {}, bank.label,
      element('span', { class: 'bank-summary' }, current?.received == null
        ? (current?.url ? 'Ссылка добавлена' : 'Настроить')
        : rubles(current.received))),
    element('form', {
      class: 'admin-bank-fields',
      onsubmit: (event) => {
        event.preventDefault();
        const url = httpsLink(link.value.trim());
        const received = parseAmount(amount.value);
        if (link.value.trim() && !url) {
          link.setCustomValidity('Укажи ссылку, которая начинается с https://.');
          link.reportValidity();
          return;
        }
        if (amount.value.trim() && received === null) {
          amount.setCustomValidity('Укажи сумму в рублях с точностью до копеек.');
          amount.reportValidity();
          return;
        }
        void update(save, () => saveFundBank(fund.id, bank.bank, {
          url, received, previous: current?.updatedAt ?? null,
        }), 'Сбор обновлён.');
      },
    },
    element('label', {}, 'Ссылка на сбор', link),
    element('label', { class: 'admin-amount' }, 'Получено, ₽', amount),
    save),
  );
}

function fundRow(fund, openKey) {
  const total = `Собрано ${rubles(fund.collected)}${fund.amount == null ? '' : ` из ${rubles(fund.amount)}`}`;
  const open = openKey ? openKey.startsWith(`${fund.id}-`) : fund.id === 'birthday-fund';
  return element('details', { class: 'admin-fund', name: 'fund-settings', open },
    element('summary', {}, fund.title),
    element('p', {}, total),
    ...BANKS.map((bank) => bankForm(fund, bank, openKey)));
}

function reservationRow(reservation) {
  const release = button('Снять бронь', {
    style: 'secondary',
    onClick: () => {
      if (window.confirm(`Снять бронь «${reservation.title}»?`)) {
        void update(release, () => adminRelease(reservation.id), 'Бронь снята.');
      }
    },
  });
  return element('article', { class: 'admin-row' },
    entry(reservation.title, null, `${timestamp(reservation.createdAt)} МСК`),
    release,
  );
}

function historyRow(transfer) {
  let label = `Отметка на ${rubles(transfer.amount)}`;
  if (transfer.status === 'confirmed') label = `Подтверждено ${rubles(transfer.confirmedAmount)}`;
  if (transfer.status === 'rejected') label = `Отклонено ${rubles(transfer.amount)}`;
  return element('article', { class: 'admin-row' },
    entry(transfer.title, transfer.hint, `${label} · ${timestamp(transfer.createdAt)} МСК`),
  );
}

function fill(target, rows, message) {
  target.replaceChildren(...(rows.length ? rows : [element('p', { class: 'help' }, message)]));
}

async function load(message) {
  const version = ++loadVersion;
  if (!message) notify('Обновляю данные…');
  try {
    const data = await adminData();
    if (version !== loadVersion) return;
    login.hidden = true;
    content.hidden = false;
    const openKey = funds.querySelector('details[data-bank-key][open]')?.dataset.bankKey;
    fill(funds, data.funds.map((fund) => fundRow(fund, openKey)), 'Здесь появятся сборы.');
    fill(reservations, data.reservations.map(reservationRow), 'Сейчас никто не занял подарки.');
    historyPanel.hidden = !data.transfers.length;
    history.replaceChildren(...data.transfers.map(historyRow));
    notify(message);
  } catch (error) {
    if (version !== loadVersion) return;
    if (error.code === '42501' || error.message === 'admin_required') {
      notify('У этого аккаунта нет доступа к панели.');
      funds.replaceChildren();
      reservations.replaceChildren();
      history.replaceChildren();
      login.hidden = false;
      content.hidden = true;
      if (!isDemo) await signOut().catch(() => {});
    } else {
      content.hidden = false;
      notify('Не удалось обновить данные. Попробуй ещё раз.');
    }
  }
}

async function update(control, change, success) {
  if (busy) return;
  busy = true;
  control.disabled = true;
  try {
    const updated = await change();
    await load(updated ? success : 'Данные уже изменились. Проверь новый статус.');
  } catch {
    notify('Не удалось сохранить действие. Обнови страницу и проверь статус.');
  } finally {
    busy = false;
    control.disabled = false;
  }
}

login.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const fields = new FormData(login);
  const control = event.submitter;
  busy = true;
  control.disabled = true;
  try {
    await signIn(fields.get('email').trim(), fields.get('password'));
    login.reset();
    await load();
  } catch (error) {
    notify(error.code === 'invalid_credentials' ? 'Проверь почту и пароль.' : 'Не удалось войти. Попробуй ещё раз.');
  } finally {
    busy = false;
    control.disabled = false;
  }
});

logout.addEventListener('click', async () => {
  if (busy) return;
  ++loadVersion;
  try {
    await signOut();
    funds.replaceChildren();
    reservations.replaceChildren();
    history.replaceChildren();
    content.hidden = true;
    login.hidden = false;
    notify();
    login.elements.email.focus();
  } catch {
    notify('Не удалось выйти. Попробуй ещё раз.');
  }
});

refresh.addEventListener('click', () => { if (!busy) void load(); });
window.addEventListener('storage', ({ key }) => {
  if (isDemo && key === demoStorageKey && !busy && !content.hidden) void load();
});

try {
  if (await adminSession()) await load();
  else login.hidden = false;
} catch {
  login.hidden = false;
  notify('Не удалось проверить вход. Попробуй войти снова.');
}
