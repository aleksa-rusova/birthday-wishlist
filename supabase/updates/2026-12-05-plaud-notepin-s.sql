insert into wishlist_private.gifts
  (id, title, description, image, kind, amount, links, sort_order)
select
  'plaud-notepin-s',
  'Диктофон PLAUD NotePin S',
  'Для встреч и голосовых заметок. Записи можно расшифровать в приложении.',
  'images/sketch-plaud-notepin-s.webp',
  'reserve',
  2399000,
  jsonb_build_array(jsonb_build_object(
    'label', 'PLAUD NotePin S в магазине «Вспомни всё»',
    'url', 'https://vspomni-vse.ru/products/plaud-notepin-s/'
  )),
  coalesce(max(sort_order), 0) + 1
from wishlist_private.gifts
on conflict (id) do nothing;
