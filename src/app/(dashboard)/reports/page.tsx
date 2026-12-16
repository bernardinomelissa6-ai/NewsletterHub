import { requireRole } from "@/lib/auth/session";
import { getComplimentFilterOptions } from "@/services/compliment.service";
import { ReportsPanel } from "@/components/reports/ReportsPanel";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Relatórios" };

export default async function ReportsPage() {
  const session = await requireRole("ADMIN", "DIRECTOR", "DIRETOR_CENTRAL");
  const { areas, collaborators } = await getComplimentFilterOptions(session.user.id, session.user.role);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Relatórios</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Filtre e exporte os dados do sistema em CSV, Excel ou PDF
        </p>
      </div>
      <ReportsPanel areas={areas} collaborators={collaborators} />
    </div>
  );
}
