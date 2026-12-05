import {
  assetUrl, BANKS, button, element, getLocal, httpsLink, outsideLink, putLocal, rubles, timestamp,
} from './ui.js';
import { demoStorageKey, getCatalog, isBankPreview, isDemo, releaseGift, reserveGift } from './store.js';
import priorityOrder from './priority-order.json';

const grid = document.querySelector('#gift-grid');
const dialog = document.querySelector('#gift-dialog');
const detail = document.querySelector('#gift-detail');
const status = document.querySelector('#catalog-status');
const retry = document.querySelector('#refresh');
const count = document.querySelector('#gift-count');
const filters = document.querySelectorAll('[data-filter]');
const sort = document.querySelector('#gift-sort');
const priorityPositions = new Map(priorityOrder.map((id, index) => [id, index]));
const mode = isBankPreview ? 'bank-preview' : (isDemo ? 'preview-v2' : 'live');
const reservationsPrefix = `birthday-wishlist-${mode}-reservation-`;
const connectionError = 'Связь прервалась. Обнови каталог, чтобы проверить статус.';
const storageError = 'Браузер не даёт сохранить действие. Открой каталог в обычной вкладке и попробуй снова.';

let gifts = [];
let selectedFilter = 'all';
let openedGift = null;
let openedFrom = null;
let giftAction = 'purchase';
let modalVersion = 0;
let catalogRequest = 0;
let catalogReady = false;
let writing = false;
let fingerprint = '';
let detailNotice = '';

document.querySelector('#demo-tag').hidden = !isDemo;
document.querySelector('#demo-admin').hidden = !isDemo;
status.hidden = false;

function showsAsFund(gift) {
  return gift.kind === 'fund' || gift.id === 'plaud-notepin-s';
}

function getGiftStatus(gift) {
  if (gift.mine) return ['Подарок за тобой', 'complete'];
  if (gift.reserved) return ['Уже заняли', 'taken'];
  if (fundFinished(gift)) return ['Собрано', 'complete'];
  if (showsAsFund(gift)) {
    return canStartTransfer(gift) ? ['Можно скинуться', 'collecting'] : ['Сбор готовится', 'collecting'];
  }
  return gift.collected ? ['Есть взносы', 'collecting'] : ['Можно подарить', 'available'];
}

function fundFinished(gift) {
  return gift.amount != null && gift.collected >= gift.amount;
}

function canStartTransfer(gift) {
  return !gift.reserved && !fundFinished(gift) && bankLinks(gift).length > 0;
}

function bankLinks(gift) {
  const general = gifts.find(({ id }) => id === 'birthday-fund');
  const fallback = gift.id === general?.id ? null : general;
  const previous = httpsLink(gift.bankUrl);
  if (!gift.banks?.length && previous) return [{ label: 'Открыть сбор в банке', url: previous }];
  const choices = BANKS.flatMap(({ bank, label }) => {
    const own = httpsLink(gift.banks?.find((option) => option?.bank === bank)?.url);
    const shared = httpsLink(fallback?.banks?.find((option) => option?.bank === bank)?.url);
    const url = own ?? shared;
    return url ? [{ label, url, shared: url === shared }] : [];
  });
  return choices.length || !previous ? choices : [{ label: 'Открыть сбор в банке', url: previous }];
}

function badge(gift) {
  const [text, choice] = getGiftStatus(gift);
  return element('span', { class: `badge ${choice}` }, text);
}

function price(gift) {
  if (!showsAsFund(gift)) {
    const estimate = gift.amount == null ? null : element('p', { class: 'price' }, `≈ ${rubles(gift.amount)}`,
      gift.priceNote ? element('span', { class: 'price-note' }, ` ${gift.priceNote}`) : null);
    if (!gift.collected) return estimate;
    return element('div', {}, estimate, element('p', { class: 'balance' }, `Получено ${rubles(gift.collected)}`));
  }
  if (gift.amount == null) {
    return element('p', { class: 'balance' },
      gift.collected > 0 ? `Собрано ${rubles(gift.collected)}` : (gift.priceNote || 'Цель уточняется'));
  }
  const remaining = Math.max(0, gift.amount - gift.collected);
  return element('div', { class: 'funding' },
    element('p', { class: 'fund-values' },
      element('strong', {}, rubles(gift.collected)),
      element('span', {}, `из ${rubles(gift.amount)}`)),
    element('progress', {
      value: Math.min(gift.collected, gift.amount), max: gift.amount,
      'aria-label': `Собрано ${rubles(gift.collected)} из ${rubles(gift.amount)}`,
    }),
    remaining ? element('p', { class: 'balance' }, `Осталось ${rubles(remaining)}`) : null,
  );
}

