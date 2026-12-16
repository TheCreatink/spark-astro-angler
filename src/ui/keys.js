// The control list, shown on the start card and in the pause menu. One place, so they never disagree.
export const KEY_ROWS = [
  [['W', 'A', 'S', 'D'], 'Move'],
  [['Shift'], 'Sprint (uses stamina)'],
  [['Space'], 'Jump'],
  [['E'], 'Interact'],
  [['Click'], 'Use the selected slot'],
  [['F'], 'Hold to open the wheel, release to pick'],
  [['1', '-', '8'], 'Pick a slot (or scroll)'],
  [['I'], 'Pack, crafting, wheel setup'],
  [['J'], 'Journal (notes you have read)'],
  [['V'], 'Change camera'],
  [['Tab'], 'Tuning panel'],
  [['Esc'], 'Pause and settings'],
];

export function keysTableHTML() {
  const cap = (k) => (k === '-' ? '-' : `<kbd>${k}</kbd>`);
  return `<table class="keys">${KEY_ROWS.map(([ks, what]) => `<tr><td>${ks.map(cap).join('')}</td><td>${what}</td></tr>`).join('')}</table>`;
}
