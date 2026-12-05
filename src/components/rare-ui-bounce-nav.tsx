// Adapted from Rare UI Bounce Sidebar. Copyright (c) 2026 Swami Malode.
// See rare-ui-license.txt for license and attribution terms.
import { arc } from "motion";
import { motion, useAnimate, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

type Destination = {
  label: string;
  icon: ReactNode;
  count?: number;
};

export function RareUiBounceNav({
  destinations,
  active,
  onSelect,
}: {
  destinations: readonly Destination[];
  active: number;
  onSelect: (index: number) => void;
}) {
  const [dot, animate] = useAnimate<HTMLSpanElement>();
  const track = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const hasPosition = useRef(false);
  const [positioned, setPositioned] = useState(false);
  const reduceMotion = useReducedMotion();

  useLayoutEffect(() => {
    const row = rows.current[active];
    const marker = dot.current;
    const list = track.current;
    if (!row || !marker || !list) {
      hasPosition.current = false;
      setPositioned(false);
      return;
    }

    let targetY: number | undefined;
    let inFlight: ReturnType<typeof animate> | undefined;

    const position = (allowBounce: boolean) => {
      const rowHeight = row.offsetHeight;
      const markerHeight = marker.offsetHeight;
      if (!rowHeight || !markerHeight) {
        inFlight?.stop();
        inFlight = undefined;
        targetY = undefined;
        hasPosition.current = false;
        setPositioned(false);
        return;
      }

      const dpr = window.devicePixelRatio || 1;
      const y =
        Math.round((row.offsetTop + (rowHeight - markerHeight) / 2) * dpr) /
        dpr;
      if (y === targetY) return;
      targetY = y;

      const from =
        marker.getBoundingClientRect().top - list.getBoundingClientRect().top;
      const delta = y - from;
      const shouldBounce =
        allowBounce &&
        !reduceMotion &&
        hasPosition.current &&
        Math.abs(delta) >= 1;
      inFlight?.stop();
      const playback = animate(
        marker,
        { x: 0, y },
        shouldBounce
          ? {
              duration: 0.25,
              ease: "easeOut",
              path: arc({
                strength: Math.min(0.8, 14 / Math.abs(delta)),
                direction: delta > 0 ? "ccw" : "cw",
              }),
            }
          : { duration: 0 },
      );
      inFlight = playback;

      if (!hasPosition.current) {
        void playback.then(() => {
          if (inFlight !== playback) return;
          hasPosition.current = true;
          setPositioned(true);
        });
      }
    };

    position(true);
    const observer = new ResizeObserver(() => position(false));
    observer.observe(list);
    return () => {
      observer.disconnect();
      inFlight?.stop();
      inFlight = undefined;
    };
  }, [active, animate, dot, reduceMotion]);

  return (
    <nav className="bounce-nav" aria-label="Workspace">
      <div className="nav-label">Workspace</div>
      <div ref={track} className="bounce-nav-list" data-slot="bounce-sidebar">
        <span
          ref={dot}
          className="bounce-nav-indicator"
          data-visible={active >= 0 && positioned}
          aria-hidden="true"
        />
        {destinations.map(({ label, icon, count }, index) => (
          <motion.button
            key={label}
            ref={(row) => {
              rows.current[index] = row;
            }}
            type="button"
            data-slot="bounce-sidebar-item"
            data-active={active === index}
            className={`nav-item${active === index ? " selected" : ""}`}
            aria-current={active === index ? "page" : undefined}
            aria-label={label}
            onClick={() => onSelect(index)}
          >
            <span className="sidebar-nav-icon">{icon}</span>
            <span className="sidebar-item-label">{label}</span>
            {count !== undefined && <span className="nav-count">{count}</span>}
            <span className="sidebar-tooltip" aria-hidden="true">
              {label}
            </span>
          </motion.button>
        ))}
      </div>
    </nav>
  );
}
