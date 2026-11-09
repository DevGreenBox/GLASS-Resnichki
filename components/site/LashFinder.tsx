"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CONTENT } from "@/lib/content";
import { formatLength, type Locale } from "@/lib/i18n";
import { curlsOf } from "@/lib/catalog";
import { useCatalog } from "@/components/CatalogProvider";

/**
 * Подбор по длине и изгибу — по тому из двух, что есть в данных.
 *
 * Колонка, заголовок и подпись следуют за каталогом: изгиба у товаров нет — нет
 * и колонки «Изгиб» с заголовком над пустотой, а блок называется «Подбор по
 * длине» (З-3). Заполнят изгиб в админке — всё появится само.
 *
 * Ресницы выбирают по двум числам, и до сих пор эти два числа жили только
 * в каталоге — девятью текстовыми чекбоксами в боковой колонке, куда ещё надо
 * добраться. Четыре готовых образа выше отвечают на вопрос «какой эффект»;
 * этот ряд отвечает на «какие именно», не уводя со страницы.
 *
 * Считает по тем же данным, что и каталог, поэтому число под кнопкой всегда
 * совпадает с тем, что покупатель увидит после перехода. Пустой выбор — это
 * весь каталог ресниц, а не ноль: строка не должна выглядеть сломанной до
 * первого нажатия.
 *
 * На самой странице каталога вести некуда — сетка уже под ним. Там подбор
 * проставляет фильтр на месте и возвращает к сетке: `mode="apply"`. Уводить
 * человека на ту же страницу, где он стоит, значило бы отнять у него весь
 * набранный контекст ради перезагрузки.
 */
const uniq = (xs: string[]) =>
  [...new Set(xs)].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );

export function LashFinder({
  lang,
  mode = "link",
  standalone = false,
}: {
  lang: Locale;
  /** 'link' — уйти в каталог, 'apply' — проставить фильтр на этой же странице. */
  mode?: "link" | "apply";
  /**
   * Отдельный блок страницы, а не хвост чужого.
   *
   * На главной подбор — приписка к ряду образов, и живёт под их же
   * заголовком с линией сверху. В каталоге у него своя секция, и линия с
   * отступом там оказались бы второй границей поверх границы секции, а
   * заголовок третьего уровня — вне иерархии страницы.
   */
  standalone?: boolean;
}) {
  const t = CONTENT[lang];
  const { products } = useCatalog();
  const router = useRouter();
  const pathname = usePathname();
  const [lengths, setLengths] = useState<string[]>([]);
  const [curls, setCurls] = useState<string[]>([]);

  /* Длины и изгибы — из каталога админки, а не из файла витрины: подбор
     обязан предлагать то, что действительно продаётся. «—» значит «в админке
     не указано» и в выбор не идёт. */
  const lashes = useMemo(
    () => products.filter((p) => p.category === "lashes"),
    [products],
  );
  const lengthOptions = useMemo(
    () =>
      uniq(lashes.flatMap((p) => p.variants.map((v) => v.length))).filter(
        (l) => l !== "—",
      ),
    [lashes],
  );
  const curlOptions = useMemo(() => curlsOf(lashes), [lashes]);

  const toggle = (value: string, list: string[], set: (v: string[]) => void) =>
    set(
      list.includes(value) ? list.filter((v) => v !== value) : [...list, value],
    );

  const found = useMemo(
    () =>
      lashes.filter((p) =>
        p.variants.some(
          (v) =>
            (lengths.length === 0 || lengths.includes(v.length)) &&
            (curls.length === 0 || curls.includes(v.curl)),
        ),
      ).length,
    [lashes, lengths, curls],
  );

  const open = () => {
    const q = new URLSearchParams({ category: "lashes" });
    if (lengths.length) q.set("length", lengths.join(","));
    if (curls.length) q.set("curl", curls.join(","));

    if (mode === "link") {
      router.push(`/${lang}/catalog?${q}`);
      return;
    }

    /* Замена, а не новая запись в истории: подбор — это уточнение текущего
       экрана, и кнопка «назад» должна вернуть на страницу до каталога, а не
       отматывать по одному нажатию на чип. Без маршрутизатора: каталог уже на
       клиенте, почему — в шапке CatalogView (З-5). */
    window.history.replaceState(null, "", `${pathname}?${q}`);
    document
      .getElementById("catalog")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const dirty = lengths.length > 0 || curls.length > 0;

  /* Выбирать нечего — блока нет. Два пустых ряда чипов и кнопка, которая
     никуда не ведёт, обещают работу, которой здесь не будет. */
  if (lengthOptions.length === 0 && curlOptions.length === 0) return null;

  return (
    /* На телефоне подбор свёрнут. Девять длин и три изгиба чипами занимают
       507 px — больше, чем сама лента образов над ними, и это инструмент для
       того, кто уже знает свои миллиметры. Свёрнутый, он стоит одной строкой
       и открывается касанием; выше 1024 правило .fold отменяет сворачивание,
       и блок выглядит ровно как раньше. */
    <details className={`fold ${standalone ? "" : "finder"}`}>
      <summary className="flex flex-wrap items-baseline gap-4">
        {standalone ? (
          <h2 className="t-h2">
            {lengthOptions.length === 0
              ? t.blocks.finderCurl
              : curlOptions.length === 0
                ? t.blocks.finderLength
                : t.blocks.finderExact}
          </h2>
        ) : (
          <h3 className="t-h3">{t.blocks.finderTitle}</h3>
        )}
        {/* Счётчик выбранного виден и в свёрнутом виде: иначе непонятно, что
            внутри что-то отмечено. */}
        {dirty ? (
          <span className="t-label t-muted tabular-nums">
            {lengths.length + curls.length}
          </span>
        ) : null}
      </summary>

      <div className="pt-2">
        {dirty ? (
          <button
            type="button"
            className="lnk tap t-label"
            onClick={() => {
              setLengths([]);
              setCurls([]);
            }}
          >
            {t.catalog.reset}
          </button>
        ) : null}

        <div className="mt-8 grid gap-8 lg:grid-cols-12 lg:gap-[var(--col-gap)]">
          {lengthOptions.length > 0 ? (
            <fieldset className="border-0 p-0 lg:col-span-7">
              <legend className="t-label t-muted">{t.catalog.length}</legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {lengthOptions.map((l) => (
                  <button
                    key={l}
                    type="button"
                    className="chip"
                    aria-pressed={lengths.includes(l)}
                    onClick={() => toggle(l, lengths, setLengths)}
                  >
                    {formatLength(l, lang)}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}

          {curlOptions.length > 0 ? (
            <fieldset className="border-0 p-0 lg:col-span-4 lg:col-start-9">
              <legend className="t-label t-muted">{t.catalog.curl}</legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {curlOptions.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className="chip"
                    aria-pressed={curls.includes(c)}
                    onClick={() => toggle(c, curls, setCurls)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-6">
          <button
            type="button"
            className="btn btn-wide"
            onClick={open}
            disabled={found === 0}
          >
            {t.catalog.apply}
          </button>
          {/* Число живёт рядом с действием и объявляется вслух: иначе нажатие
            на чип на монохромной витрине почти ничего не меняет визуально. */}
          <p className="t-label t-muted" aria-live="polite">
            {t.catalog.found} {found}
          </p>
        </div>
      </div>
    </details>
  );
}
