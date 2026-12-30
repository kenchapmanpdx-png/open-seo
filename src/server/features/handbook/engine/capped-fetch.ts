import type { SafeFetch } from "@/server/features/handbook/contracts/collectors";

/** Off-site fetches one check may make (P5-03 reads a few cited sources). */
const CHECK_OFFSITE_FETCHES = 10;

/** A SafeFetch that throws after `limit` calls (contracts 1.3.0). */
export function cappedFetch(
  fetch: SafeFetch,
  limit = CHECK_OFFSITE_FETCHES,
): SafeFetch {
  let used = 0;
  return async (...args) => {
    if (++used > limit)
      throw new Error(`off-site fetch limit (${limit}) reached for this check`);
    return fetch(...args);
  };
}
