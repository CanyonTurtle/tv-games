// A tiny element builder: h("div.card.big", {onclick}, child, "text", ...)
// Views redraw from state each time it changes; `draw` swaps a root's
// children in one go and keeps the scroll position.
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  if (props && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith("--")) el.style.setProperty(sk, sv);
        else el.style[sk] = sv;
      }
    } else if (k === "innerHTML") el.innerHTML = v;
    else if (k === "class") el.className += ` ${v}`;
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function draw(root, ...children) {
  const y = root.scrollTop;
  root.replaceChildren(...children.flat(Infinity).filter(Boolean));
  root.scrollTop = y;
}

// A horizontal bar (hp), 0..1
export function bar(value, max, cls = "") {
  const pct = Math.max(0, Math.min(1, max ? value / max : 0)) * 100;
  return h(`div.bar${cls ? "." + cls : ""}`, h("div.fill", { style: { width: `${pct}%` } }));
}
