
import type { Server, Socket } from 'socket.io';
import { AgentPresenceService } from './services/agent-presence.service';
import type { AgentIdentity } from './agent-presence.types';

export type ResolveSocketIdentity = (
  socket: Socket,
) => AgentIdentity | null;

export function registerAgentPresenceSocketHandlers(
  io: Server,
  resolveIdentity: ResolveSocketIdentity,
  service = new AgentPresenceService(),
): void {
  const publishSnapshot = async (
    identity: AgentIdentity,
  ): Promise<void> => {
    const snapshot = await service.getSnapshot(identity);
    io.to(`organization:${identity.organizationId}`).emit(
      'agent.presence.updated',
      snapshot,
    );
  };

  io.on('connection', (socket) => {
    const identity = resolveIdentity(socket);
    if (!identity) {
      socket.disconnect(true);
      return;
    }
 
    void socket.join(`organization:${identity.organizationId}`);
    let disconnected = false;
    let registered = false;
    void (async () => {
      try {
        await service.connect(identity, socket.id);
        registered = true;
        if (disconnected) {
          await service.disconnect(identity, socket.id);
          return;
        }
        await publishSnapshot(identity);
      } catch (error) {
        console.error('[Agent Presence] Connect failed:', error);
        socket.disconnect(true);
      }
    })();

    socket.on('agent.presence.heartbeat', async () => {
      if (!registered || disconnected) return;
      try {
        await service.heartbeat(identity, socket.id);
      } catch (error) {
        console.error('[Agent Presence] Heartbeat failed:', error);
      }
    });

    socket.on('disconnect', () => {
      disconnected = true;
      void (async () => {
        try {
          if (registered) {
            await service.disconnect(identity, socket.id);
          }
          await publishSnapshot(identity);
        } catch (error) {
          console.error('[Agent Presence] Disconnect failed:', error);
        }
      })();
    });
  });
}
