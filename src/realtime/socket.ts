import 'dotenv/config';
import type {Server as HttpServer,} from 'http';
import {Server,type Socket,} from 'socket.io';
import jwt from 'jsonwebtoken';
import {prisma,} from '../../shared/prisma';

import { registerAgentPresenceSocketHandlers } from '../modules/agent-presence/agent-presence.socket';

type SocketUser = {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  role: string;
};

type TokenPayload = {
  sub?: string;
  id?: string;
  userId?: string;
  organizationId?: string;
};

let io: Server | null = null;

function organizationRoom(organizationId: string,) {
  return `organization:${organizationId}`;
}

function conversationRoom(conversationId: string,) {
  return `conversation:${conversationId}`;
}

function userRoom(userId: string,) {
  return `user:${userId}`;
}
 
async function authenticateSocket(socket: Socket): Promise<SocketUser> 
{
  const token = socket.handshake.auth?.token ?? socket.handshake.headers.authorization?.replace(/^Bearer\s+/i,'',);
  if (!token || typeof token !== 'string' ) {
    throw new Error('Authentication token missing',);
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured',);
  }

  const decoded = jwt.verify(token,secret, { algorithms: ['HS256'] }) as TokenPayload;
  const userId = decoded.sub ?? decoded.id ?? decoded.userId;
  if (!userId || typeof decoded.organizationId !== 'string') {
    throw new Error('Invalid token payload',);
  }

  const user =
    await prisma.user.findFirst({
      where: {
        id: userId,
        status: 'ACTIVE',
        organizationId: decoded.organizationId,
        organization: { status: 'ACTIVE' },
      },

      select: {
        id: true,
        organizationId: true,
        name: true,
        email: true,
        role: true,
      },
    });

  if (!user) {
    throw new Error('User not found',);
  }

  if (decoded.organizationId &&decoded.organizationId !==user.organizationId) {
    throw new Error('Organization mismatch',);
  }

  return {
    id: user.id,
    organizationId: user.organizationId,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

export function initializeSocket(httpServer: HttpServer): Server {
  if (io) {
    return io;
  }

  io = new Server(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN ?? '*',
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const user = await authenticateSocket(socket);

      socket.data.user = user;

      next();
    } catch (error) {
      console.error('Socket authentication failed:', error);
      next(new Error('Unauthorized'));
    }
  });

 
  io.on('connection', (socket) => {
    const user = socket.data.user as SocketUser; 
    socket.use(async (_packet, next) => {
      try {
        await authenticateSocket(socket);
        next();
      } catch {
        next(new Error('Unauthorized'));
        socket.disconnect(true);
      }
    });
    const accessTimer = setInterval(async () => {
      try { await authenticateSocket(socket); }
      catch { socket.disconnect(true); }
    }, 15000);
    socket.once('disconnect', () => clearInterval(accessTimer));
    socket.join(organizationRoom(user.organizationId));
    socket.join(userRoom(user.id));

    socket.on('conversation:join', async (conversationId: string) => {
      try {
        const conversation = await prisma.conversation.findFirst({
          where: {
            id: conversationId,
            organizationId: user.organizationId,
          },
          select: {
            id: true,
          },
        });

        if (!conversation) {
          socket.emit('error', {
            message: 'Conversation not found',
          });
          return;
        }

        socket.join(conversationRoom(conversationId));
        socket.emit('conversation:joined', {
          conversationId,
        });
      } catch (error) {
        console.error('Join conversation error:', error);
      }
    });

    socket.on('conversation:leave', (conversationId: string) => {
      socket.leave(conversationRoom(conversationId));
    });

    socket.on(
      'typing:start',
      (data: { conversationId: string }) => {
        if (typeof data?.conversationId !== 'string' || !socket.rooms.has(conversationRoom(data.conversationId))) return;
        socket.to(conversationRoom(data.conversationId)).emit(
          'typing:start',
          {
            conversationId: data.conversationId,
            user: {
              id: user.id,
              name: user.name,
            },
          },
        );
      },
    );

    socket.on(
      'typing:stop',
      (data: { conversationId: string }) => {
        if (typeof data?.conversationId !== 'string' || !socket.rooms.has(conversationRoom(data.conversationId))) return;
        socket.to(conversationRoom(data.conversationId)).emit(
          'typing:stop',
          {
            conversationId: data.conversationId,
            userId: user.id,
          },
        );
      },
    );

    socket.on('disconnect', (reason) => {
      // console.log(
      //   `Socket disconnected: ${user.email}, reason=${reason}`,
      // );
    });
  });

  registerAgentPresenceSocketHandlers(io, (socket) => {
    const user = socket.data.user as SocketUser | undefined;
    if (!user?.id || !user?.organizationId) {
      return null;
    }

    return {
      userId: String(user.id),
      organizationId: String(user.organizationId),
    };
  });

  return io;
}

export function getSocketServer() {
  return io;
}

export function emitToOrganization(organizationId: string,event: string,data: unknown,) 
{
  if (!io) {
    return;
  }
  io.to(organizationRoom(organizationId,),).emit(event,data,);
}

export function emitToConversation(conversationId: string,event: string,data: unknown,) 
{
  if (!io) {
    return;
  }
  io.to(conversationRoom(conversationId,),).emit(event,data,);
} 


export function emitToUser(
  userId: string,
  event: string,
  data: unknown,
) {
  if (!io) {
    console.warn('[Socket] Cannot emit, Socket.IO is not initialized', {
      userId,
      event,
    });
    return;
  }

  const room = userRoom(userId);
  const connectedSockets = io.sockets.adapter.rooms.get(room)?.size ?? 0;

  // console.log('[Socket] Emitting user event:', {
  //   userId,
  //   event,
  //   room,
  //   connectedSockets,
  // });

  io.to(room).emit(event, data);
}
 

