"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { QuarterMultiFilter } from "@/components/ui/QuarterMultiFilter";
import { Star, BookOpen, Trophy, FileSpreadsheet, FileText, FileDown, Loader2, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils/cn";

interface Person {
  id: string;
  name: string;
}

interface Area {
  id: string;
  name: string;
}

interface Props {
  areas: Area[];
  collaborators: Person[];
}

type ReportType = "compliments" | "trainings" | "ranking";

const YEARS = Array.from({ length: 3 }, (_, i) => new Date().getFullYear() - i);

const REPORT_TYPES: { value: ReportType; label: string; description: string; icon: React.ElementType; endpoint: string }[] = [
  { value: "compliments", label: "Elogios", description: "Elogios, status e medalhas", icon: Star, endpoint: "/api/compliments/export" },
  { value: "trainings", label: "Treinamentos", description: "Treinamentos, cursos e consultorias", icon: BookOpen, endpoint: "/api/trainings/export" },
  { value: "ranking", label: "Ranking", description: "Classificação geral dos colaboradores", icon: Trophy, endpoint: "/api/rankings/collaborators/export" },
];

const STATUS_OPTIONS = [
  { value: "PENDENTE_APROVACAO", label: "Pend. Aprovação" },
  { value: "PENDENTE_AVALIACAO", label: "Pend. Avaliação" },
  { value: "DEVOLVIDO_PARA_AJUSTE", label: "Devolvido" },
  { value: "AVALIADO", label: "Avaliado" },
  { value: "REJEITADO", label: "Rejeitado" },
];

const TRAINING_TYPE_OPTIONS = [
  { value: "TRAINING", label: "Treinamento" },
  { value: "COURSE", label: "Curso" },
  { value: "CONSULTANCY", label: "Consultoria" },
];

const FORMATS: { value: string; label: string; description: string; icon: React.ElementType; color: string }[] = [
  { value: "csv", label: "CSV", description: "Texto simples, abre em qualquer planilha", icon: FileText, color: "text-blue-600 bg-blue-50 border-blue-200" },
  { value: "xlsx", label: "Excel", description: "Planilha .xlsx pronta para análise", icon: FileSpreadsheet, color: "text-green-600 bg-green-50 border-green-200" },
  { value: "pdf", label: "PDF", description: "Documento formatado para impressão", icon: FileDown, color: "text-red-600 bg-red-50 border-red-200" },
];

export function ReportsPanel({ areas, collaborators }: Props) {
  const [reportType, setReportType] = useState<ReportType>("compliments");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [quarters, setQuarters] = useState<number[]>([]);
  const [status, setStatus] = useState("");
  const [trainingType, setTrainingType] = useState("");
  const [areaId, setAreaId] = useState("");
  const [collaboratorId, setCollaboratorId] = useState("");
  const [loadingFormat, setLoadingFormat] = useState<string | null>(null);

  const current = REPORT_TYPES.find((r) => r.value === reportType)!;

  async function handleExport(fmt: string) {
    setLoadingFormat(fmt);
    try {
      const params = new URLSearchParams({ format: fmt });
      if (year) params.set("year", year);
      quarters.forEach((q) => params.append("quarter", String(q)));
      if (areaId) params.set("areaId", areaId);
      if (reportType === "compliments") {
        if (status) params.set("status", status);
        if (collaboratorId) params.set("collaboratorId", collaboratorId);
      } else if (reportType === "trainings") {
        if (trainingType) params.set("type", trainingType);
        if (collaboratorId) params.set("collaboratorId", collaboratorId);
      }

      const res = await fetch(`${current.endpoint}?${params}`);
      if (!res.ok) {
        toast.error("Erro ao exportar relatório");
        return;
      }

      const blob = await res.blob();
      const ext = fmt === "pdf" ? "pdf" : fmt === "csv" ? "csv" : "xlsx";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${current.label.toLowerCase()}-${year}${quarters.length > 0 ? `-T${quarters.join("+T")}` : ""}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Relatório exportado!");
    } finally {
      setLoadingFormat(null);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Seletor de tipo de relatório */}
      <div className="grid sm:grid-cols-3 gap-3">
        {REPORT_TYPES.map((r) => {
          const active = reportType === r.value;
          return (
            <button
              key={r.value}
              type="button"
              onClick={() => setReportType(r.value)}
              className={cn(
                "text-left rounded-xl border p-4 transition-all",
                active
                  ? "gradient-brand border-transparent text-white shadow-md"
                  : "border-transparent bg-card shadow-sm hover:shadow-md hover:-translate-y-0.5"
              )}
            >
              <r.icon className={cn("w-6 h-6 mb-2", active ? "text-white" : "text-primary")} />
              <p className="font-semibold">{r.label}</p>
              <p className={cn("text-xs mt-0.5", active ? "text-white/80" : "text-muted-foreground")}>{r.description}</p>
            </button>
          );
        })}
      </div>

      {/* Filtros */}
      <Card className="border-0 shadow-sm overflow-hidden">
        <div className="gradient-brand px-5 py-3 text-white flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4" />
          <span className="font-semibold text-sm">Filtros · {current.label}</span>
        </div>
        <CardContent className="p-5">
          <div className="flex flex-wrap gap-4">
            <div className="space-y-2">
              <Label>Ano</Label>
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {YEARS.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Trimestre</Label>
              <QuarterMultiFilter value={quarters} onChange={setQuarters} className="w-44" />
            </div>

            {reportType === "compliments" && (
              <div className="space-y-2">
                <Label>Status</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger className="w-48"><SelectValue placeholder="Todos os status" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">Todos os status</SelectItem>
                    {STATUS_OPTIONS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            {reportType === "trainings" && (
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select value={trainingType} onValueChange={setTrainingType}>
                  <SelectTrigger className="w-48"><SelectValue placeholder="Todos os tipos" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">Todos os tipos</SelectItem>
                    {TRAINING_TYPE_OPTIONS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            {areas.length > 0 && (
              <div className="space-y-2">
                <Label>Área</Label>
                <Select value={areaId} onValueChange={setAreaId}>
                  <SelectTrigger className="w-48"><SelectValue placeholder="Todas as áreas" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">Todas as áreas</SelectItem>
                    {areas.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            {reportType !== "ranking" && collaborators.length > 0 && (
              <div className="space-y-2">
                <Label>Colaborador</Label>
                <Select value={collaboratorId} onValueChange={setCollaboratorId}>
                  <SelectTrigger className="w-56"><SelectValue placeholder="Todos os colaboradores" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">Todos os colaboradores</SelectItem>
                    {collaborators.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Formatos de exportação */}
      <div>
        <p className="text-sm font-medium mb-3">Exportar como</p>
        <div className="grid sm:grid-cols-3 gap-4">
          {FORMATS.map((f) => (
            <button
              key={f.value}
              type="button"
              disabled={!!loadingFormat}
              onClick={() => handleExport(f.value)}
              className="text-left rounded-xl shadow-sm hover:shadow-md transition-shadow bg-card p-5 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <div className={cn("w-11 h-11 rounded-lg flex items-center justify-center border mb-3", f.color)}>
                {loadingFormat === f.value ? <Loader2 className="w-5 h-5 animate-spin" /> : <f.icon className="w-5 h-5" />}
              </div>
              <p className="font-semibold">{f.label}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{f.description}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
