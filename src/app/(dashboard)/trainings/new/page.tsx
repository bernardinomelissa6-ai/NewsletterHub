import { requireAuth } from "@/lib/auth/session";
import { getBranches } from "@/services/branch.service";
import { getAssignableCollaborators } from "@/services/training.service";
import { TrainingForm } from "@/components/trainings/TrainingForm";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Novo Treinamento" };

export default async function NewTrainingPage() {
  const session = await requireAuth();
  const { role, id: userId, name: userName } = session.user;

  const collaborators = await getAssignableCollaborators(userId, role);
  const defaultCollaborator = collaborators.find((c) => c.id === userId) ?? collaborators[0];
  const branches = await getBranches(true);

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Registrar Treinamento</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Registre um treinamento, curso ou consultoria realizada
        </p>
      </div>
      <TrainingForm collaborators={collaborators} branches={branches} defaultCollaborator={defaultCollaborator} currentUserName={userName ?? ""} />
    </div>
  );
}
