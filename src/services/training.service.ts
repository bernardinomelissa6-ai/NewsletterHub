import { supabaseAdmin } from "@/lib/supabase/admin";
import { createAuditLog } from "./audit.service";
import { getManagerAreaIds } from "./area.service";
import { getQuarterFromDateString, getYearFromDateString } from "@/lib/utils/quarters";
import { randomUUID } from "crypto";
import type { CreateTrainingInput, TrainingFilterInput } from "@/lib/validations/training.schema";

export async function createTraining(
  input: CreateTrainingInput,
  submittedById: string,
  submittedByName: string,
  submittedByRole: string,
  attachmentUrl?: string,
  attachmentName?: string,
  attachmentType?: string,
  ipAddress?: string
) {
  const dateStr = input.date.substring(0, 10);
  const year = getYearFromDateString(dateStr);
  const quarter = getQuarterFromDateString(dateStr);
  const date = new Date(dateStr + "T12:00:00.000Z");

  const { data: training, error } = await supabaseAdmin.from("trainings").insert({
    id: randomUUID(),
    insured: input.insured,
    date: date.toISOString(),
    type: input.type,
    branch: input.branch,
    ramo: input.ramo,
    collaborator_id: input.collaboratorId,
    submitted_by_id: submittedById,
    attachment_url: attachmentUrl ?? null,
    attachment_name: attachmentName ?? null,
    attachment_type: attachmentType ?? null,
    year,
    quarter,
    updated_at: new Date().toISOString(),
  }).select().single();

  if (error) throw error;

  await createAuditLog({ userId: submittedById, userName: submittedByName, userRole: submittedByRole, action: "CREATE", entityType: "Training", entityId: training.id, newValue: { type: input.type, branch: input.branch, ramo: input.ramo, collaboratorId: input.collaboratorId }, ipAddress });

  return training;
}

export async function getTrainingById(id: string) {
  const { data } = await supabaseAdmin
    .from("trainings")
    .select("*, collaborator:users!trainings_collaborator_id_fkey(*, area:areas!users_area_id_fkey(id, name)), submitted_by:users!trainings_submitted_by_id_fkey(id, name)")
    .eq("id", id)
    .single();
  return data;
}

