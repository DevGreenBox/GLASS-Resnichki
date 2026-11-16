/**
 * «Написать о возврате» — письмо продавцу с готовой темой и заготовкой.
 *
 * `mailto:` открывает почтовую программу, только если она есть: в Chrome на
 * Windows без настроенной почты нажатие не делает ничего (замечание
 * тестировщика 15.11: «не могу написать о возврате»). Поэтому то же письмо
 * отдаётся текстом (`text`) — адрес, тема и заготовка, — его копируют и
 * вставляют в любую почту, хоть в веб-почту в соседней вкладке.
 *
 * `number` — последний заказ этого браузера или пусто: тема тогда без хвоста.
 */
export function returnLetter(
  r: { subject: string; mailBody: string },
  email: string,
  number: string,
): { subject: string; body: string; href: string; text: string } {
  const subject = r.subject.replace('{number}', number).trim()
  const body = r.mailBody.replace('{number}', number)
  return {
    subject,
    body,
    href: `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
    text: `${email}\n${subject}\n\n${body}`,
  }
}
