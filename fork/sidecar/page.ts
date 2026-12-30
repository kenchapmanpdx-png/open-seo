import type { Page } from "@playwright/test";

/** Shared by the render and axe engines. */
export const VIEWPORTS = {
  mobile: {
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
  },
  desktop: {
    viewport: { width: 1350, height: 940 },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  },
} as const;

/** Scroll in viewport steps so lazy content and observers fire. */
export async function scrollToEnd(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight && y < 50_000; ) {
      y += window.innerHeight;
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 150));
    }
  });
}
