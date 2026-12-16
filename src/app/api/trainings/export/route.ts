import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import * as XLSX from "xlsx";

const TYPE_LABELS: Record<string, string> = {
  TRAINING: "Treinamento",
  COURSE: "Curso",
  CONSULTANCY: "Consultoria",
};

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user || !["ADMIN", "DIRECTOR", "DIRETOR_CENTRAL"].includes(session.user.role)) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const year = searchParams.get("year") ? parseInt(searchParams.get("year")!) : undefined;
  const quarters = searchParams.getAll("quarter").map((q) => parseInt(q)).filter((q) => !isNaN(q));
  const type = searchParams.get("type") || undefined;
  const areaId = searchParams.get("areaId") || undefined;
  const collaboratorIds = (searchParams.get("collaboratorId") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const exportFormat = searchParams.get("format") ?? "csv";

  let collaboratorFilter: string[] | null = null;
  if (collaboratorIds.length > 0) {
    collaboratorFilter = collaboratorIds;
  } else if (areaId) {
    const { data: colls } = await supabaseAdmin.from("users").select("id").eq("area_id", areaId);
    collaboratorFilter = (colls ?? []).map((u: any) => u.id);
  }

  let tQuery = supabaseAdmin
    .from("trainings")
    .select("*, collaborator:users!trainings_collaborator_id_fkey(name, area:areas!users_area_id_fkey(name))")
    .order("date", { ascending: false });

  if (year) tQuery = tQuery.eq("year", year);
  if (quarters.length > 0) tQuery = tQuery.in("quarter", quarters);
  if (type) tQuery = tQuery.eq("type", type);
  if (collaboratorFilter) tQuery = tQuery.in("collaborator_id", collaboratorFilter);

  const { data: trainings } = await tQuery;
  const allTrainings = trainings ?? [];

  const quarterLabel = quarters.length > 0 ? `-T${quarters.join("+T")}` : "";
  const fileBase = `treinamentos-${year ?? "todos"}${quarterLabel}`;

  const headers = ["ID", "Nome/Empresa", "Colaborador", "Área do Colaborador", "Tipo", "Área", "Ramo", "Data", "Trimestre", "Ano"];
  const rows = allTrainings.map((t: any) => [
    t.id,
    t.insured,
    t.collaborator?.name ?? "",
    t.collaborator?.area?.name ?? "",
    TYPE_LABELS[t.type] ?? t.type,
    t.branch,
    t.ramo,
    format(new Date(t.date), "dd/MM/yyyy", { locale: ptBR }),
    `T${t.quarter}`,
    t.year,
  ]);

  if (exportFormat === "xlsx") {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    XLSX.utils.book_append_sheet(wb, ws, "Treinamentos");
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new NextResponse(buffer as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileBase}.xlsx"`,
      },
    });
  }

  if (exportFormat === "pdf") {
    const { jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(14);
    doc.text("Relatório de Treinamentos", 14, 15);
    doc.setFontSize(10);
    doc.text(`Período: ${year ?? "Todos os anos"}${quarters.length > 0 ? ` | ${quarters.map((q) => `T${q}`).join(", ")}` : ""}`, 14, 22);
    autoTable(doc, {
      startY: 28,
      head: [["Nome/Empresa", "Colaborador", "Área Colab.", "Tipo", "Área", "Ramo", "Data", "T", "Ano"]],
      body: allTrainings.map((t: any) => [
        t.insured,
        t.collaborator?.name ?? "",
        t.collaborator?.area?.name ?? "",
        TYPE_LABELS[t.type] ?? t.type,
        t.branch,
        t.ramo,
        format(new Date(t.date), "dd/MM/yyyy", { locale: ptBR }),
        `T${t.quarter}`,
        t.year,
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [72, 8, 111] },
    });
    const buffer = Buffer.from(doc.output("arraybuffer"));
    return new NextResponse(buffer as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileBase}.pdf"`,
      },
    });
  }

  // CSV (default)
  const csvHeader = headers.join(",") + "\n";
  const csvRows = rows.map((r) => r.map((v) => (typeof v === "string" && v.includes(",") ? `"${v}"` : v)).join(",")).join("\n");
  return new NextResponse(csvHeader + csvRows, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileBase}.csv"`,
    },
  });
}

