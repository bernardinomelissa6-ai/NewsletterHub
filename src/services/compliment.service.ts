import { supabaseAdmin } from "@/lib/supabase/admin";
import { createAuditLog } from "./audit.service";
import { getManagerAreaIds } from "./area.service";
import {
  notifyComplimentApproved,
  notifyComplimentRejected,
  notifyComplimentReturned,
  notifyComplimentEvaluated,
  notifyManagerNewPending,
  notifyDirectorNewPending,
} from "./notification.service";
import { getQuarterFromDateString, getYearFromDateString } from "@/lib/utils/quarters";
import { calculateFinalMedal } from "@/lib/utils/medal-calculation";
import { randomUUID } from "crypto";
import type { MedalType } from "@/lib/supabase/types";
import type {
  CreateComplimentInput,
  ApproveComplimentInput,
  RejectComplimentInput,
  ReturnComplimentInput,
  EvaluateComplimentInput,
  ReevaluateComplimentInput,
  ComplimentFilterInput,
} from "@/lib/validations/compliment.schema";

const COMPLIMENT_LIST_SELECT = `
  id, insured, received_at, branch, reason, status,
  attachment_url, quarter, year, created_at,
  submitted_by_id,
  collaborator:users!collaborator_id(id, name),
  evaluations:compliment_evaluations(medal)
`;

const COMPLIMENT_SELECT = `
  id, insured, received_at, branch, reason, claim_history, status,
  attachment_url, attachment_name, attachment_type,
  quarter, year, created_at, updated_at,
  collaborator:users!collaborator_id(
    id, name, email, area_id,
    area:areas!users_area_id_fkey(id, name)
  ),
  submitted_by:users!submitted_by_id(id, name, area_id),
  approvals:compliment_approvals(
    id, action, observation, created_at,
    manager:users!manager_id(id, name)
  ),
  evaluations:compliment_evaluations(
    id, director_id, medal, justification, comment,
    director:users!director_id(id, name, role)
  )
`;

export async function createCompliment(
  input: CreateComplimentInput,
  submittedById: string,
  submittedByName: string,
  submittedByRole: string,
  attachmentUrl?: string,
  attachmentName?: string,
  attachmentType?: string,
  ipAddress?: string
) {
  const dateStr = input.receivedAt.substring(0, 10); // "YYYY-MM-DD"
  const year = getYearFromDateString(dateStr);
  const quarter = getQuarterFromDateString(dateStr);
  // Store as noon UTC so any timezone displays the correct date
  const receivedAt = new Date(dateStr + "T12:00:00.000Z");

  const { data: compliment, error } = await supabaseAdmin.from("compliments").insert({
    id: randomUUID(),
    insured: input.insured,
    received_at: receivedAt.toISOString(),
    branch: input.branch,
    reason: input.reason,
    claim_history: input.claimHistory,
    collaborator_id: input.collaboratorId,
    submitted_by_id: submittedById,
    attachment_url: attachmentUrl ?? null,
    attachment_name: attachmentName ?? null,
    attachment_type: attachmentType ?? null,
    year,
    quarter,
    status: "PENDENTE_APROVACAO",
    updated_at: new Date().toISOString(),
  }).select("id, insured, collaborator_id").single();

  if (error) throw error;

  await createAuditLog({ userId: submittedById, userName: submittedByName, userRole: submittedByRole, action: "CREATE", entityType: "Compliment", entityId: compliment.id, newValue: { insured: input.insured, collaboratorId: input.collaboratorId, status: "PENDENTE_APROVACAO" }, ipAddress });

  // Fetch collaborator area separately to avoid FK join failures
  const { data: collaboratorUser } = await supabaseAdmin.from("users").select("area_id").eq("id", input.collaboratorId).single();
  const areaId = collaboratorUser?.area_id ?? null;
  notifyManagerNewPending({ id: compliment.id, insured: compliment.insured, collaboratorId: compliment.collaborator_id, areaId }).catch(console.error);

  return compliment;
}

