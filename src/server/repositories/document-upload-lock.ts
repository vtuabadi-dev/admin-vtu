import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db/client";

export function withDocumentUploadLock<T>(
  jamaahId: string,
  jenis: string,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return prisma.$transaction(async (tx) => {
    const slot = `document-upload:${jamaahId}:${jenis}`;
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${slot}, 0))`;
    return operation(tx);
  }, { timeout: 60_000 });
}
