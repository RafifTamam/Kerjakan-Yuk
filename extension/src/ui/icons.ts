// Ikon SVG inline khusus ekstensi.
//
// Seluruh ikon bersifat dekoratif (makna tombol dijelaskan lewat title dan
// aria-label Bahasa Indonesia) dan dibangun murni memakai
// document.createElementNS + setAttribute tanpa innerHTML ataupun DOMParser.

const SVG_NS = 'http://www.w3.org/2000/svg';

interface SvgShape {
  readonly tag: 'path' | 'circle' | 'rect';
  readonly attrs: Readonly<Record<string, string>>;
}

export const ICON_NAMES = [
  'settings',
  'history',
  'edit',
  'trash',
  'check',
  'plus',
  'close',
  'back',
  'clock',
  'calendar',
  'bell',
  'restore',
  'panel',
  'download',
  'upload',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

const ICON_SHAPES: Readonly<Record<string, readonly SvgShape[]>> = {
  settings: [
    {
      tag: 'path',
      attrs: {
        d: 'm9.5 3-.6 2.2-1.8 1L4.9 6l-2.5 4.3L4 12l-.1 2.1L2.4 16l2.5 4.3 2.2-.3 1.8 1 .6 2h5l.6-2 1.8-1 2.2.3 2.5-4.3-1.5-1.9L20 12l1.6-1.7L19.1 6l-2.2.2-1.8-1-.6-2.2z',
        transform: 'translate(0 -1) scale(1 .95)',
      },
    },
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '3' } },
  ],
  history: [
    { tag: 'path', attrs: { d: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1' } },
    { tag: 'path', attrs: { d: 'M3.5 4.5v4h4' } },
    { tag: 'path', attrs: { d: 'M12 8v4.5l3 1.8' } },
  ],
  edit: [
    { tag: 'path', attrs: { d: 'M12 20h9' } },
    { tag: 'path', attrs: { d: 'M16.6 3.6a2 2 0 0 1 2.8 2.8L7.5 18.3 3.5 19.5l1.2-4z' } },
  ],
  trash: [
    { tag: 'path', attrs: { d: 'M4 7h16' } },
    { tag: 'path', attrs: { d: 'M9.5 7V4.5h5V7' } },
    { tag: 'path', attrs: { d: 'M6 7l1 12.5h10L18 7' } },
    { tag: 'path', attrs: { d: 'M10 11v5' } },
    { tag: 'path', attrs: { d: 'M14 11v5' } },
  ],
  check: [{ tag: 'path', attrs: { d: 'M20 6.5 9.5 17 4 11.5' } }],
  plus: [
    { tag: 'path', attrs: { d: 'M12 5v14' } },
    { tag: 'path', attrs: { d: 'M5 12h14' } },
  ],
  close: [
    { tag: 'path', attrs: { d: 'M18 6 6 18' } },
    { tag: 'path', attrs: { d: 'M6 6l12 12' } },
  ],
  back: [
    { tag: 'path', attrs: { d: 'M19 12H5' } },
    { tag: 'path', attrs: { d: 'M12 19l-7-7 7-7' } },
  ],
  clock: [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '8.5' } },
    { tag: 'path', attrs: { d: 'M12 7.5V12l3 2' } },
  ],
  calendar: [
    { tag: 'rect', attrs: { x: '3.5', y: '5', width: '17', height: '15.5', rx: '2.5' } },
    { tag: 'path', attrs: { d: 'M3.5 10h17' } },
    { tag: 'path', attrs: { d: 'M8 3.5v3' } },
    { tag: 'path', attrs: { d: 'M16 3.5v3' } },
  ],
  bell: [
    {
      tag: 'path',
      attrs: { d: 'M6.5 10a5.5 5.5 0 0 1 11 0c0 4 1.5 5.5 1.5 5.5H5s1.5-1.5 1.5-5.5' },
    },
    { tag: 'path', attrs: { d: 'M10 19a2.2 2.2 0 0 0 4 0' } },
  ],
  restore: [
    { tag: 'path', attrs: { d: 'M3.5 12a8.5 8.5 0 1 1 2.6 6.1' } },
    { tag: 'path', attrs: { d: 'M3.5 19.5v-4h4' } },
  ],
  panel: [
    { tag: 'rect', attrs: { x: '3.5', y: '4.5', width: '17', height: '15', rx: '2.5' } },
    { tag: 'path', attrs: { d: 'M15 4.5v15' } },
    { tag: 'path', attrs: { d: 'M6.5 9h5' } },
    { tag: 'path', attrs: { d: 'M6.5 12.5h4' } },
  ],
  download: [
    { tag: 'path', attrs: { d: 'M12 4v11' } },
    { tag: 'path', attrs: { d: 'm7.5 10.5 4.5 4.5 4.5-4.5' } },
    { tag: 'path', attrs: { d: 'M4 20h16' } },
  ],
  upload: [
    { tag: 'path', attrs: { d: 'M12 15V4' } },
    { tag: 'path', attrs: { d: 'm7.5 8.5 4.5-4.5 4.5 4.5' } },
    { tag: 'path', attrs: { d: 'M4 20h16' } },
  ],
};

export interface SvgDocumentLike {
  createElementNS(namespaceURI: 'http://www.w3.org/2000/svg', qualifiedName: string): SVGElement;
}

export function createIconElement(
  name: string,
  size = 18,
  doc: SvgDocumentLike = document,
): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const shapes = ICON_SHAPES[name] ?? [];
  for (const shape of shapes) {
    const child = doc.createElementNS(SVG_NS, shape.tag);
    for (const [attr, value] of Object.entries(shape.attrs)) {
      child.setAttribute(attr, value);
    }
    svg.append(child);
  }
  return svg;
}

export function icon(name: string, size = 18): SVGSVGElement {
  return createIconElement(name, size);
}
