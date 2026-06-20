import { PrismaClient } from "@prisma/client";
export * from "@prisma/client";
declare global { var __giftPrisma: PrismaClient | undefined; }
export const prisma = globalThis.__giftPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.__giftPrisma = prisma;
