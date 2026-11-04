/**
 * «Собрать набор» (`components/site/KitButton.tsx`): что положить в корзину.
 *
 * Набор — не товар, а действие: ресницы, клей и пинцет одним нажатием. Уже
 * лежащее в корзине (любым вариантом) второй раз не кладём: раньше кнопка
 * берегла от повтора, только когда в корзине были все три, а при одних
 * ресницах добавляла вторую пачку молча (аудит E-17).
 *
 * Импорты здесь только типовые — файл исполняет `node --test` без сборки.
 */

type KitProduct = { id: string; variants: readonly { sku: string; inStock: boolean }[] }

/** Строки для `add`: товар и первый вариант в наличии; без варианта в наличии — пропуск. */
export function kitToAdd(
  items: readonly KitProduct[],
  cart: readonly { id: string; variant: string; qty: number }[],
): { id: string; sku: string }[] {
  return items.flatMap((p) => {
    if (cart.some((l) => l.id === p.id)) return []
    const v = p.variants.find((x) => x.inStock)
    return v ? [{ id: p.id, sku: v.sku }] : []
  })
}
