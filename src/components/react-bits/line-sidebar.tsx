/* Adapted from React Bits LineSidebar (TS + CSS variant).
   https://github.com/DavidHDev/react-bits - Copyright (c) 2026 David Haz.
   MIT + Commons Clause License Condition v1.0; see ./LICENSE.md.
   Changes: items are real links (table-of-contents entries) instead of
   clickable list items, the active item is controlled by the caller, items
   may be nested one level, and the active item is kept in view inside the
   scrollable list. */

import type { CSSProperties, PointerEvent } from "react";

import Link from "@docusaurus/Link";
import { useCallback, useEffect, useRef } from "react";
import "./line-sidebar.css";

type Falloff = "linear" | "smooth" | "sharp";

export interface LineSidebarItem {
  /** Heading HTML provided by the MDX loader (trusted, like TOCItems). */
  html: string;
  id: string;
  /** Two-digit number shown before top-level items; omitted for sub-items. */
  index?: string;
  sub: boolean;
}

export interface LineSidebarProps {
  accentColor?: string;
  activeIndex?: number | null;
  ariaLabel?: string;
  className?: string;
  falloff?: Falloff;
  fontSize?: number;
  itemGap?: number;
  items: readonly LineSidebarItem[];
  linkClassName?: string;
  markerColor?: string;
  markerGap?: number;
  markerLength?: number;
  maxShift?: number;
  proximityRadius?: number;
  scaleTick?: boolean;
  smoothing?: number;
  textColor?: string;
  tickScale?: number;
}

const FALLOFF_CURVES: Record<Falloff, (p: number) => number> = {
  linear: (p) => p,
  sharp: (p) => p * p * p,
  smooth: (p) => p * p * (3 - 2 * p),
};

const SETTLE_EPSILON = 0.0015;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function prefersReducedMotion() {
  return window.matchMedia(REDUCED_MOTION).matches;
}

/** Eases one item's --effect toward its target; returns true once settled. */
function stepItem(el: HTMLElement, current: number, target: number, k: number) {
  const next = current + (target - current) * k;
  const settled = Math.abs(target - next) < SETTLE_EPSILON;
  const value = settled ? target : next;
  el.style.setProperty("--effect", value.toFixed(4));
  return { settled, value };
}

/** The rendered <li> items, in order. */
function listItems(list: HTMLUListElement | null) {
  return list ? (Array.from(list.children) as HTMLElement[]) : [];
}

/** Scrolls the list container (not the page) so the item is fully visible. */
function keepInView(scroller: HTMLElement, item: HTMLElement) {
  const margin = 24;
  const top = item.offsetTop - margin;
  const bottom = item.offsetTop + item.offsetHeight + margin;
  let next: number | null = null;
  if (top < scroller.scrollTop) {
    next = top;
  } else if (bottom > scroller.scrollTop + scroller.clientHeight) {
    next = bottom - scroller.clientHeight;
  }
  if (next === null) return;
  scroller.scrollTo({
    behavior: prefersReducedMotion() ? "auto" : "smooth",
    top: Math.max(0, next),
  });
}