function giftDescription(gift) {
  const text = gift.description;
  const parts = [];
  let offset = 0;
  for (const match of text.matchAll(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g)) {
    const [, label, url] = match;
    const href = httpsLink(url);
    if (!href) continue;
    parts.push(text.slice(offset, match.index), element('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label));
    offset = match.index + match[0].length;
  }
  parts.push(text.slice(offset));
  return element('p', { class: 'description' }, ...parts);
}

function giftLinks(gift) {
  const links = (Array.isArray(gift.links) ? gift.links : []).flatMap((link) => {
    const href = httpsLink(link?.url);
    return href && typeof link.label === 'string' && link.label.trim()
      ? [element('li', {}, element('a', { href, target: '_blank', rel: 'noopener noreferrer' }, link.label))]
      : [];
  });
  if (!links.length) return null;
  const [first, more] = [links.slice(0, 4), links.slice(4)];
  return element('div', { class: 'gift-links' },
    links.length > 1 ? element('p', {}, 'Варианты') : null,
    element('ul', {}, ...first),
    more.length ? element('details', { class: 'more-gift-links' },
      element('summary', {}, 'Ещё варианты'),
      element('ul', {}, ...more)) : null);
}

function canBuy(gift) {
  return gift.kind === 'reserve' && !gift.reserved && !fundFinished(gift);
}

function card(gift) {
  const canReserve = canBuy(gift);
  const canContribute = canStartTransfer(gift);
  const contributionFirst = canContribute && showsAsFund(gift);
  const giftButton = (label, action, style) => button(label, {
    style, 'data-gift': gift.id, 'data-action': action, 'aria-label': `${label} · ${gift.title}`,
    onClick: (event) => openGift(gift.id, event.currentTarget, action),
  });
  const purchase = canReserve ? giftButton('Купить самому', 'purchase', contributionFirst ? 'secondary' : 'primary') : null;
  const contribution = canContribute ? giftButton('Скинуться', 'contribute', contributionFirst ? 'primary' : 'secondary') : null;
  const actions = contributionFirst ? [contribution, purchase] : [purchase, contribution];
  const details = !purchase && !contribution
    ? giftButton(gift.mine ? 'Моя бронь' : 'Подробнее', 'purchase', 'secondary') : null;
  return element('article', { class: 'gift-card' },
    element('div', { class: 'card-media' },
      element('img', { src: assetUrl(gift.image), alt: '', width: 768, height: 512, loading: 'lazy', decoding: 'async' }),
      badge(gift)),
    element('div', { class: 'card-content' },
      element('h3', {}, gift.title),
      giftDescription(gift),
      element('div', { class: 'card-bottom' },
        price(gift),
        element('div', { class: 'card-actions' }, ...actions, details))),
  );
}

function renderGrid() {
  const visible = gifts.filter((gift) => selectedFilter === 'all' || gift.kind === selectedFilter ||
    (selectedFilter === 'fund' && showsAsFund(gift)));
  if (sort.value === 'price') {
    visible.sort((a, b) => (a.amount ?? Number.MAX_SAFE_INTEGER) - (b.amount ?? Number.MAX_SAFE_INTEGER));
  } else {
    visible.sort((a, b) => (priorityPositions.get(a.id) ?? priorityPositions.size) -
      (priorityPositions.get(b.id) ?? priorityPositions.size));
  }
  const { gift: focusedId, action: focusedAction } = document.activeElement?.dataset ?? {};
  const plural = new Intl.PluralRules('ru').select(visible.length);
  count.textContent = `${visible.length} ${{ one: 'подарок', few: 'подарка' }[plural] ?? 'подарков'}`;
  count.hidden = !catalogReady;
  grid.replaceChildren(...visible.map(card));
  if (focusedId) findTrigger(focusedId, focusedAction)?.focus();
  if (catalogReady && !visible.length) {
    grid.append(element('p', { class: 'notice grid-message' }, 'Здесь пока нет подарков.'));
  }
}

function findTrigger(id, action) {
  const buttons = [...grid.querySelectorAll('[data-gift]')].filter((node) => node.dataset.gift === id);
  return buttons.find((node) => node.dataset.action === action) ?? buttons[0];
}

function reservationTokens() {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(reservationsPrefix))
      .map((key) => getLocal(key, null)?.token)
      .filter((token) => typeof token === 'string');
  } catch {
    return [];
  }
}

