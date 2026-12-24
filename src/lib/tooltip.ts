// Draws `title` hints inside the page. The WebView's own hints are windows of their own, and
// with `--disable-direct-composition` (tauri.conf.json, keeps the game smooth) Windows shows
// those empty. So a hint is taken off its elements while the pointer is on them, or both would
// show. Lists have the same problem; `.select` in styles.css solves it for them.

const DELAY_MS = 450;
const GAP = 18;
const EDGE = 6;

type Point = { x: number; y: number };
type Size = { width: number; height: number };

/** Below the pointer, above it when there is no room, always inside the window. Null when it fits nowhere. */
export function placeTip(pointer: Point, tip: Size, view: Size): Point | null {
  const x = Math.max(EDGE, Math.min(pointer.x, view.width - tip.width - EDGE));
  const below = pointer.y + GAP;
  if (below + tip.height + EDGE <= view.height) return { x, y: below };
  const above = pointer.y - tip.height - EDGE;
  return above >= EDGE ? { x, y: above } : null;
}

/** Hints taken off their elements, with what puts each back. */
const taken = new Map<Element, { text: string; restore: () => void }>();

/** Takes the hint off one element. An SVG shape carries it in a <title> child. */
function take(el: Element): void {
  const text = el.getAttribute("title");
  if (text) {
    // An icon button has no other name than its hint, so it keeps that one for screen readers.
    const nameless = !el.hasAttribute("aria-label") && !el.textContent?.trim();
    if (nameless) el.setAttribute("aria-label", text);
    el.removeAttribute("title");
    taken.set(el, {
      text,
      restore: () => {
        if (nameless) el.removeAttribute("aria-label");
        if (!el.hasAttribute("title")) el.setAttribute("title", text);
      },
    });
    return;
  }
  const child = el instanceof SVGElement ? el.querySelector(":scope > title") : null;
  const shape = child?.textContent;
  if (!child || !shape) return;
  child.textContent = "";
  taken.set(el, {
    text: shape,
    restore: () => {
      if (!child.textContent) child.textContent = shape;
    },
  });
}

/** Takes every hint from `target` up, since the WebView falls back to the next one above. Returns the nearest element with one. */
function takeAll(target: Element): Element | null {
  let owner: Element | null = null;
  for (let el: Element | null = target; el; el = el.parentElement) {
    take(el);
    if (!owner && taken.has(el)) owner = el;
  }
  return owner;
}

function putBack(): void {
  for (const hint of taken.values()) hint.restore();
  taken.clear();
}

/** Call once per window. Only Windows needs it. */
export function installTooltips(): void {
  if (!navigator.userAgent.includes("Windows")) return;
  const tip = document.createElement("div");
  tip.className = "tooltip";
  // The accessible name still comes from `title`; the popover sits above dialogs.
  tip.setAttribute("aria-hidden", "true");
  tip.popover = "manual";
  document.body.append(tip);

  let owner: Element | null = null;
  let timer: number | undefined;
  let pointer: Point = { x: 0, y: 0 };

  const hide = () => {
    window.clearTimeout(timer);
    if (tip.matches(":popover-open")) tip.hidePopover();
  };
  const show = () => {
    const text = owner?.isConnected ? taken.get(owner)?.text : null;
    if (!text) return;
    tip.textContent = text;
    tip.classList.toggle("lines", text.includes("\n"));
    tip.showPopover();
    const at = placeTip(pointer, tip.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
    if (!at) return hide();
    tip.style.left = `${at.x}px`;
    tip.style.top = `${at.y}px`;
  };

  document.addEventListener("pointerover", (e) => {
    putBack();
    const next = e.target instanceof Element ? takeAll(e.target) : null;
    pointer = { x: e.clientX, y: e.clientY };
    if (next === owner) return;
    hide();
    owner = next;
    if (owner) timer = window.setTimeout(show, DELAY_MS);
  });
  document.addEventListener("pointermove", (e) => {
    pointer = { x: e.clientX, y: e.clientY };
    // A hint that changed under the pointer, like the souls of a running match.
    if (owner?.hasAttribute("title")) take(owner);
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => {
    hide();
    putBack();
    owner = null;
  });
  for (const type of ["pointerdown", "keydown", "scroll", "blur"]) window.addEventListener(type, hide, { capture: true, passive: true });
}
