// Helper kecil pembuat elemen DOM. Dipakai seluruh modul UI agar kode tampilan
// tetap ringkas tanpa menambahkan dependensi framework.

export interface ElementOptions {
  className?: string;
  text?: string;
  title?: string;
  ariaLabel?: string;
  ariaPressed?: boolean;
  role?: string;
  data?: Record<string, string>;
  on?: Partial<Record<string, EventListener>>;
  focusKey?: string;
  type?: string;
  placeholder?: string;
  value?: string;
  name?: string;
  checked?: boolean;
  disabled?: boolean;
  tabIndex?: number;
}

export type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className !== undefined) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  if (options.title !== undefined) node.title = options.title;
  if (options.ariaLabel !== undefined) node.setAttribute('aria-label', options.ariaLabel);
  if (options.ariaPressed !== undefined) node.setAttribute('aria-pressed', String(options.ariaPressed));
  if (options.role !== undefined) node.setAttribute('role', options.role);
  if (options.data !== undefined) {
    for (const [key, value] of Object.entries(options.data)) node.dataset[key] = value;
  }
  if (options.focusKey !== undefined) node.dataset.focusKey = options.focusKey;
  if (options.on !== undefined) {
    for (const [event, handler] of Object.entries(options.on)) {
      if (handler) node.addEventListener(event, handler);
    }
  }
  if (options.tabIndex !== undefined) node.tabIndex = options.tabIndex;
  if (options.disabled !== undefined && 'disabled' in node) {
    (node as HTMLButtonElement | HTMLInputElement).disabled = options.disabled;
  }
  if (options.type !== undefined && 'type' in node) {
    (node as HTMLInputElement | HTMLButtonElement).type = options.type;
  }
  if (options.placeholder !== undefined && 'placeholder' in node) {
    (node as HTMLInputElement).placeholder = options.placeholder;
  }
  if (options.value !== undefined && 'value' in node) {
    (node as HTMLInputElement).value = options.value;
  }
  if (options.name !== undefined && 'name' in node) {
    (node as HTMLInputElement).name = options.name;
  }
  if (options.checked !== undefined && 'checked' in node) {
    (node as HTMLInputElement).checked = options.checked;
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function clearNode(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}
