// Draws `title` hints inside the page. The WebView's own hints are windows of their own, and
// with `--disable-direct-composition` (tauri.conf.json, keeps the game smooth) Windows shows
// those empty. Lists have the same problem; `.select` in styles.css solves it for them.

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

/** The nearest element with a hint, and its text. An SVG shape carries it in a <title> child. */
function hintOf(target: Element): { owner: Element; text: string } | null {
  for (let el: Element | null = target; el; el = el.parentElement) {
    const text = el.getAttribute("title") ?? (el instanceof SVGElement ? el.querySelector(":scope > title")?.textContent : null);
    if (text) return { owner: el, text };
  }
  return null;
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
    const hint = owner?.isConnected ? hintOf(owner) : null;
    if (!hint) return;
    tip.textContent = hint.text;
    tip.showPopover();
    const at = placeTip(pointer, tip.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
    if (!at) return hide();
    tip.style.left = `${at.x}px`;
    tip.style.top = `${at.y}px`;
  };

  document.addEventListener("pointerover", (e) => {
    const next = e.target instanceof Element ? (hintOf(e.target)?.owner ?? null) : null;
    pointer = { x: e.clientX, y: e.clientY };
    if (next === owner) return;
    hide();
    owner = next;
    if (owner) timer = window.setTimeout(show, DELAY_MS);
  });
  document.addEventListener("pointermove", (e) => {
    pointer = { x: e.clientX, y: e.clientY };
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => {
    hide();
    owner = null;
  });
  for (const type of ["pointerdown", "keydown", "scroll", "blur"]) window.addEventListener(type, hide, { capture: true, passive: true });
}
