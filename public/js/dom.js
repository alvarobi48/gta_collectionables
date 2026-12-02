// Tiny DOM helpers shared by the page modules.
export const $ = (id) => document.getElementById(id);

/**
 * Creates an element. props: class, text (set with textContent, never as HTML), style (object),
 * on<event> handlers, anything else becomes an attribute. Children are nodes or strings.
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'style') Object.assign(node.style, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}
