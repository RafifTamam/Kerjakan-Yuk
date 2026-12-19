import { describe, expect, it } from 'vitest';
import { ICON_NAMES, createIconElement, type SvgDocumentLike } from './icons';

interface FakeSvgElement {
  readonly namespaceURI: string;
  readonly tagName: string;
  readonly attrs: Map<string, string>;
  readonly children: FakeSvgElement[];
  setAttribute(name: string, value: string): void;
  append(...nodes: FakeSvgElement[]): void;
}

function buatDokumenSvgPalsu(): {
  doc: SvgDocumentLike;
  created: FakeSvgElement[];
} {
  const created: FakeSvgElement[] = [];
  const doc: SvgDocumentLike = {
    createElementNS(namespaceURI, qualifiedName) {
      const node: FakeSvgElement = {
        namespaceURI,
        tagName: qualifiedName,
        attrs: new Map(),
        children: [],
        setAttribute(name, value) {
          node.attrs.set(name, value);
        },
        append(...nodes) {
          node.children.push(...nodes);
        },
      };
      created.push(node);
      return node as unknown as SVGElement;
    },
  };
  return { doc, created };
}

describe('createIconElement', () => {
  it('membangun seluruh ikon terdaftar lewat createElementNS dan setAttribute', () => {
    for (const name of ICON_NAMES) {
      const { doc, created } = buatDokumenSvgPalsu();
      const svg = createIconElement(name, 16, doc) as unknown as FakeSvgElement;
      expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
      expect(svg.tagName).toBe('svg');
      expect(svg.attrs.get('width')).toBe('16');
      expect(svg.attrs.get('height')).toBe('16');
      expect(svg.attrs.get('aria-hidden')).toBe('true');
      expect(svg.children.length).toBeGreaterThan(0);
      expect(created.every((item) => item.namespaceURI === 'http://www.w3.org/2000/svg')).toBe(
        true,
      );
    }
  });

  it('menghasilkan elemen svg kosong yang aman untuk nama ikon tidak dikenal', () => {
    const { doc } = buatDokumenSvgPalsu();
    const svg = createIconElement('tidak-ada', 20, doc) as unknown as FakeSvgElement;
    expect(svg.tagName).toBe('svg');
    expect(svg.attrs.get('width')).toBe('20');
    expect(svg.children).toHaveLength(0);
  });
});
