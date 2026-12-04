import type { TOCTreeNode } from "@docusaurus/theme-common/internal";
import type { WrapperProps } from "@docusaurus/types";
import type { LineSidebarItem } from "@site/src/components/react-bits/line-sidebar";
import type TOCType from "@theme/TOC";
import type { RefObject } from "react";

import { useThemeConfig } from "@docusaurus/theme-common";
import {
  useFilteredAndTreeifiedTOC,
  useTOCHighlight,
} from "@docusaurus/theme-common/internal";
import LineSidebar from "@site/src/components/react-bits/line-sidebar";
import TOC from "@theme-original/TOC";
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./styles.module.css";

type Props = WrapperProps<typeof TOCType>;

// Own class names so this highlight instance never touches the original TOC's
// links (useTOCHighlight finds links with getElementsByClassName).
const LINK_CLASS_NAME = "line-sidebar__link";
const LINK_ACTIVE_CLASS_NAME = "line-sidebar__link--active";

function flatten(tree: readonly TOCTreeNode[]): LineSidebarItem[] {
  const items: LineSidebarItem[] = [];
  tree.forEach((node, topIndex) => {
    items.push({
      html: node.value,
      id: node.id,
      index: String(topIndex + 1).padStart(2, "0"),
      sub: false,
    });
    // Deeper levels collapse into one indented level to stay readable.
    const walk = (children: readonly TOCTreeNode[]) => {
      for (const child of children) {
        items.push({ html: child.value, id: child.id, sub: true });
        walk(child.children);
      }
    };
    walk(node.children);
  });
  return items;
}

/** Fades the fixed sidebar out while the page footer would run under it. */
function useHideOverFooter(rootRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    const footer = document.querySelector("footer");
    if (!(root && footer)) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const overlaps =
        footer.getBoundingClientRect().top <
        root.getBoundingClientRect().bottom + 16;
      root.toggleAttribute("data-over-footer", overlaps);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    update();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [rootRef]);
}

function TOCLineSidebar({ toc, minHeadingLevel, maxHeadingLevel }: Props) {
  const { tableOfContents } = useThemeConfig();
  const min = minHeadingLevel ?? tableOfContents.minHeadingLevel;
  const max = maxHeadingLevel ?? tableOfContents.maxHeadingLevel;
  const tree = useFilteredAndTreeifiedTOC({
    maxHeadingLevel: max,
    minHeadingLevel: min,
    toc,
  });
  const items = useMemo(() => flatten(tree), [tree]);
  const highlight = useMemo(
    () => ({
      linkActiveClassName: LINK_ACTIVE_CLASS_NAME,
      linkClassName: LINK_CLASS_NAME,
      maxHeadingLevel: max,
      minHeadingLevel: min,
    }),
    [min, max],
  );
  useTOCHighlight(highlight);

  // useTOCHighlight toggles a class on the active link; mirror it into state
  // so Line Sidebar can animate and mark the active item.
  const rootRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const sync = () => {
      const links = Array.from(root.getElementsByClassName(LINK_CLASS_NAME));
      const index = links.findIndex((link) =>
        link.classList.contains(LINK_ACTIVE_CLASS_NAME),
      );
      setActiveIndex(index === -1 ? null : index);
    };
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributeFilter: ["class"],
      attributes: true,
      subtree: true,
    });
    sync();
    return () => observer.disconnect();
  }, []);
  useHideOverFooter(rootRef);

  return (
    <div className={styles.lineSidebar} ref={rootRef}>
      <LineSidebar
        activeIndex={activeIndex}
        ariaLabel="Table of contents"
        className={`${styles.nav} thin-scrollbar`}
        fontSize={0.8}
        itemGap={6}
        items={items}
        linkClassName={LINK_CLASS_NAME}
        markerGap={6}
        markerLength={24}
        maxShift={8}
        proximityRadius={60}
        tickScale={0.5}
      />
    </div>
  );
}

export default function TOCWrapper(props: Props) {
  return (
    <>
      <TOC {...props} className={clsx(props.className, styles.original)} />
      <TOCLineSidebar {...props} />
    </>
  );
}
