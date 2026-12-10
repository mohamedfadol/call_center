import { Queue, Worker } from "bullmq";
import { prisma } from "../../../../shared/prisma";
import { z } from "zod";
const connection = {
  host: process.env.REDIS_HOST ?? "127.0.0.1",
  port: Number(process.env.REDIS_PORT ?? 6379),
  maxRetriesPerRequest: null,
};
export const importQueue = new Queue("contact-import-v1", { connection });
export const importRow = z
  .object({
    displayName: z.string().trim().min(1).max(150),
    phone: z
      .string()
      .regex(/^\+[1-9]\d{6,14}$/)
      .nullable(),
    email: z.string().email().max(255).nullable(),
    company: z.string().max(150).nullable(),
  })
  .refine((r) => r.phone || r.email, "Phone or email required");
export function startContactAutomation() {
  const worker = new Worker(
    "contact-import-v1",
    async (job) => {
      const id = String(job.data.id),
        organizationId = String(job.data.organizationId);
      while (true) {
        const done = await prisma.$transaction(
          async (tx) => {
            const batch = await tx.contactImportJob.findFirst({
              where: { id, organizationId },
            });
            if (!batch || batch.status === "COMPLETED") return true;
            if (batch.processed >= batch.total) {
              await tx.contactImportJob.update({
                where: { id },
                data: { status: "COMPLETED", rows: [] },
              });
              return true;
            }
            const rows = batch.rows as unknown[];
            const errors = batch.errors as { row: number; message: string }[];
            const parsed = importRow.safeParse(rows[batch.processed]);
            let created = 0;
            let error = "";
            if (!parsed.success)
              error = parsed.error.issues.map((x) => x.message).join("; ");
            else {
              const data = parsed.data;
              const duplicate = await tx.contact.findFirst({
                where: {
                  organizationId,
                  OR: [
                    ...(data.phone ? [{ phone: data.phone }] : []),
                    ...(data.email ? [{ email: data.email }] : []),
                  ],
                },
              });
              if (duplicate) error = "Duplicate phone or email";
              else {
                const c = await tx.contact.create({
                  data: { organizationId, ...data },
                });
                await tx.contactCrmActivity.create({
                  data: {
                    contactId: c.id,
                    actorId: batch.userId,
                    kind: "CONTACT_IMPORTED",
                    detail: id,
                  },
                });
                created = 1;
              }
            }
            if (error)
              errors.push({ row: batch.processed + 2, message: error });
            await tx.contactImportJob.update({
              where: { id },
              data: {
                status: "RUNNING",
                processed: { increment: 1 },
                created: { increment: created },
                errors,
              },
            });
            return false;
          },
          { isolationLevel: "Serializable" },
        );
        if (done) break;
      }
    },
    { connection, concurrency: 1 },
  );
  worker.on("error", (e) => console.error("Contact import worker", e));
  worker.on("failed", async (job, e) => {
    console.error("Contact import failed", e);
    if (job && job.attemptsMade >= Number(job.opts.attempts ?? 1))
      await prisma.contactImportJob
        .updateMany({
          where: {
            id: job.data.id,
            organizationId: job.data.organizationId,
            status: { not: "COMPLETED" },
          },
          data: { status: "FAILED" },
        })
        .catch(console.error);
  });
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const pending = await prisma.contactImportJob.findMany({
        where: { status: "QUEUED" },
        take: 50,
      });
      for (const b of pending)
        await importQueue.add(
          "import",
          { id: b.id, organizationId: b.organizationId },
          {
            jobId: b.id,
            attempts: 3,
            backoff: { type: "exponential", delay: 2000 },
          },
        );
      const due = await prisma.contactFollowUp.findMany({
        where: {
          dueAt: { lte: new Date() },
          notifiedAt: null,
          completedAt: null,
        },
        take: 100,
      });
      for (const r of due)
        await prisma.$transaction(async (tx) => {
          const user = await tx.user.findFirst({
            where: {
              id: r.userId,
              organizationId: r.organizationId,
              status: "ACTIVE",
            },
          });
          const contact = await tx.contact.findFirst({
            where: { id: r.contactId, organizationId: r.organizationId },
          });
          if (!user || !contact) return;
          const claim = await tx.contactFollowUp.updateMany({
            where: { id: r.id, notifiedAt: null, completedAt: null },
            data: { notifiedAt: new Date() },
          });
          if (claim.count)
            await tx.notification.create({
              data: {
                organizationId: r.organizationId,
                userId: r.userId,
                type: "SYSTEM",
                title: "Contact follow-up",
                body: `${contact.displayName}: ${r.note}`,
              },
            });
        });
    } catch (e) {
      console.error("Contact automation", e);
    } finally {
      busy = false;
    }
  }
  void tick();
  const timer = setInterval(() => void tick(), 15000);
  timer.unref();
  return worker;
}
