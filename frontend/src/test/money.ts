/** Finds a coin amount by its text, such as "1g 50s": each coin is drawn in its own element. */
export const money = (text: string) => (_: string, element: Element | null) =>
  element?.classList.contains("money") === true && element.textContent === text;
