import type { PrismaClient, Prisma } from '../../../../generated/prisma/client';
export class SipConnectionRepository {
  constructor(private readonly db: PrismaClient) {}
  list(organizationId: string) {
    return this.db.sipConnection.findMany({where:{organizationId},orderBy:{createdAt:'desc'}});
  }
  find(organizationId: string,id: string) {
    return this.db.sipConnection.findFirst({where:{id,organizationId}});
  }
  create(data: Prisma.SipConnectionUncheckedCreateInput) {
    return this.db.sipConnection.create({data});
  }
  async update(organizationId: string,id: string,data: Prisma.SipConnectionUpdateManyMutationInput) {
    const updated = await this.db.sipConnection.updateMany({where:{id,organizationId},data});
    return updated.count ? this.find(organizationId,id) : null;
  }
  async delete(organizationId: string,id: string) {
    const deleted = await this.db.sipConnection.deleteMany({where:{id,organizationId}});
    return deleted.count > 0;
  }
}
