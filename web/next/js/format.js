// Minutes as text, same as fmt in web/js/ui.js: 125 -> '2h 5m', 45 -> '45m', 0 -> '0m'.
// Kept here so the preview never imports the old ui.js.
export function fmt(min) {
  const m = Math.abs(Math.round(min));
  const sign = Math.round(min) < 0 ? '-' : '';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${sign}${h}h ${r}m` : `${sign}${r}m`;
}
