import { expect, it } from "vitest";
import { sharedBrowser } from "./browser";

function launcher() {
  const launched: { up: boolean }[] = [];
  const launch = async () => {
    const state = { up: true };
    launched.push(state);
    await new Promise((r) => setTimeout(r, 5));
    return {
      id: launched.length,
      isConnected: () => state.up,
      close: async () => {
        state.up = false;
      },
    };
  };
  return { launched, launch };
}

it("launches a crashed browser again, once for every task that asks", async () => {
  const { launched, launch } = launcher();
  const { live } = await sharedBrowser(launch);
  expect((await live()).id).toBe(1);
  launched[0].up = false;
  const ids = (await Promise.all([live(), live(), live()])).map((b) => b.id);
  expect(ids).toEqual([2, 2, 2]);
  expect(launched).toHaveLength(2);
});

it("leaves one browser when health is asked during a recycle", async () => {
  const { launched, launch } = launcher();
  const { live, recycle } = await sharedBrowser(launch);
  const done = recycle();
  await Promise.resolve();
  await Promise.all([live(), live(), done]);
  expect(launched.filter((b) => b.up)).toHaveLength(1);
  expect(launched).toHaveLength(2);
});
