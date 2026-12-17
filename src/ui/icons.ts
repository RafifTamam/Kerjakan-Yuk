// Ikon SVG inline (tanpa dependensi). Semua ikon dekoratif; makna tombol
// dijelaskan lewat atribut title/aria-label Bahasa Indonesia.

const ICON_PATHS: Record<string, string> = {
  settings:
    '<path d="m9.5 3-.6 2.2-1.8 1L4.9 6l-2.5 4.3L4 12l-.1 2.1L2.4 16l2.5 4.3 2.2-.3 1.8 1 .6 2h5l.6-2 1.8-1 2.2.3 2.5-4.3-1.5-1.9L20 12l1.6-1.7L19.1 6l-2.2.2-1.8-1-.6-2.2z" transform="translate(0 -1) scale(1 .95)"/><circle cx="12" cy="12" r="3"/>',
  history:
    '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4h4"/><path d="M12 8v4.5l3 1.8"/>',
  edit: '<path d="M12 20h9"/><path d="M16.6 3.6a2 2 0 0 1 2.8 2.8L7.5 18.3 3.5 19.5l1.2-4z"/>',
  trash:
    '<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6 7l1 12.5h10L18 7"/><path d="M10 11v5"/><path d="M14 11v5"/>',
  check: '<path d="M20 6.5 9.5 17 4 11.5"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  close: '<path d="M18 6 6 18"/><path d="M6 6l12 12"/>',
  back: '<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  calendar:
    '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17"/><path d="M8 3.5v3"/><path d="M16 3.5v3"/>',
  bell: '<path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 4 1.5 5.5 1.5 5.5H5s1.5-1.5 1.5-5.5"/><path d="M10 19a2.2 2.2 0 0 0 4 0"/>',
  restore: '<path d="M3.5 12a8.5 8.5 0 1 1 2.6 6.1"/><path d="M3.5 19.5v-4h4"/>',
};

export function icon(name: string, size = 18): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICON_PATHS[name] ?? '';
  return svg;
}