export async function getComplimentById(id: string) {
  const { data: c } = await supabaseAdmin
    .from("compliments")
    .select("id, insured, received_at, branch, reason, claim_history, status, attachment_url, attachment_name, attachment_type, quarter, year, created_at, updated_at, collaborator_id, submitted_by_id")
    .eq("id", id)
    .is("removed_at", null)
    .single();
  if (!c) return null;

  const userIdsToFetch = [...new Set([c.collaborator_id, c.submitted_by_id].filter(Boolean))];
  const { data: users } = userIdsToFetch.length > 0
    ? await supabaseAdmin.from("users").select("id, name, email, area_id").in("id", userIdsToFetch)
    : { data: [] };
  const userMap = new Map((users ?? []).map((u: any) => [u.id, u]));

  const areaIds = [...new Set((users ?? []).map((u: any) => u.area_id).filter(Boolean))];
  const { data: areas } = areaIds.length > 0
    ? await supabaseAdmin.from("areas").select("id, name").in("id", areaIds)
    : { data: [] };
  const areaMap = new Map((areas ?? []).map((a: any) => [a.id, a]));

  const { data: rawApprovals } = await supabaseAdmin
    .from("compliment_approvals")
    .select("id, action, observation, created_at, manager_id")
    .eq("compliment_id", id)
    .order("created_at");

  const managerIds = [...new Set((rawApprovals ?? []).map((a: any) => a.manager_id).filter(Boolean))];
  const { data: managers } = managerIds.length > 0
    ? await supabaseAdmin.from("users").select("id, name").in("id", managerIds)
    : { data: [] };
  const managerMap = new Map((managers ?? []).map((u: any) => [u.id, u]));

  const { data: rawEvals } = await supabaseAdmin
    .from("compliment_evaluations")
    .select("id, director_id, medal, justification, comment, created_at")
    .eq("compliment_id", id)
    .order("created_at");

  const directorIds = [...new Set((rawEvals ?? []).map((e: any) => e.director_id).filter(Boolean))];
  const { data: directors } = directorIds.length > 0
    ? await supabaseAdmin.from("users").select("id, name, role").in("id", directorIds)
    : { data: [] };
  const directorMap = new Map((directors ?? []).map((u: any) => [u.id, u]));

  const collaboratorUser = userMap.get(c.collaborator_id);
  const collaboratorArea = collaboratorUser?.area_id ? areaMap.get(collaboratorUser.area_id) : null;

  return {
    id: c.id,
    insured: c.insured,
    receivedAt: c.received_at,
    branch: c.branch,
    reason: c.reason,
    claimHistory: c.claim_history,
    status: c.status,
    attachmentUrl: c.attachment_url,
    attachmentName: c.attachment_name,
    attachmentType: c.attachment_type,
    quarter: c.quarter,
    year: c.year,
    createdAt: c.created_at,
    collaborator: collaboratorUser
      ? { id: collaboratorUser.id, name: collaboratorUser.name, area: collaboratorArea ? { name: collaboratorArea.name } : null }
      : null,
    approvals: (rawApprovals ?? []).map((a: any) => ({
      action: a.action,
      observation: a.observation,
      createdAt: a.created_at,
      manager: { name: managerMap.get(a.manager_id)?.name ?? "—" },
    })),
    evaluations: (rawEvals ?? []).map((e: any) => ({
      director_id: e.director_id,
      medal: e.medal,
      justification: e.justification,
      comment: e.comment,
      createdAt: e.created_at,
      director: { name: directorMap.get(e.director_id)?.name ?? "—" },
    })),
  };
}

export async function getCompliments(filter: ComplimentFilterInput, userId: string, userRole: string, _userAreaId: string | null) {
  const { page, limit, status, collaboratorId, areaId, branch, year, quarter, search } = filter;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  let collaboratorFilter: string[] | null = null;

  if (userRole === "COLLABORATOR") {
    collaboratorFilter = [userId];
  } else if (userRole === "MANAGER") {
    const areaIds = await getManagerAreaIds(userId);
    if (areaIds.length === 0) return { data: [], total: 0, page, limit, totalPages: 0 };
    // Um filtro de área só pode restringir a uma das áreas do próprio gestor, nunca ampliar
    const scopedAreaIds = areaId ? areaIds.filter((id) => id === areaId) : areaIds;
    if (areaId && scopedAreaIds.length === 0) return { data: [], total: 0, page, limit, totalPages: 0 };
    const { data: colls } = await supabaseAdmin.from("users").select("id").in("area_id", scopedAreaIds);
    collaboratorFilter = (colls ?? []).map((u: any) => u.id);
    if (collaboratorFilter.length === 0) return { data: [], total: 0, page, limit, totalPages: 0 };
  } else if (areaId) {
    const { data: colls } = await supabaseAdmin.from("users").select("id").eq("area_id", areaId);
    collaboratorFilter = (colls ?? []).map((u: any) => u.id);
  }

  let query = supabaseAdmin
    .from("compliments")
    .select(COMPLIMENT_LIST_SELECT, { count: "exact" })
    .is("removed_at", null)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (collaboratorFilter) query = query.in("collaborator_id", collaboratorFilter);
  if (status) query = query.eq("status", status);
  if (collaboratorId && collaboratorId.length > 0 && userRole !== "COLLABORATOR") query = query.in("collaborator_id", collaboratorId);
  if (branch) query = query.ilike("branch", `%${branch}%`);
  if (year) query = query.eq("year", year);
  if (quarter && quarter.length > 0) query = query.in("quarter", quarter);
  if (search) query = query.or(`insured.ilike.%${search}%,reason.ilike.%${search}%`);

  const { data, count, error } = await query;
  if (error) {
    console.error("getCompliments error:", JSON.stringify(error));
    return { data: [], total: 0, page, limit, totalPages: 0 };
  }

  const total = count ?? 0;
  return { data: data ?? [], total, page, limit, totalPages: Math.ceil(total / limit) };
}