async function refreshCatalog({ redraw = false } = {}) {
  const current = ++catalogRequest;
  try {
    const list = await getCatalog(reservationTokens());
    if (current !== catalogRequest) return;
    const oldGift = gifts.find((gift) => gift.id === openedGift);
    const oldBanks = oldGift && JSON.stringify(bankLinks(oldGift));
    const next = JSON.stringify(list);
    gifts = list;
    catalogReady = true;
    status.hidden = true;
    retry.hidden = true;
    if (next !== fingerprint) {
      fingerprint = next;
      renderGrid();
    }
    const newGift = gifts.find((gift) => gift.id === openedGift);
    if (dialog.open && (redraw || JSON.stringify(oldGift) !== JSON.stringify(newGift) ||
      oldBanks !== (newGift && JSON.stringify(bankLinks(newGift))))) {
      renderDetail();
    }
    return true;
  } catch {
    if (current !== catalogRequest) return;
    catalogReady = false;
    status.hidden = false;
    status.textContent = gifts.length ? 'Статусы пока не обновились. Попробуй ещё раз.' : 'Каталог не загрузился. Попробуй ещё раз.';
    retry.hidden = false;
    if (dialog.open) {
      detailNotice = connectionError;
      renderDetail();
    }
    return false;
  }
}

function openGift(id, from, action) {
  if (!gifts.some((gift) => gift.id === id)) return;
  openedGift = id;
  openedFrom = from;
  giftAction = action;
  modalVersion += 1;
  detailNotice = '';
  renderDetail();
  detail.scrollTop = 0;
  dialog.showModal();
}

function changeGiftAction(action) {
  giftAction = action;
  renderDetail();
  detail.querySelector('.actions a, .actions button')?.focus();
}

function actionNotice() {
  return detailNotice ? element('p', { class: 'notice in-dialog', role: 'status', tabindex: '-1' }, detailNotice) : null;
}

async function writeAction(control, attempt) {
  if (!catalogReady || writing) return;
  const version = modalVersion;
  writing = true;
  control.disabled = true;
  try {
    const message = await attempt();
    if (modalVersion === version) detailNotice = message;
  } catch (error) {
    if (modalVersion === version) {
      detailNotice = error.message === 'gift_unavailable'
        ? 'Этот подарок больше недоступен. Обнови каталог.'
        : (error.local ? error.message : connectionError);
    }
  } finally {
    await refreshCatalog({ redraw: modalVersion === version });
    writing = false;
    control.disabled = false;
    if (modalVersion === version && dialog.open) {
      (detail.querySelector('[role="status"]') ?? document.querySelector('#close-gift')).focus();
    }
  }
}

function saveLocal(key, value) {
  if (!putLocal(key, value)) throw Object.assign(new Error(storageError), { local: true });
}

function reserveActions(gift) {
  const key = reservationsPrefix + gift.id;
  if (gift.mine) {
    const purchase = httpsLink(gift.purchaseUrl);
    return element('div', { class: 'actions' },
      element('p', {}, 'В каталоге подарок отмечен как занятый. Отменить бронь можно в этом же браузере.'),
      purchase ? outsideLink('Открыть магазин', purchase) : null,
      button('Отменить бронь', {
        style: 'secondary', onClick: ({ currentTarget }) => writeAction(currentTarget, async () => {
          const reservation = getLocal(key, null);
          if (!reservation) return 'Бронь уже снята.';
          saveLocal(key, { ...reservation, releasing: true });
          await releaseGift(gift.id, reservation.token);
          if (getLocal(key, null)?.token === reservation.token) saveLocal(key, null);
          return 'Бронь снята. Подарок снова свободен.';
        }),
      }));
  }
  if (gift.reserved) {
    return element('p', { class: 'notice' }, 'Этот подарок уже заняли. Можно выбрать другой.');
  }
  if (fundFinished(gift)) return null;
  return element('div', { class: 'actions' },
    element('p', {}, 'После подтверждения подарок будет за тобой. Бронь можно отменить в этом браузере.'),
    button('Подтвердить бронь', {
      onClick: ({ currentTarget }) => writeAction(currentTarget, async () => {
        const previous = getLocal(key, null);
        let token = previous && !previous.releasing ? previous.token : crypto.randomUUID();
        saveLocal(key, { token });
        let accepted = await reserveGift(gift.id, token);
        if (!accepted && previous?.token === token && getLocal(key, null)?.token === token) {
          token = crypto.randomUUID();
          saveLocal(key, { token });
          accepted = await reserveGift(gift.id, token);
        }
        if (accepted) return 'Подарок за тобой. Спасибо!';
        if (getLocal(key, null)?.token === token) saveLocal(key, null);
        return 'Этот подарок уже недоступен для брони. Можно выбрать другой.';
      }),
    }),
    canStartTransfer(gift) ? button('Скинуться', { style: 'secondary', onClick: () => changeGiftAction('contribute') }) : null);
}

