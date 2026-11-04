import { useEffect, useEffectEvent } from 'react'

/**
 * Страница вернулась из bfcache — кнопкой «Назад» со страницы банка.
 *
 * Браузер не загружает такую страницу заново, а размораживает её вместе с
 * состоянием React: «Открываем оплату…», «Отправляем…», признак `payment=`
 * в адресе и статус заказа — всё ровно таким, каким было в миг ухода в банк.
 * Эффекты при этом не перезапускаются, и без этого крючка кнопка навсегда
 * оставалась занятой. Событие `pageshow` с `persisted` — единственный знак,
 * что страница разморожена, а не загружена.
 *
 * `onRestore` — что сбросить. Вызывается с текущими состоянием и пропсами
 * (`useEffectEvent`), а подписка на событие одна на всю жизнь компонента.
 */
export function usePageRestore(onRestore: () => void): void {
  const restore = useEffectEvent(onRestore)
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) restore()
    }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [])
}
