// Drag to reorder, for a row or a small grid of tiles (the deck screen's instruction cards, the card
// editor's strip): the tile follows the pointer and the others make room as it passes over them.
// A press without a drag is a plain click (the tile's own click handler): after a drag, justDragged()
// tells that handler to ignore the click that may follow.

// A tile in hand: a redraw now would take it from under the pointer (the drag would never end, its
// float left behind). Redraws wait for it to be put down (whenPutDown).
let held = 0, waiting = null;
export const dragStarted = () => { held++; };
export function dragEnded() {
  if (held === 0 || --held > 0) return;
  const f = waiting; waiting = null; f?.();
}
/** Runs fn now, or once the tile in hand is put down (the latest fn only: each redraws everything). */
export function whenPutDown(fn) { if (held) waiting = fn; else fn(); }

/** Whether a tile was just dropped (so a click now is the drag's, not a click). */
export const justDragged = (item) => Date.now() - (+item.dataset.dropped || 0) < 300;

/** Makes `item` draggable among `list()` (the tiles that can move, in order, `item` among them).
 *  onDrop(from, to) when it lands somewhere new. */
export function reorderable(item, { list, onDrop }) {
  item.style.touchAction = "none";
  item.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".del")) return;
    const sx = e.clientX, sy = e.clientY;
    let drag = null;
    item.setPointerCapture(e.pointerId);
    const home = () => { const t = item.style.transform; item.style.transform = ""; const r = item.getBoundingClientRect(); item.style.transform = t; return r; };
    const move = (ev) => {
      if (!drag) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        const r = home();
        drag = { from: list().indexOf(item), dx: sx - r.left, dy: sy - r.top };
        item.classList.add("dragging");
        dragStarted();
      }
      // Over another tile: take its place (the others shift along).
      for (const other of list()) {
        if (other === item) continue;
        const r = other.getBoundingClientRect();
        if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) continue;
        const all = list(), i = all.indexOf(item), j = all.indexOf(other);
        other.parentNode.insertBefore(item, j < i ? other : other.nextSibling);
        break;
      }
      const r = home();
      item.style.transform = `translate(${ev.clientX - drag.dx - r.left}px, ${ev.clientY - drag.dy - r.top}px)`;
    };
    const up = (ev) => {
      item.removeEventListener("pointermove", move); item.removeEventListener("pointerup", up); item.removeEventListener("pointercancel", up);
      if (!drag) return;
      item.style.transform = "";
      item.classList.remove("dragging");
      item.dataset.dropped = Date.now();
      const to = list().indexOf(item);
      try { if (to !== drag.from) onDrop(drag.from, to); } finally { dragEnded(); }
    };
    item.addEventListener("pointermove", move); item.addEventListener("pointerup", up); item.addEventListener("pointercancel", up);
  });
}
