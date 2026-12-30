type SharedBrowser = { isConnected: () => boolean; close: () => Promise<void> };

/**
 * The one browser render and axe tasks share. One that crashed (or was closed
 * for a recycle) is launched again for the next task, once for everybody who
 * asks meanwhile; without this every later task failed after a crash while
 * `/health` still answered ok.
 */
export async function sharedBrowser<B extends SharedBrowser>(
  launch: () => Promise<B>,
) {
  let browser = await launch();
  let launching: Promise<B> | null = null;
  const live = async () => {
    if (browser.isConnected()) return browser;
    launching ??= launch()
      .then((b) => (browser = b))
      .finally(() => {
        launching = null;
      });
    return launching;
  };
  const recycle = async () => {
    await browser.close().catch(() => {});
    await live();
  };
  return { live, recycle };
}
