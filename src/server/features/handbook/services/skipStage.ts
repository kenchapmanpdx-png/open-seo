import { prepareStage, type HandbookRunParams } from "./HandbookRunService";
import {
  skipUnit,
  STEP_FAILED,
  type StageName,
} from "@/server/features/handbook/engine/stages";

/** A unit that failed its retry too: its items read the reason, the run goes on. */
export async function skipStage(
  input: HandbookRunParams & { startedAt: string },
  stage: StageName,
  batch: number,
  error: unknown,
) {
  const { ctx } = await prepareStage(input, input.startedAt);
  const reason = `${STEP_FAILED}: ${String(error).slice(0, 200)}`;
  return skipUnit(stage, batch, ctx, reason);
}