function fundActions(gift) {
  const checked = gift.checkedAt
    ? element('p', { class: 'help' }, `Сверено ${timestamp(gift.checkedAt)} МСК`)
    : null;
  if (fundFinished(gift) || gift.reserved) return checked;
  const banks = bankLinks(gift);
  if (!banks.length) {
    return element('div', { class: 'actions' },
      element('p', { class: 'notice' }, 'Банковские ссылки появятся здесь.'), checked);
  }
  return element('div', { class: 'actions' },
    element('p', { class: 'bank-heading' }, banks.length > 1 ? 'Выбери банк' : 'Перевод в банке'),
    element('div', { class: 'bank-options' },
      ...banks.map(({ label, url }) => outsideLink(label, url))),
    banks.some(({ shared }) => shared) ? element('p', { class: 'help' },
      'Если в банке можно оставить сообщение к переводу, напиши ',
      element('strong', {}, `«${gift.title}»`), '. Без пометки я учту перевод в общем сборе.') : null,
    element('p', { class: 'help' }, 'Сумму можно указать на странице банка.'),
    checked,
    canBuy(gift) ? button('Купить самому', { style: 'secondary', onClick: () => changeGiftAction('purchase') }) : null,
  );
}

function renderDetail() {
  const gift = gifts.find(({ id }) => id === openedGift);
  if (!gift) {
    detail.replaceChildren(element('div', { class: 'detail-content' },
      element('h2', { id: 'gift-title' }, 'Подарок недоступен')));
    return;
  }
  let controls;
  if (!catalogReady) {
    controls = button('Обновить', { onClick: () => {
      detailNotice = '';
      void refreshCatalog({ redraw: true });
    } });
  } else if (gift.kind === 'reserve' && (giftAction === 'purchase' || gift.reserved)) {
    controls = reserveActions(gift);
  } else {
    controls = fundActions(gift);
  }

  const links = gift.kind === 'fund' || giftAction === 'purchase' || gift.reserved ? giftLinks(gift) : null;
  detail.replaceChildren(
    element('img', { class: 'detail-img', src: assetUrl(gift.image), alt: '', width: 768, height: 512 }),
    element('div', { class: 'detail-content' }, badge(gift),
      element('h2', { id: 'gift-title' }, gift.title),
      giftDescription(gift),
      price(gift),
      actionNotice(),
      controls,
      links),
  );
}

sort.addEventListener('change', renderGrid);

for (const filter of filters) {
  filter.addEventListener('click', () => {
    selectedFilter = filter.dataset.filter;
    for (const choice of filters) choice.setAttribute('aria-pressed', String(filter === choice));
    renderGrid();
  });
}

retry.addEventListener('click', () => refreshCatalog());
document.querySelector('#close-gift').addEventListener('click', () => dialog.close());
let startedOnBackdrop = false;
dialog.addEventListener('pointerdown', (event) => { startedOnBackdrop = event.target === dialog; });
dialog.addEventListener('click', (event) => {
  if (startedOnBackdrop && event.target === dialog) dialog.close();
});
dialog.addEventListener('close', () => {
  const trigger = findTrigger(openedGift, openedFrom?.dataset.action);
  if (openedFrom?.isConnected) openedFrom.focus();
  else trigger?.focus();
  openedGift = null;
  modalVersion += 1;
});

function refreshWhenVisible() {
  if (!document.hidden && !writing) void refreshCatalog();
}
document.addEventListener('visibilitychange', refreshWhenVisible);
window.addEventListener('pageshow', ({ persisted }) => { if (persisted) refreshWhenVisible(); });
window.addEventListener('online', refreshWhenVisible);
window.addEventListener('storage', ({ key }) => {
  if (key === demoStorageKey || key?.startsWith(reservationsPrefix)) refreshWhenVisible();
});
setInterval(refreshWhenVisible, 25_000);
void refreshCatalog();
