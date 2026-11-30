import { requireAuth } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getTrainings, getAssignableCollaborators } from "@/services/training.service";
import { TrainingList } from "@/components/trainings/TrainingList";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Plus } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Treinamentos" };

export default async function TrainingsPage() {
  const session = await requireAuth();
  const { role, id: userId } = session.user;

  const [result, collaborators, areas] = await Promise.all([
    getTrainings({ page: 1, limit: 20 }, userId, role),
    role === "COLLABORATOR" ? Promise.resolve([]) : getAssignableCollaborators(userId, role),
    role === "ADMIN" || role === "DIRETOR_CENTRAL"
      ? supabaseAdmin.from("areas").select("id, name").eq("is_active", true).order("name").then((r) => r.data ?? [])
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Treinamentos</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Registros de treinamentos, cursos e consultorias
          </p>
        </div>
        <Button asChild>
          <Link href="/trainings/new">
            <Plus className="w-4 h-4" /> Novo Registro
          </Link>
        </Button>
      </div>
      <TrainingList initialData={result as any} userRole={role} collaborators={collaborators} areas={areas} />
    </div>
  );
}
