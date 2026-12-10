import { prisma } from "../../../shared/prisma";
import { createPbxClient } from "../grandstream/grandstream-client.factory";
import { readAllLiveTrunks } from "../grandstream/grandstream-trunk-ownership.service";
export { allowedHost } from "./pbx-endpoint";

export const publicServer = {
  id: true,
  code: true,
  name: true,
  host: true,
  port: true,
  username: true,
  enabled: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function inventory(id: string) {
  const client = await createPbxClient(prisma, id, {
    allowDisabledForInventory: true,
  });
  try {
    return await readAllLiveTrunks(client);
  } finally {
    await client.logout().catch(() => undefined);
  }
}
