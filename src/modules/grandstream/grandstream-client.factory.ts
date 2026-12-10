import type { PrismaClient } from "../../../generated/prisma/client";
import { decrypt } from "../pbx/pbx-crypto";
import { allowedHost } from "../pbx/pbx-endpoint";
import { pbxSessionCoordinator } from "./pbx-session-coordinator";
import { GrandstreamClient } from "./grandstream.client";

export interface PbxConnectionRecord {
  host: string;
  port: number;
  username: string;
  passwordEncrypted: string;
}

export function connectionConfig(server: PbxConnectionRecord) {
  if (!allowedHost(server.host) || server.port !== 18089) {
    throw new Error("Endpoint outside approved PBX network");
  }
  const password = decrypt(server.passwordEncrypted);
  if (!server.username.trim() || !password)
    throw new Error("Missing PBX credentials");
  return {
    host: server.host,
    port: server.port,
    username: server.username,
    password,
  };
}

export async function createPbxClient(
  prisma: PrismaClient,
  pbxServerId: string,
  options: { allowDisabledForInventory?: boolean } = {},
): Promise<GrandstreamClient> {
  const server = await prisma.pbxServer.findFirstOrThrow({
    where: {
      id: pbxServerId,
      ...(options.allowDisabledForInventory ? {} : { enabled: true }),
    },
  });
  const config = connectionConfig(server);
  const release = await pbxSessionCoordinator.acquire(
    `${config.host}:${config.port}`,
  );
  try {
    const client = new GrandstreamClient(config);
    const logout = client.logout.bind(client);
    let closing: Promise<void> | undefined;
    client.logout = () =>
      (closing ??= (async () => {
        try {
          await logout();
        } finally {
          release();
        }
      })());
    return client;
  } catch (error) {
    release();
    throw error;
  }
}