// Áreas e colaboradores que o usuário pode usar para filtrar a lista de elogios
export async function getComplimentFilterOptions(userId: string, userRole: string) {
  if (userRole === "COLLABORATOR") return { areas: [], collaborators: [] };

  if (userRole === "MANAGER") {
    const areaIds = await getManagerAreaIds(userId);
    if (areaIds.length === 0) return { areas: [], collaborators: [] };
    const [{ data: areas }, { data: collaborators }] = await Promise.all([
      supabaseAdmin.from("areas").select("id, name").in("id", areaIds).order("name"),
      supabaseAdmin.from("users").select("id, name").eq("is_active", true).in("area_id", areaIds).order("name"),
    ]);
    return { areas: areas ?? [], collaborators: collaborators ?? [] };
  }

  // ADMIN, DIRETOR_CENTRAL e DIRECTOR veem todos os elogios nesta lista por padrão
  const [{ data: areas }, { data: collaborators }] = await Promise.all([
    supabaseAdmin.from("areas").select("id, name").eq("is_active", true).order("name"),
    supabaseAdmin.from("users").select("id, name").eq("is_active", true).in("role", ["COLLABORATOR", "MANAGER", "DIRECTOR"]).order("name"),
  ]);
  return { areas: areas ?? [], collaborators: collaborators ?? [] };
}

// Exceção de negócio exclusiva da Tatiana Coraccini: mesmo sendo diretora cadastrada
// em mais de uma área (ex: Marine, para fins de avaliação), ela só pode aprovar
// elogios do Fleet. Não é uma regra geral para diretores, só para esta pessoa.
const RESTRICTED_APPROVER_NAME = "tatiana coraccini";
const RESTRICTED_APPROVER_AREA = "fleet";

