import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export function Popover({
  anchor,
  onClose,
  children,
  testId,
  label
}: {
  anchor: HTMLElement;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    function place() {
      const popup = ref.current;
      if (!popup) return;
      const rect = anchor.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - popup.offsetWidth - 8));
      setPosition({ top: rect.bottom + 4, left });
    }
    place();
    ref.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    document.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [anchor]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (ref.current?.contains(target) || anchor.contains(target)) return;
      closeRef.current();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      closeRef.current();
      anchor.focus();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [anchor]);

  return createPortal(
    <div
      ref={ref}
      className="pop"
      role="menu"
      aria-label={label}
      data-test-id={testId}
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const items = [...(ref.current?.querySelectorAll<HTMLElement>("button") ?? [])];
        const next = items.indexOf(document.activeElement as HTMLElement) + (event.key === "ArrowDown" ? 1 : -1);
        event.preventDefault();
        items[(next + items.length) % items.length]?.focus();
      }}
      style={position ? { top: position.top, left: position.left } : { top: 0, left: 0, visibility: "hidden" }}
    >
      {children}
    </div>,
    document.body
  );
}
