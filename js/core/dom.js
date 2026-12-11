// Small DOM builders. No templating engine: components build nodes once and
// patch attributes and text afterwards.

const SVG_NS = "http://www.w3.org/2000/svg";

function apply(node, attrs, children) {
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") node.setAttribute("class", Array.isArray(v) ? cx(...v) : v);
      else if (k === "style" && typeof v === "object") setStyle(node, v);
      else if (k === "text") node.textContent = String(v);
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "ref" && typeof v === "function") v(node);
      else node.setAttribute(k, v === true ? "" : String(v));
    }
  }
  append(node, children);
  return node;
}

/** Append strings, numbers, nodes or nested arrays; skips null, undefined and false. */
export function append(node, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(node, c);
    else node.append(c instanceof Node ? c : String(c));
  }
  return node;
}

/** h("div", { class: "eva-x", "data-tone": "red" }, child, ...) */
export function h(tag, attrs, ...children) {
  return apply(document.createElement(tag), attrs, children);
}

/** s("path", { d: "M0 0" }): the same for SVG elements. */
export function s(tag, attrs, ...children) {
  return apply(document.createElementNS(SVG_NS, tag), attrs, children);
}

/** Join class names, dropping falsy parts. */
export const cx = (...parts) => parts.filter(Boolean).join(" ");

/** Set styles from an object; keys starting with "--" are custom properties. */
export function setStyle(node, styles) {
  for (const [k, v] of Object.entries(styles)) {
    if (v === null || v === undefined || v === false) node.style.removeProperty(k.startsWith("--") ? k : kebab(k));
    else node.style.setProperty(k.startsWith("--") ? k : kebab(k), String(v));
  }
  return node;
}

/** Set or remove attributes: null, undefined and false remove, true sets "". */
export function setAttrs(node, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) node.removeAttribute(k);
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  return node;
}

const kebab = (k) => k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());

let uid = 0;
/** A document-unique id, for SVG defs and aria wiring. */
export const nextId = (prefix = "eva") => `${prefix}-${(++uid).toString(36)}`;
