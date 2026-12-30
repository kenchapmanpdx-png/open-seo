import { z } from "zod";
import { siteTierSchema } from "@/server/features/handbook/contracts/status";
import { coverageExtraSchema } from "@/server/features/handbook/contracts/exports";

/**
 * What the checks unit keeps for the report unit; `rowsSaved` = the report
 * step's count (WO-B20-006). The coverage extras are kept so the report rebuild
 * can quote them (ADR-040).
 */
export const runSummarySchema = z.object({
  tier: siteTierSchema,
  coverage: coverageExtraSchema
    .extend({
      discovered: z.number(),
      read: z.number(),
      capped: z.boolean(),
    })
    .nullable(),
  rowsSaved: z.number().optional(),
});
