import prisma from "../../../shared/prisma";
import { connectionConfig } from "./grandstream-client.factory";
import { GrandstreamWebSocket } from "./grandstream.websocket";
import type { GrandstreamCallEvent } from "./grandstream.events.types";

export interface PbxEventContext {
  pbxServerId: string;
  serverCode: string;
}

type Entry = { fingerprint: string; socket: GrandstreamWebSocket };
type EventHandler = (
  context: PbxEventContext,
  event: GrandstreamCallEvent,
) => Promise<void>;

export class GrandstreamConnectionManager {
  private readonly connections = new Map<string, Entry>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private generation = 0;
  private inFlight: Promise<void> | undefined;

  constructor(
    private readonly onEvent: EventHandler,
    private readonly refreshMs = 30_000,
    private readonly onSubscribed?: (context: PbxEventContext) => void,
  ) {
    if (!Number.isSafeInteger(refreshMs) || refreshMs < 5000) {
      throw new Error("Invalid PBX refresh interval");
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const generation = ++this.generation;
    void this.tick(generation);
  }

  async stop(): Promise<void> {
    this.running = false;
    ++this.generation;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    for (const entry of this.connections.values()) entry.socket.stop();
    this.connections.clear();
    await this.inFlight;
  }

  private async tick(generation: number): Promise<void> {
    if (!this.running || generation !== this.generation) return;
    const task = this.reconcile(generation).catch(() => {
      console.error(
        "[PBX Manager] Database reconciliation failed; existing connections retained",
      );
    });
    this.inFlight = task;
    await task;
    if (this.inFlight === task) this.inFlight = undefined;
    if (this.running && generation === this.generation) {
      this.timer = setTimeout(() => void this.tick(generation), this.refreshMs);
    }
  }

  private async reconcile(generation: number): Promise<void> {
    const servers = await prisma.pbxServer.findMany({
      where: { enabled: true },
      select: {
        id: true,
        code: true,
        host: true,
        port: true,
        username: true,
        passwordEncrypted: true,
        updatedAt: true,
      },
    });
    if (!this.running || generation !== this.generation) return;
    const enabled = new Set(servers.map((server) => server.id));
    for (const [id, entry] of this.connections) {
      if (!enabled.has(id)) {
        entry.socket.stop();
        this.connections.delete(id);
        console.info("[PBX Manager] Removed", id);
      }
    }
    for (const server of servers) {
      const fingerprint = server.updatedAt.toISOString();
      const previous = this.connections.get(server.id);
      if (previous?.fingerprint === fingerprint) continue;
      previous?.socket.stop();
      this.connections.delete(server.id);
      try {
        const config = connectionConfig(server);
        const context: PbxEventContext = {
          pbxServerId: server.id,
          serverCode: server.code,
        };
        const socket = new GrandstreamWebSocket(
          async (event) => {
            if (
              this.running &&
              this.connections.get(server.id)?.socket === socket
            ) {
              await this.onEvent(context, event);
            }
          },
          async () => {
            if (
              this.running &&
              this.connections.get(server.id)?.socket === socket
            ) {
              console.info("[PBX Manager] Subscribed", context);
              this.onSubscribed?.(context);
            }
          },
          config,
        );
        this.connections.set(server.id, { fingerprint, socket });
        socket.start();
      } catch {
        this.connections.get(server.id)?.socket.stop();
        this.connections.delete(server.id);
        console.error("[PBX Manager] Server configuration rejected", server.id);
      }
    }
  }
}