function normalizeName(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

// Áreas cujos elogios o usuário pode aprovar/rejeitar/devolver: gestores pelas vias
// normais (areas.manager_id ou users.area_id) e, adicionalmente, o diretor cadastrado
// como responsável pela área (areas.director_id) também pode atuar na aprovação dela.
export async function getApprovalAreaIds(userId: string, userRole: string): Promise<string[]> {
  if (userRole === "DIRECTOR") {
    const { data: caller } = await supabaseAdmin.from("users").select("name").eq("id", userId).single();
    if (normalizeName(caller?.name) === RESTRICTED_APPROVER_NAME) {
      const { data: fleet } = await supabaseAdmin.from("areas").select("id").ilike("name", RESTRICTED_APPROVER_AREA).maybeSingle();
      return fleet ? [fleet.id] : [];
    }

    const { data: areas } = await supabaseAdmin.from("areas").select("id").eq("director_id", userId);
    return (areas ?? []).map((a: any) => a.id);
  }
  return getManagerAreaIds(userId);
}

async function assertCanActOnApproval(userId: string, userRole: string, collaboratorId: string | null, submittedById: string | null) {
  if (userRole === "ADMIN") return;

  const targetUserId = collaboratorId ?? submittedById;
  const areaId = targetUserId
    ? (await supabaseAdmin.from("users").select("area_id").eq("id", targetUserId).single()).data?.area_id ?? null
    : null;
  if (!areaId) throw new Error("Não foi possível determinar a área deste elogio");

  const allowedAreaIds = await getApprovalAreaIds(userId, userRole);
  if (!allowedAreaIds.includes(areaId)) throw new Error("Você não tem permissão para aprovar elogios desta área");
}

export async function getPendingApprovals(userId: string, userRole: string) {
  const areaIds = await getApprovalAreaIds(userId, userRole);
  if (areaIds.length === 0) return [];

  const { data } = await supabaseAdmin
    .from("compliments")
    .select(COMPLIMENT_SELECT)
    .eq("status", "PENDENTE_APROVACAO")
    .is("removed_at", null)
    .order("created_at");

  // A área responsável pelo elogio é a do colaborador avaliado; só cai para a área
  // de quem submeteu quando o colaborador não é um usuário cadastrado no sistema.
  return (data ?? []).filter((c: any) => {
    const areaId = c.collaborator?.area_id ?? c.submitted_by?.area_id ?? null;
    return !!areaId && areaIds.includes(areaId);
  });
}

export async function getPendingEvaluations(directorId: string) {
  // Diretores veem os elogios pendentes de avaliação, exceto os da própria área
  // O componente controla quais já foram avaliados por este diretor
  const { data: ownAreas } = await supabaseAdmin.from("areas").select("id").eq("director_id", directorId);
  const excludedAreaIds = new Set((ownAreas ?? []).map((a: any) => a.id));

  const { data } = await supabaseAdmin
    .from("compliments")
    .select(COMPLIMENT_SELECT)
    .eq("status", "PENDENTE_AVALIACAO")
    .is("removed_at", null)
    .order("created_at");

  const all = data ?? [];
  if (excludedAreaIds.size === 0) return all;
  return all.filter((c: any) => {
    const areaId = c.collaborator?.area_id;
    return !areaId || !excludedAreaIds.has(areaId);
  });
}

export async function approveCompliment(
  id: string,
  managerId: string,
  managerName: string,
  managerRole: string,
  input: ApproveComplimentInput,
  ipAddress?: string
) {
  const { data: previous } = await supabaseAdmin.from("compliments").select("status, insured, collaborator_id, submitted_by_id").eq("id", id).single();
  if (!previous || previous.status !== "PENDENTE_APROVACAO") throw new Error("Elogio não está pendente de aprovação");
  await assertCanActOnApproval(managerId, managerRole, previous.collaborator_id, previous.submitted_by_id);

  await supabaseAdmin.from("compliments").update({ status: "PENDENTE_AVALIACAO", updated_at: new Date().toISOString() }).eq("id", id);
  await supabaseAdmin.from("compliment_approvals").insert({ id: randomUUID(), compliment_id: id, manager_id: managerId, action: "APPROVED", observation: input.observation });

  await createAuditLog({ userId: managerId, userName: managerName, userRole: managerRole, action: "APPROVE", entityType: "Compliment", entityId: id, previousValue: { status: previous.status }, newValue: { status: "PENDENTE_AVALIACAO" }, ipAddress });

  const resolvedCollaboratorId = previous.collaborator_id ?? previous.submitted_by_id;
  const { data: collaborator } = resolvedCollaboratorId
    ? await supabaseAdmin.from("users").select("area_id").eq("id", resolvedCollaboratorId).single()
    : { data: null };
  notifyComplimentApproved({ id, insured: previous.insured, collaboratorId: resolvedCollaboratorId }).catch(console.error);
  notifyDirectorNewPending({ id, insured: previous.insured, collaboratorId: resolvedCollaboratorId, areaId: collaborator?.area_id ?? null }).catch(console.error);
}

export async function rejectCompliment(
  id: string,
  managerId: string,
  managerName: string,
  managerRole: string,
  input: RejectComplimentInput,
  ipAddress?: string
) {
  const { data: previous } = await supabaseAdmin.from("compliments").select("status, insured, collaborator_id, submitted_by_id").eq("id", id).single();
  if (!previous || previous.status !== "PENDENTE_APROVACAO") throw new Error("Elogio não está pendente de aprovação");
  await assertCanActOnApproval(managerId, managerRole, previous.collaborator_id, previous.submitted_by_id);

  await supabaseAdmin.from("compliments").update({ status: "REJEITADO", updated_at: new Date().toISOString() }).eq("id", id);
  await supabaseAdmin.from("compliment_approvals").insert({ id: randomUUID(), compliment_id: id, manager_id: managerId, action: "REJECTED", observation: input.observation });

  await createAuditLog({ userId: managerId, userName: managerName, userRole: managerRole, action: "REJECT", entityType: "Compliment", entityId: id, previousValue: { status: previous.status }, newValue: { status: "REJEITADO", reason: input.observation }, ipAddress });

  notifyComplimentRejected({ id, insured: previous.insured, collaboratorId: previous.collaborator_id, reason: input.observation }).catch(console.error);
}

export async function returnCompliment(
  id: string,
  managerId: string,
  managerName: string,
  managerRole: string,
  input: ReturnComplimentInput,
  ipAddress?: string
) {
  const { data: previous } = await supabaseAdmin.from("compliments").select("status, insured, collaborator_id, submitted_by_id").eq("id", id).single();
  if (!previous || previous.status !== "PENDENTE_APROVACAO") throw new Error("Elogio não está pendente de aprovação");
  await assertCanActOnApproval(managerId, managerRole, previous.collaborator_id, previous.submitted_by_id);

  await supabaseAdmin.from("compliments").update({ status: "DEVOLVIDO_PARA_AJUSTE", updated_at: new Date().toISOString() }).eq("id", id);
  await supabaseAdmin.from("compliment_approvals").insert({ id: randomUUID(), compliment_id: id, manager_id: managerId, action: "RETURNED", observation: input.observation });

  await createAuditLog({ userId: managerId, userName: managerName, userRole: managerRole, action: "RETURN_FOR_ADJUSTMENT", entityType: "Compliment", entityId: id, previousValue: { status: previous.status }, newValue: { status: "DEVOLVIDO_PARA_AJUSTE" }, ipAddress });

  notifyComplimentReturned({ id, insured: previous.insured, collaboratorId: previous.collaborator_id, observation: input.observation }).catch(console.error);
}

// Admin pode devolver um elogio (de qualquer etapa posterior) para a fila de aprovação
// dos gestores, por exemplo para corrigir uma aprovação/avaliação feita por engano.
export async function revertToApproval(
  id: string,
  adminId: string,
  adminName: string,
  adminRole: string,
  ipAddress?: string
) {
  const { data: previous } = await supabaseAdmin.from("compliments").select("status, insured, collaborator_id").eq("id", id).single();
  if (!previous) throw new Error("Elogio não encontrado");
  if (previous.status === "PENDENTE_APROVACAO") throw new Error("Este elogio já está pendente de aprovação");

  // Avaliações do ciclo anterior perdem o sentido: o elogio vai refazer o fluxo de aprovação
  await supabaseAdmin.from("compliment_evaluations").delete().eq("compliment_id", id);

  const { error } = await supabaseAdmin.from("compliments").update({
    status: "PENDENTE_APROVACAO",
    final_medal: null,
    evaluation_score: null,
    updated_at: new Date().toISOString(),
  }).eq("id", id);

  // Fallback se as colunas final_medal/evaluation_score ainda não existem no banco
  if (error) {
    await supabaseAdmin.from("compliments").update({ status: "PENDENTE_APROVACAO", updated_at: new Date().toISOString() }).eq("id", id);
  }

  await createAuditLog({
    userId: adminId, userName: adminName, userRole: adminRole,
    action: "UPDATE", entityType: "Compliment", entityId: id,
    previousValue: { status: previous.status },
    newValue: { status: "PENDENTE_APROVACAO", action: "REVERT_TO_APPROVAL" },
    ipAddress,
  });

  const { data: collaborator } = previous.collaborator_id
    ? await supabaseAdmin.from("users").select("area_id").eq("id", previous.collaborator_id).single()
    : { data: null };
  notifyManagerNewPending({ id, insured: previous.insured, collaboratorId: previous.collaborator_id, areaId: collaborator?.area_id ?? null }).catch(console.error);
}

const CENTRAL_ROLES = ["DIRETOR_CENTRAL", "ADMIN"] as const;
const isCentral = (role: string) => (CENTRAL_ROLES as readonly string[]).includes(role);

export async function getPendingEvaluationsForCentralDirector(centralDirectorId: string) {
  const { data: rawComplimentsAll } = await supabaseAdmin
    .from("compliments")
    .select("id, insured, received_at, branch, reason, claim_history, status, quarter, year, created_at, attachment_url, collaborator_id, submitted_by_id")
    .eq("status", "PENDENTE_AVALIACAO")
    .is("removed_at", null)
    .order("created_at");

  if (!rawComplimentsAll || rawComplimentsAll.length === 0) return [];

  const allUserIdsPreFilter = [...new Set([
    ...rawComplimentsAll.map((c: any) => c.collaborator_id),
    ...rawComplimentsAll.map((c: any) => c.submitted_by_id),
  ].filter(Boolean))];

  const [{ data: usersAreaRaw }, { data: ownAreas }] = await Promise.all([
    allUserIdsPreFilter.length > 0 ? supabaseAdmin.from("users").select("id, area_id").in("id", allUserIdsPreFilter) : Promise.resolve({ data: [] }),
    supabaseAdmin.from("areas").select("id").eq("director_id", centralDirectorId),
  ]);

  // Diretor Central não avalia elogios de colaboradores da própria área (se aplicável)
  const excludedAreaIds = new Set((ownAreas ?? []).map((a: any) => a.id));
  const userAreaIdMap = new Map((usersAreaRaw ?? []).map((u: any) => [u.id, u.area_id]));
  const rawCompliments = excludedAreaIds.size === 0
    ? rawComplimentsAll
    : rawComplimentsAll.filter((c: any) => {
        const areaId = userAreaIdMap.get(c.collaborator_id) ?? userAreaIdMap.get(c.submitted_by_id);
        return !areaId || !excludedAreaIds.has(areaId);
      });

  if (rawCompliments.length === 0) return [];

  const complimentIds = rawCompliments.map((c) => c.id);
  const allUserIds = [...new Set([
    ...rawCompliments.map((c: any) => c.collaborator_id),
    ...rawCompliments.map((c: any) => c.submitted_by_id),
  ].filter(Boolean))];

  const [{ data: usersRaw }, { data: evaluationsData }, { data: approvalsData }] = await Promise.all([
    allUserIds.length > 0 ? supabaseAdmin.from("users").select("id, name, area_id").in("id", allUserIds) : Promise.resolve({ data: [] }),
    supabaseAdmin.from("compliment_evaluations").select("compliment_id, medal, justification, director_id, created_at").in("compliment_id", complimentIds),
    supabaseAdmin.from("compliment_approvals").select("compliment_id, action, observation, created_at, manager_id").in("compliment_id", complimentIds),
  ]);

  const directorIds = [...new Set((evaluationsData ?? []).map((e: any) => e.director_id).filter(Boolean))];
  const managerIds = [...new Set((approvalsData ?? []).map((a: any) => a.manager_id).filter(Boolean))];
  const areaIds = [...new Set((usersRaw ?? []).map((u: any) => u.area_id).filter(Boolean))];

  const [{ data: directorsData }, { data: managersData }, { data: areasData }] = await Promise.all([
    directorIds.length > 0 ? supabaseAdmin.from("users").select("id, name, role").in("id", directorIds) : Promise.resolve({ data: [] }),
    managerIds.length > 0 ? supabaseAdmin.from("users").select("id, name").in("id", managerIds) : Promise.resolve({ data: [] }),
    areaIds.length > 0 ? supabaseAdmin.from("areas").select("id, name").in("id", areaIds) : Promise.resolve({ data: [] }),
  ]);

  const directorMap = new Map((directorsData ?? []).map((u: any) => [u.id, u]));
  const managerMap = new Map((managersData ?? []).map((u: any) => [u.id, u]));
  const areaMap = new Map((areasData ?? []).map((a: any) => [a.id, a.name]));
  const userMap = new Map((usersRaw ?? []).map((u: any) => [u.id, {
    id: u.id, name: u.name,
    area: u.area_id ? { name: areaMap.get(u.area_id) ?? "" } : null,
  }]));

  const all = rawCompliments.map((c: any) => ({
    ...c,
    collaborator: userMap.get(c.collaborator_id) ?? userMap.get(c.submitted_by_id) ?? { id: null, name: "—", area: null },
    approvals: (approvalsData ?? [])
      .filter((a: any) => a.compliment_id === c.id)
      .map((a: any) => ({ ...a, manager: managerMap.get(a.manager_id) ?? { name: "—" } })),
    evaluations: (evaluationsData ?? [])
      .filter((e: any) => e.compliment_id === c.id)
      .map((e: any) => ({ ...e, director: directorMap.get(e.director_id) ?? { name: "—", role: "DIRECTOR" } })),
  }));

  // Mostra apenas elogios com 2 diretores regulares avaliando e sem avaliação central ainda
  return all.filter((c: any) => {
    const evals: any[] = c.evaluations;
    const regularCount = evals.filter((e) => e.director?.role === "DIRECTOR").length;
    const alreadyCentral = evals.some((e) => isCentral(e.director?.role ?? ""));
    return regularCount >= 2 && !alreadyCentral;
  });
}

export async function evaluateCompliment(
  id: string,
  directorId: string,
  directorName: string,
  directorRole: string,
  input: EvaluateComplimentInput,
  ipAddress?: string
) {
  const { data: previous } = await supabaseAdmin.from("compliments").select("status, insured, collaborator_id").eq("id", id).single();
  if (!previous || previous.status !== "PENDENTE_AVALIACAO") throw new Error("Elogio não está pendente de avaliação");

  {
    const [{ data: collaborator }, { data: ownAreas }] = await Promise.all([
      supabaseAdmin.from("users").select("area_id").eq("id", previous.collaborator_id).single(),
      supabaseAdmin.from("areas").select("id").eq("director_id", directorId),
    ]);
    const ownAreaIds = new Set((ownAreas ?? []).map((a: any) => a.id));
    if (collaborator?.area_id && ownAreaIds.has(collaborator.area_id)) {
      throw new Error("Você não pode avaliar elogios da sua própria área");
    }
  }

  const { data: existingEvals } = await supabaseAdmin
    .from("compliment_evaluations")
    .select("director_id, medal")
    .eq("compliment_id", id);

  const evalDirectorIds = (existingEvals ?? []).map((e: any) => e.director_id).filter(Boolean);
  const { data: evalDirectors } = evalDirectorIds.length > 0
    ? await supabaseAdmin.from("users").select("id, role").in("id", evalDirectorIds)
    : { data: [] };

  const directorRoleMap = new Map((evalDirectors ?? []).map((u: any) => [u.id, u.role]));
  const evals = (existingEvals ?? []).map((e: any) => ({
    director_id: e.director_id,
    medal: e.medal as MedalType,
    role: directorRoleMap.get(e.director_id) ?? "DIRECTOR",
  }));

  const regularEvals = evals.filter((e) => !isCentral(e.role));
  const centralEvals = evals.filter((e) => isCentral(e.role));
  const myEval = evals.find((e) => e.director_id === directorId);

  if (myEval) throw new Error("Você já avaliou este elogio");

  if (isCentral(directorRole)) {
    if (regularEvals.length < 2) throw new Error("Aguardando avaliação dos 2 Diretores antes do Diretor Central");
    if (centralEvals.length > 0) throw new Error("O Diretor Central já avaliou este elogio");
  } else {
    if (regularEvals.length >= 2) throw new Error("Este elogio já possui as 2 avaliações de Diretor necessárias");
    if (centralEvals.length > 0) throw new Error("O Diretor Central já finalizou a avaliação deste elogio");
  }

  const { error: insertError } = await supabaseAdmin.from("compliment_evaluations").insert({
    id: randomUUID(),
    compliment_id: id,
    director_id: directorId,
    medal: input.medal,
    justification: input.justification ?? "",
    comment: input.comment ?? null,
    updated_at: new Date().toISOString(),
  });
  if (insertError) throw new Error(insertError.message);

  if (isCentral(directorRole)) {
    const allEvals = [
      ...regularEvals.map((e: any) => ({ medal: e.medal as MedalType, isCentralDirector: false })),
      { medal: input.medal as MedalType, isCentralDirector: true },
    ];
    const { score, finalMedal } = calculateFinalMedal(allEvals);

    const { error: complimentUpdateError } = await supabaseAdmin.from("compliments").update({
      status: "AVALIADO",
      final_medal: finalMedal,
      evaluation_score: score,
      updated_at: new Date().toISOString(),
    }).eq("id", id);

    // Fallback se as colunas final_medal/evaluation_score ainda não existem no banco
    if (complimentUpdateError) {
      await supabaseAdmin.from("compliments").update({
        status: "AVALIADO",
        updated_at: new Date().toISOString(),
      }).eq("id", id);
    }

    await createAuditLog({ userId: directorId, userName: directorName, userRole: directorRole, action: "EVALUATE", entityType: "Compliment", entityId: id, previousValue: { status: previous.status }, newValue: { status: "AVALIADO", final_medal: finalMedal, evaluation_score: score }, ipAddress });
    notifyComplimentEvaluated({ id, insured: previous.insured, collaboratorId: previous.collaborator_id, medal: finalMedal, justification: input.justification ?? "" }).catch(console.error);
  } else {
    await createAuditLog({ userId: directorId, userName: directorName, userRole: directorRole, action: "EVALUATE", entityType: "Compliment", entityId: id, previousValue: { status: previous.status }, newValue: { medal: input.medal, regularEvaluationsCount: regularEvals.length + 1 }, ipAddress });
  }
}

export async function reevaluateCompliment(
  id: string,
  directorId: string,
  directorName: string,
  directorRole: string,
  input: ReevaluateComplimentInput,
  ipAddress?: string
) {
  const { data: evaluation } = await supabaseAdmin
    .from("compliment_evaluations")
    .select("id, medal")
    .eq("compliment_id", id)
    .eq("director_id", directorId)
    .maybeSingle();
  if (!evaluation) throw new Error("Você não avaliou este elogio ainda");

  await supabaseAdmin.from("compliment_evaluations").update({ medal: input.medal, updated_at: new Date().toISOString() }).eq("id", evaluation.id);
  await supabaseAdmin.from("compliment_reevaluations").insert({ id: randomUUID(), compliment_id: id, director_id: directorId, previous_medal: evaluation.medal, new_medal: input.medal, reason: input.reason });

  const { data: allEvals } = await supabaseAdmin
    .from("compliment_evaluations")
    .select("medal, director_id")
    .eq("compliment_id", id);

  const reevalDirIds = (allEvals ?? []).map((e: any) => e.director_id).filter(Boolean);
  const { data: reevalDirs } = reevalDirIds.length > 0
    ? await supabaseAdmin.from("users").select("id, role").in("id", reevalDirIds)
    : { data: [] };
  const reevalRoleMap = new Map((reevalDirs ?? []).map((u: any) => [u.id, u.role]));

  const evalList = (allEvals ?? []).map((e: any) => ({
    medal: e.medal as MedalType,
    isCentralDirector: isCentral(reevalRoleMap.get(e.director_id) ?? ""),
  }));

  const centralEval = evalList.find((e) => e.isCentralDirector);
  const regularEvals = evalList.filter((e) => !e.isCentralDirector);

  if (centralEval && regularEvals.length >= 1) {
    const { score, finalMedal } = calculateFinalMedal(evalList);
    await supabaseAdmin.from("compliments").update({ final_medal: finalMedal, evaluation_score: score, updated_at: new Date().toISOString() }).eq("id", id);
    const { data: compliment } = await supabaseAdmin.from("compliments").select("insured, collaborator_id").eq("id", id).single();
    await createAuditLog({ userId: directorId, userName: directorName, userRole: directorRole, action: "REEVALUATE", entityType: "Compliment", entityId: id, previousValue: { medal: evaluation.medal }, newValue: { medal: input.medal, final_medal: finalMedal, reason: input.reason }, ipAddress });
    if (compliment) {
      notifyComplimentEvaluated({ id, insured: compliment.insured, collaboratorId: compliment.collaborator_id, medal: finalMedal, justification: input.reason }).catch(console.error);
    }
  } else {
    await createAuditLog({ userId: directorId, userName: directorName, userRole: directorRole, action: "REEVALUATE", entityType: "Compliment", entityId: id, previousValue: { medal: evaluation.medal }, newValue: { medal: input.medal, reason: input.reason }, ipAddress });
  }
}

export async function updateCompliment(
  id: string,
  userId: string,
  userName: string,
  userRole: string,
  data: Partial<CreateComplimentInput> & { attachmentUrl?: string; attachmentName?: string; attachmentType?: string },
  ipAddress?: string
) {
  const { data: previous } = await supabaseAdmin.from("compliments").select("*").eq("id", id).single();
  if (!previous) throw new Error("Elogio não encontrado");

  if (userRole === "COLLABORATOR" && previous.submitted_by_id !== userId) throw new Error("Sem permissão para editar este elogio");
  if (!["PENDENTE_APROVACAO", "DEVOLVIDO_PARA_AJUSTE"].includes(previous.status) && userRole !== "ADMIN") throw new Error("Este elogio não pode ser editado no status atual");

  const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (data.insured) updateData.insured = data.insured;
  if (data.receivedAt) {
    const dateStr = data.receivedAt.substring(0, 10);
    updateData.received_at = new Date(dateStr + "T12:00:00.000Z").toISOString();
    updateData.year = getYearFromDateString(dateStr);
    updateData.quarter = getQuarterFromDateString(dateStr);
  }
  if (data.branch) updateData.branch = data.branch;
  if (data.reason) updateData.reason = data.reason;
  if (data.claimHistory) updateData.claim_history = data.claimHistory;
  if (data.collaboratorId) updateData.collaborator_id = data.collaboratorId;
  if (data.attachmentUrl !== undefined) updateData.attachment_url = data.attachmentUrl;
  if (data.attachmentName !== undefined) updateData.attachment_name = data.attachmentName;
  if (data.attachmentType !== undefined) updateData.attachment_type = data.attachmentType;

  if (previous.status === "DEVOLVIDO_PARA_AJUSTE") updateData.status = "PENDENTE_APROVACAO";

  const { data: updated, error } = await supabaseAdmin.from("compliments").update(updateData).eq("id", id).select().single();
  if (error) throw error;

  await createAuditLog({ userId, userName, userRole, action: "UPDATE", entityType: "Compliment", entityId: id, previousValue: { status: previous.status, insured: previous.insured }, newValue: updateData, ipAddress });

  if (previous.status === "DEVOLVIDO_PARA_AJUSTE") {
    const { data: collaborator } = await supabaseAdmin.from("users").select("area_id").eq("id", updated.collaborator_id).single();
    notifyManagerNewPending({ id, insured: updated.insured, collaboratorId: updated.collaborator_id, areaId: collaborator?.area_id ?? null }).catch(console.error);
  }

  return updated;
}

// "Retirar" um elogio: some de todas as telas do sistema (listas, avaliação,
// aprovação, rankings), mas fica preservado para auditoria e pode ser restaurado.
export async function removeCompliment(
  id: string,
  adminId: string,
  adminName: string,
  adminRole: string,
  ipAddress?: string
) {
  const { data: previous } = await supabaseAdmin.from("compliments").select("insured, removed_at").eq("id", id).single();
  if (!previous) throw new Error("Elogio não encontrado");
  if (previous.removed_at) throw new Error("Este elogio já foi retirado");

  const now = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("compliments")
    .update({ removed_at: now, removed_by_id: adminId, updated_at: now })
    .eq("id", id);
  if (error) throw error;

  await createAuditLog({ userId: adminId, userName: adminName, userRole: adminRole, action: "DELETE", entityType: "Compliment", entityId: id, previousValue: { insured: previous.insured }, newValue: { removedAt: now }, ipAddress });
}

export async function restoreCompliment(
  id: string,
  adminId: string,
  adminName: string,
  adminRole: string,
  ipAddress?: string
) {
  const { data: previous } = await supabaseAdmin.from("compliments").select("insured, removed_at").eq("id", id).single();
  if (!previous) throw new Error("Elogio não encontrado");
  if (!previous.removed_at) throw new Error("Este elogio não está retirado");

  const { error } = await supabaseAdmin
    .from("compliments")
    .update({ removed_at: null, removed_by_id: null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;

  await createAuditLog({ userId: adminId, userName: adminName, userRole: adminRole, action: "UPDATE", entityType: "Compliment", entityId: id, previousValue: { removedAt: previous.removed_at }, newValue: { removedAt: null }, ipAddress });
}

export async function getRemovedCompliments() {
  const { data: rows } = await supabaseAdmin
    .from("compliments")
    .select("id, insured, branch, received_at, quarter, year, status, removed_at, removed_by_id, collaborator_id")
    .not("removed_at", "is", null)
    .order("removed_at", { ascending: false });

  const list = rows ?? [];
  if (list.length === 0) return [];

  const userIds = [...new Set([
    ...list.map((c: any) => c.collaborator_id),
    ...list.map((c: any) => c.removed_by_id),
  ].filter(Boolean))];

  const { data: users } = userIds.length > 0
    ? await supabaseAdmin.from("users").select("id, name").in("id", userIds)
    : { data: [] };
  const userMap = new Map((users ?? []).map((u: any) => [u.id, u.name as string]));

  return list.map((c: any) => ({
    id: c.id,
    insured: c.insured,
    branch: c.branch,
    receivedAt: c.received_at,
    quarter: c.quarter,
    year: c.year,
    status: c.status,
    removedAt: c.removed_at,
    collaboratorName: userMap.get(c.collaborator_id) ?? "—",
    removedByName: c.removed_by_id ? (userMap.get(c.removed_by_id) ?? "—") : "—",
  }));
}
