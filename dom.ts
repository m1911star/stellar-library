/** Typed lookup for elements that the static index.html always provides. */
export const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector(selector) as T;

export const announce = (message: string) => { $('#announcement').textContent = message; };

/** The bottom-left caption names the current view, artifact or roaming area. */
export function caption(number: string, name: string, description: string) {
  $('#view-number').textContent = number; $('#view-name').textContent = name;
  $('#view-description').textContent = description;
}
