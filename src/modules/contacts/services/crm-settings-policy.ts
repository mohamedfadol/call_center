import { z } from "zod";
export const historyPageSize = z.number().int().min(1).max(100);
export const crmSettingsInput = z
  .object({
    requireTeamForOwner: z.boolean(),
    ownershipHistoryPageSize: historyPageSize,
    expectedRevision: z.number().int().positive().nullable(),
  })
  .strict();
export function permitsOwnership(
  settings: { requireTeamForOwner: boolean } | null,
  ownerId: string | null,
  teamId: string | null,
): boolean {
  return !settings?.requireTeamForOwner || !ownerId || !!teamId;
}
