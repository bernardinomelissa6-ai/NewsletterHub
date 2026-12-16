import { z } from "zod";
import { ComplimentStatus, MedalType } from "@/lib/supabase/types";

export const createComplimentSchema = z.object({
  insured: z.string().min(2, "Nome do segurado obrigatório").max(300),
  receivedAt: z.string().min(1, "Data de recebimento obrigatória"),
  branch: z.string().min(1, "Ramo obrigatório").max(200),
  reason: z.string().min(10, "Elogio deve ter ao menos 10 caracteres").max(5000),
  claimHistory: z.string().min(10, "Histórico do sinistro deve ter ao menos 10 caracteres").max(5000),
  collaboratorId: z.string().min(2, "Nome do colaborador obrigatório"),
});

export const updateComplimentSchema = createComplimentSchema.partial();

export const approveComplimentSchema = z.object({
  observation: z.string().max(1000).optional(),
});

export const rejectComplimentSchema = z.object({
  observation: z.string().min(10, "Motivo da rejeição obrigatório (mínimo 10 caracteres)").max(1000),
});

export const returnComplimentSchema = z.object({
  observation: z.string().min(10, "Observação obrigatória (mínimo 10 caracteres)").max(1000),
});

export const evaluateComplimentSchema = z.object({
  medal: z.nativeEnum(MedalType, { errorMap: () => ({ message: "Medalha inválida" }) }),
  justification: z.string().max(2000).optional().default(""),
  comment: z.string().max(1000).optional(),
});

export const reevaluateComplimentSchema = z.object({
  medal: z.nativeEnum(MedalType),
  reason: z.string().min(10, "Motivo obrigatório (mínimo 10 caracteres)").max(2000),
});

export const complimentFilterSchema = z.object({
  status: z.nativeEnum(ComplimentStatus).optional(),
  collaboratorId: z.string().optional().transform((v) =>
    v ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined
  ),
  areaId: z.string().uuid().optional(),
  branch: z.string().optional(),
  year: z.coerce.number().int().optional(),
  quarter: z.string().optional().transform((v) =>
    v ? v.split(",").map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 4) : undefined
  ),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(2000).default(20),
});

export type CreateComplimentInput = z.infer<typeof createComplimentSchema>;
export type ApproveComplimentInput = z.infer<typeof approveComplimentSchema>;
export type RejectComplimentInput = z.infer<typeof rejectComplimentSchema>;
export type ReturnComplimentInput = z.infer<typeof returnComplimentSchema>;
export type EvaluateComplimentInput = z.infer<typeof evaluateComplimentSchema>;
export type ReevaluateComplimentInput = z.infer<typeof reevaluateComplimentSchema>;
export type ComplimentFilterInput = z.infer<typeof complimentFilterSchema>;
