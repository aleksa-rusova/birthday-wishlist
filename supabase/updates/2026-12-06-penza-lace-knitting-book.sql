insert into wishlist_private.gifts
  (id, title, description, image, kind, amount, links, sort_order)
select
  'penza-lace-knitting-book',
  'Книга «Пензенский ажурный платок»',
  'Светлана Логинова. Второе, обновлённое издание.',
  'images/sketch-penza-lace-knitting-book.webp',
  'reserve',
  170000,
  jsonb_build_array(jsonb_build_object(
    'label', 'Книга на Ozon',
    'url', 'https://www.ozon.ru/product/penzenskiy-azhurnyy-platok-prakticheskaya-entsiklopediya-russkogo-vyazaniya-2-e-izdanie-2616277301/'
  )),
  coalesce(max(sort_order), 0) + 1
from wishlist_private.gifts
on conflict (id) do nothing;
