/** Colours of the page around the view (top bar, footer). look '' = Ivory, null = the normal look. */
export function setBodyLook(look, theme = '') {
  const b = document.body.classList;
  [...b].filter((c) => /^(look|th)(-|$)/.test(c)).forEach((c) => b.remove(c));
  if (look) b.add('look', `look-${look}`);
  if (look && theme) b.add('th', `th-${theme}`);
  b.toggle('ivory', look === '');
}
