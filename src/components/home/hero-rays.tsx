import type { ComponentType } from "react";
import type { SideRaysProps } from "../react-bits/side-rays";

import { useColorMode } from "@docusaurus/theme-common";
import { useEffect, useState } from "react";
import styles from "./styles.module.css";

type IdleWindow = Window & {
  cancelIdleCallback?: (handle: number) => void;
  requestIdleCallback?: (
    callback: () => void,
    options?: { timeout: number },
  ) => number;
};

/** Decorative Side Rays behind the hero. The WebGL chunk is fetched after the
    page is idle and only where WebGL2 exists, so it stays off the LCP path. */
export default function HeroRays() {
  const { colorMode } = useColorMode();
  const [Rays, setRays] = useState<ComponentType<SideRaysProps> | null>(null);

  useEffect(() => {
    if (!("WebGL2RenderingContext" in window)) return;
    const idle = window as IdleWindow;
    let cancelled = false;
    const load = () => {
      import("../react-bits/side-rays")
        .then((module) => {
          if (!cancelled) setRays(() => module.default);
        })
        .catch(() => {
          // Purely decorative: the hero is complete without it.
        });
    };
    if (idle.requestIdleCallback) {
      const handle = idle.requestIdleCallback(load, { timeout: 3000 });
      return () => {
        cancelled = true;
        idle.cancelIdleCallback?.(handle);
      };
    }
    const timer = window.setTimeout(load, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const light = colorMode === "light";
  return (
    <div aria-hidden="true" className={styles.heroRays}>
      {Rays ? (
        <Rays
          blend={0.45}
          intensity={light ? 1.6 : 2.2}
          lightMode={light}
          maxDevicePixelRatio={1}
          opacity={light ? 0.55 : 0.85}
          origin="top-right"
          rayColor1="#f49f3f"
          rayColor2="#ffd9a8"
          speed={1.5}
        />
      ) : null}
    </div>
  );
}