export async function getTrainings(filter: TrainingFilterInput, userId: string, userRole: string) {
  const { page, limit, type, collaboratorId, areaId, year, quarter, search } = filter;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  let query = supabaseAdmin
    .from("trainings")
    .select("id, insured, date, type, branch, ramo, quarter, year, attachment_url, collaborator_id, collaborator:users!collaborator_id(id, name)", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (userRole === "COLLABORATOR") {
    query = query.eq("collaborator_id", userId);
  } else if (userRole === "MANAGER") {
    const areaIds = await getManagerAreaIds(userId);
    query = query.in("collaborator_id", await getVisiblePersonIds(areaIds, userId));
  } else if (userRole === "DIRECTOR") {
    const { data: areas } = await supabaseAdmin.from("areas").select("id").eq("director_id", userId);
    const areaIds = (areas ?? []).map((a: any) => a.id);
    query = query.in("collaborator_id", await getVisiblePersonIds(areaIds, userId));
  }

  if (type) query = query.eq("type", type);
  if (collaboratorId && userRole !== "COLLABORATOR") query = query.eq("collaborator_id", collaboratorId);
  if (areaId && !["COLLABORATOR", "MANAGER", "DIRECTOR"].includes(userRole)) {
    const ids = await getCollaboratorIds([areaId]);
    query = query.in("collaborator_id", ids);
  }
  if (year) query = query.eq("year", year);
  if (quarter) query = query.eq("quarter", quarter);
  if (search) query = query.ilike("insured", `%${search}%`);

  const { data, count, error } = await query;
  if (error) {
    console.error("getTrainings error:", JSON.stringify(error));
    return { data: [], total: 0, page, limit, totalPages: 0 };
  }

  const total = count ?? 0;
  return { data: data ?? [], total, page, limit, totalPages: Math.ceil(total / limit) };
}

async function getCollaboratorIds(areaIds: string[]): Promise<string[]> {
  const { data } = await supabaseAdmin.from("users").select("id").in("area_id", areaIds);
  return (data ?? []).map((u: any) => u.id);
}

// Pessoas das áreas sob responsabilidade do gestor/diretor, mais ele próprio
async function getVisiblePersonIds(areaIds: string[], userId: string): Promise<string[]> {
  const ids = areaIds.length > 0 ? await getCollaboratorIds(areaIds) : [];
  return [...new Set([...ids, userId])];
}

// Pessoas que o usuário pode selecionar/filtrar ao registrar ou listar treinamentos
export async function getAssignableCollaborators(userId: string, role: string) {
  const SELECT = "id, name";

  if (role === "ADMIN" || role === "DIRETOR_CENTRAL") {
    const { data } = await supabaseAdmin
      .from("users")
      .select(SELECT)
      .eq("is_active", true)
      .in("role", ["COLLABORATOR", "MANAGER", "DIRECTOR", "DIRETOR_CENTRAL"])
      .order("name");
    return data ?? [];
  }

  if (role === "MANAGER") {
    // Equipe e gestores das áreas sob sua responsabilidade, o diretor dessas
    // áreas (users.area_id não cobre o diretor, que é vinculado via
    // areas.director_id) e o próprio gestor (que pode não ter área vinculada)
    const areaIds = await getManagerAreaIds(userId);
    const [{ data: team }, { data: self }, { data: areaRows }] = await Promise.all([
      areaIds.length > 0
        ? supabaseAdmin.from("users").select(SELECT).eq("is_active", true).in("role", ["COLLABORATOR", "MANAGER"]).in("area_id", areaIds)
        : Promise.resolve({ data: [] as any[] }),
      supabaseAdmin.from("users").select(SELECT).eq("id", userId),
      areaIds.length > 0
        ? supabaseAdmin.from("areas").select("director_id").in("id", areaIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const directorIds = [...new Set((areaRows ?? []).map((a: any) => a.director_id).filter(Boolean))];
    const { data: directors } = directorIds.length > 0
      ? await supabaseAdmin.from("users").select(SELECT).eq("is_active", true).in("id", directorIds)
      : { data: [] as any[] };
    const byId = new Map([...(team ?? []), ...(self ?? []), ...(directors ?? [])].map((u: any) => [u.id, u]));
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }

  if (role === "DIRECTOR") {
    // Equipe (colaboradores e gestores) das áreas que este diretor dirige, além dele mesmo
    const { data: ownAreas } = await supabaseAdmin.from("areas").select("id").eq("director_id", userId);
    const areaIds = (ownAreas ?? []).map((a: any) => a.id);
    const [{ data: team }, { data: self }] = await Promise.all([
      areaIds.length > 0
        ? supabaseAdmin.from("users").select(SELECT).eq("is_active", true).in("role", ["COLLABORATOR", "MANAGER"]).in("area_id", areaIds)
        : Promise.resolve({ data: [] as any[] }),
      supabaseAdmin.from("users").select(SELECT).eq("id", userId),
    ]);
    const byId = new Map([...(team ?? []), ...(self ?? [])].map((u: any) => [u.id, u]));
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }

  const { data } = await supabaseAdmin.from("users").select(SELECT).eq("id", userId);
  return data ?? [];
}

export async function deleteTraining(id: string, userId: string, userName: string, userRole: string) {
  const { data: training } = await supabaseAdmin.from("trainings").select("*").eq("id", id).single();
  if (!training) throw new Error("Treinamento não encontrado");
  if (userRole !== "ADMIN" && training.submitted_by_id !== userId) throw new Error("Sem permissão");

  await supabaseAdmin.from("trainings").delete().eq("id", id);

  await createAuditLog({ userId, userName, userRole, action: "DELETE", entityType: "Training", entityId: id, previousValue: { type: training.type, branch: training.branch } });
}
