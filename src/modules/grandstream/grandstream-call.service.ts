
import prisma from '../../../shared/prisma';
import { GrandstreamClient } from './grandstream.client';
import { classifyCallDirection } from './grandstream-call-direction';
import { getGrandstreamInternalExtensions } from './grandstream-extension-config';
type DatabaseClient = typeof prisma;

export interface InitiateCallInput {
  caller: string;
  callee: string;
  initiatedById?: string;
}

export class GrandstreamCallService {
  constructor(
    private readonly client: GrandstreamClient,
    private readonly prisma: DatabaseClient,
  ) {}

  async initiateCall(input: InitiateCallInput) {
    const direction = classifyCallDirection(
      input.caller,
      input.callee,
      getGrandstreamInternalExtensions(),
    );

    const call = await this.prisma.pbxCall.create({
      data: {
        caller: input.caller,
        callee: input.callee,
        initiatedById: input.initiatedById ?? null,
        origin: 'API',
        direction,
        status: 'REQUESTED',
      },
    });

    try {
      await this.client.dialExtension(
        input.caller,
        input.callee,
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown Grandstream error';
      await this.prisma.pbxCall.updateMany({
        where: {
          id: call.id,
          status: {
            in: ['REQUESTED', 'INITIATED'],
          },
        },
        data: {
          status: 'FAILED',
          failureReason: reason,
        },
      });
      throw error;
    }
    await this.prisma.pbxCall.updateMany({
      where: {
        id: call.id,
        status: 'REQUESTED',
      },
      data: {
        status: 'INITIATED',
        initiatedAt: new Date(),
      },
    });
    return this.prisma.pbxCall.findUniqueOrThrow({
      where: {
        id: call.id,
      },
    });
  }

  async getCalls(limit = 50) {
    return this.prisma.pbxCall.findMany({
      take: Math.min(Math.max(limit, 1), 100),
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async getCall(id: string) {
    return this.prisma.pbxCall.findUnique({
      where: {
        id,
      },
    });
  }
}