export default function LineSidebar({
  items,
  accentColor = "var(--ifm-color-primary)",
  textColor = "var(--ifm-color-emphasis-700)",
  markerColor = "var(--ifm-color-emphasis-400)",
  activeIndex = null,
  ariaLabel,
  proximityRadius = 100,
  maxShift = 30,
  falloff = "smooth",
  markerLength = 60,
  markerGap = 0,
  tickScale = 0.5,
  scaleTick = true,
  itemGap = 20,
  fontSize = 1.1,
  smoothing = 100,
  linkClassName = "line-sidebar__link",
  className = "",
}: LineSidebarProps) {
  const navRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const targetsRef = useRef<number[]>([]);
  const currentRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef(0);
  const activeRef = useRef<number | null>(activeIndex);
  const smoothingRef = useRef(smoothing);

  activeRef.current = activeIndex;
  smoothingRef.current = smoothing;

  // Single rAF loop that eases every item's --effect toward its target using
  // frame-rate independent exponential smoothing, so color, shift and scale
  // all move together without staggering CSS transitions.
  const runFrame = useCallback((now: number) => {
    const dt = Math.min((now - lastRef.current) / 1000, 0.05);
    lastRef.current = now;
    const tau = Math.max(smoothingRef.current, 1) / 1000;
    const k = prefersReducedMotion() ? 1 : 1 - Math.exp(-dt / tau);

    let moving = false;
    listItems(listRef.current).forEach((el, i) => {
      const target = Math.max(
        targetsRef.current[i] || 0,
        activeRef.current === i ? 1 : 0,
      );
      const step = stepItem(el, currentRef.current[i] || 0, target, k);
      currentRef.current[i] = step.value;
      moving ||= !step.settled;
    });

    rafRef.current = moving ? requestAnimationFrame(runFrame) : null;
  }, []);

  const startLoop = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
    }
    lastRef.current = performance.now();
    rafRef.current = requestAnimationFrame(runFrame);
  }, [runFrame]);

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLUListElement>) => {
      const ease = FALLOFF_CURVES[falloff] ?? FALLOFF_CURVES.linear;
      listItems(listRef.current).forEach((el, i) => {
        const rect = el.getBoundingClientRect();
        const distance = Math.abs(event.clientY - (rect.top + rect.height / 2));
        targetsRef.current[i] = ease(
          Math.max(0, 1 - distance / proximityRadius),
        );
      });
      startLoop();
    },
    [falloff, proximityRadius, startLoop],
  );

  const handlePointerLeave = useCallback(() => {
    targetsRef.current = targetsRef.current.map(() => 0);
    startLoop();
  }, [startLoop]);

  useEffect(() => {
    startLoop();
    const scroller = navRef.current;
    const item =
      activeIndex == null ? null : listItems(listRef.current)[activeIndex];
    if (scroller && item && scroller.offsetParent !== null) {
      keepInView(scroller, item);
    }
  }, [activeIndex, startLoop]);

  useEffect(
    () => () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    },
    [],
  );

  const classes = [
    "line-sidebar",
    "line-sidebar--markers",
    scaleTick ? "line-sidebar--scale-tick" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <nav
      aria-label={ariaLabel}
      className={classes}
      ref={navRef}
      style={
        {
          "--accent-color": accentColor,
          "--font-size": `${fontSize}rem`,
          "--item-gap": `${itemGap}px`,
          "--marker-color": markerColor,
          "--marker-gap": `${markerGap}px`,
          "--marker-length": `${markerLength}px`,
          "--max-shift": `${maxShift}px`,
          "--smoothing": `${smoothing}ms`,
          "--text-color": textColor,
          "--tick-scale": tickScale,
        } as CSSProperties
      }
    >
      <ul
        className="line-sidebar__list"
        onPointerLeave={handlePointerLeave}
        onPointerMove={handlePointerMove}
        ref={listRef}
      >
        {items.map((item, i) => (
          <li
            className={
              item.sub
                ? "line-sidebar__item line-sidebar__item--sub"
                : "line-sidebar__item"
            }
            key={item.id}
          >
            <span aria-hidden="true" className="line-sidebar__marker" />
            <Link
              aria-current={activeIndex === i ? "location" : undefined}
              className={linkClassName}
              to={`#${item.id}`}
            >
              <span className="line-sidebar__label">
                {item.index ? (
                  <span aria-hidden="true" className="line-sidebar__index">
                    {item.index}
                  </span>
                ) : null}
                <span
                  className="line-sidebar__text"
                  // Developer provided the HTML, so assume it's safe.
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: same trust model as Docusaurus TOCItems.
                  dangerouslySetInnerHTML={{ __html: item.html }}
                />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
