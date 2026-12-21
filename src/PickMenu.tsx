/**
 * The menu Shift opens over overlapping shapes (pickStack.ts): what is under
 * the pointer, topmost first. Pointing at an entry outlines it in the
 * drawing; clicking it (or Enter) adds it to the selection. Up and Down move
 * through it; Esc, or a click elsewhere, closes it (a Shift click on the
 * drawing then adds the topmost shape, as ever). Shift with an arrow closes
 * it and nudges the selection.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StackEntry } from "./pickStack";

export type PickState = { x: number; y: number; entries: StackEntry[] } | null;

export function PickMenu({ pick, onHover, onPick, onClose }: {
  pick: NonNullable<PickState>;
  onHover: (entry: StackEntry | null) => void;
  onPick: (entry: StackEntry) => void;
  onClose: () => void;
}) {
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x: pick.x + 14, y: pick.y + 14 });

  // Kept on screen: beside the pointer, not under it, so a Shift click there still works.
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const x = pick.x + 14 + r.width > window.innerWidth - 4 ? Math.max(4, pick.x - 14 - r.width) : pick.x + 14;
    const y = pick.y + 14 + r.height > window.innerHeight - 4 ? Math.max(4, pick.y - 14 - r.height) : pick.y + 14;
    setAt({ x, y });
  }, [pick]);

  useEffect(() => onHover(pick.entries[active] ?? null), [active, pick, onHover]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const n = pick.entries.length;
      // Shift with an arrow nudges the selection, as without the menu.
      if (e.shiftKey && e.key.startsWith("Arrow")) return onClose();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") setActive((a) => (a + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
      else if (e.key === "Enter") onPick(pick.entries[active]);
      else if (e.key === "Escape") onClose();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const down = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    const wheel = () => onClose();
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("wheel", wheel, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("wheel", wheel, true);
    };
  }, [pick, active, onPick, onClose]);

  return (
    <div ref={box} className="ymd-pick" style={{ left: at.x, top: at.y }} role="menu" aria-label="Shapes under the pointer">
      <small>Under the pointer, top first</small>
      {pick.entries.map((entry, i) => (
        <button
          key={entry.key}
          role="menuitem"
          className={i === active ? "active" : ""}
          onPointerEnter={() => setActive(i)}
          onClick={() => onPick(entry)}
        >
          {entry.label}
        </button>
      ))}
    </div>
  );
}
