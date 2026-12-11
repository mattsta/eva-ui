// EvaElement: the base class for every eva-ui custom element.
//
//   class EvaThing extends EvaElement {
//     static props = {
//       value: { type: Number, default: 0 },       // attribute "value"
//       showValue: { type: Boolean },              // attribute "show-value"
//       tone: { type: String, default: "mint" },
//       data: { type: "json", default: () => [] }, // attribute JSON, property, or
//                                                  // <script type="application/json" data-prop="data">
//       format: { type: Function },                // property only
//     };
//     mount() {}          // on every connect: build DOM, start observers
//     render(changed) {}  // after mount and after any prop change (batched)
//   }
//   define("eva-thing", EvaThing);
//
// Elements render into light DOM (no shadow root) so the stylesheets and the
// theme cascade apply, and so page authors can restyle with plain CSS.

const kebab = (k) => k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function defaultOf(spec) {
  const d = spec.default;
  if (typeof d === "function" && spec.type !== Function) return d();
  if (d !== undefined) return d;
  return spec.type === Boolean ? false : spec.type === String ? "" : null;
}

function fromAttr(spec, raw) {
  if (raw === null) return defaultOf(spec);
  switch (spec.type) {
    case Boolean:
      return raw !== "false";
    case Number: {
      const n = raw.trim() === "" ? NaN : Number(raw);
      return Number.isFinite(n) ? n : defaultOf(spec);
    }
    case "json":
      try {
        return JSON.parse(raw);
      } catch {
        console.warn(`eva-ui: attribute value is not valid JSON: ${raw.slice(0, 60)}`);
        return defaultOf(spec);
      }
    default:
      return raw;
  }
}

const reflects = (spec) => spec.type === String || spec.type === Number || spec.type === Boolean;

function install(cls) {
  if (hasOwn(cls, "__evaAttrs")) return;
  const attrs = new Map();
  for (const [name, spec] of Object.entries(cls.props || {})) {
    const attr = spec.type === Function || spec.attr === false ? null : spec.attr || kebab(name);
    if (attr) attrs.set(attr, name);
    Object.defineProperty(cls.prototype, name, {
      configurable: true,
      enumerable: true,
      get() {
        if (hasOwn(this.__values, name)) return this.__values[name];
        return attr ? fromAttr(spec, this.getAttribute(attr)) : defaultOf(spec);
      },
      set(v) {
        if (attr && reflects(spec)) {
          // primitives live in the attribute, so CSS and devtools see them
          delete this.__values[name];
          // a Boolean that defaults to true needs an explicit "false" to turn off
          if (v === false && spec.type === Boolean && spec.default === true) this.setAttribute(attr, "false");
          else if (v === null || v === undefined || v === false) this.removeAttribute(attr);
          else this.setAttribute(attr, v === true ? "" : String(v));
        } else if (v === undefined) {
          delete this.__values[name];
        } else {
          this.__values[name] = v;
        }
        this.requestUpdate(name);
      },
    });
  }
  cls.__evaAttrs = attrs;
}

export class EvaElement extends HTMLElement {
  static props = {};

  static get observedAttributes() {
    install(this);
    return [...this.__evaAttrs.keys()];
  }

  constructor() {
    super();
    install(this.constructor);
    this.__values = {};
    this.__cleanups = [];
    this.__changed = null;
    // properties assigned before the element was upgraded
    for (const name of Object.keys(this.constructor.props || {})) {
      if (hasOwn(this, name)) {
        const v = this[name];
        delete this[name];
        this.__values[name] = v;
      }
    }
  }

  connectedCallback() {
    for (const name of Object.keys(this.__values)) {
      const spec = this.constructor.props[name];
      if (spec && reflects(spec)) {
        const v = this.__values[name];
        delete this.__values[name];
        this[name] = v;
      }
    }
    this.#readJsonChildren();
    this.mount();
    this.__changed = null;
    this.render(new Set(Object.keys(this.constructor.props || {})));
  }

  disconnectedCallback() {
    const fns = this.__cleanups;
    this.__cleanups = [];
    for (const fn of fns.reverse()) fn();
    this.unmount();
  }

  attributeChangedCallback(attr, old, value) {
    if (old === value) return;
    const name = this.constructor.__evaAttrs.get(attr);
    if (name) this.requestUpdate(name);
  }

  /** Queue a render; calls in the same task are batched into one. */
  requestUpdate(name) {
    if (!this.isConnected) return;
    if (this.__changed) {
      if (name) this.__changed.add(name);
      return;
    }
    this.__changed = new Set(name ? [name] : []);
    queueMicrotask(() => {
      const changed = this.__changed;
      this.__changed = null;
      if (changed && this.isConnected) this.render(changed);
    });
  }

  /** Register a function to run when the element disconnects. */
  cleanup(fn) {
    this.__cleanups.push(fn);
    return fn;
  }

  /** addEventListener that is removed on disconnect. */
  listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    this.cleanup(() => target.removeEventListener(type, handler, options));
  }

  /** Dispatch a bubbling CustomEvent named `eva-<name>`. Returns false if cancelled. */
  emit(name, detail, { cancelable = false } = {}) {
    return this.dispatchEvent(new CustomEvent(`eva-${name}`, { detail, bubbles: true, composed: true, cancelable }));
  }

  // <script type="application/json" data-prop="data">[...]</script> children
  #readJsonChildren() {
    for (const node of this.querySelectorAll(':scope > script[type="application/json"]')) {
      const name = node.dataset.prop || "data";
      if (!hasOwn(this.constructor.props || {}, name) || hasOwn(this.__values, name)) continue;
      try {
        this.__values[name] = JSON.parse(node.textContent);
      } catch {
        console.warn(`eva-ui: <script data-prop="${name}"> is not valid JSON`);
      }
    }
  }

  mount() {}
  unmount() {}
  render(_changed) {}
}

/** Register a custom element once; safe to call from several bundles. */
export function define(tag, cls) {
  if (!customElements.get(tag)) customElements.define(tag, cls);
  return cls;
}
