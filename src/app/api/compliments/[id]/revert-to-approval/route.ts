import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { revertToApproval } from "@/services/compliment.service";

// Admin devolve o elogio para a fila de aprovação dos gestores, de qualquer etapa posterior.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Acesso negado" }, { status: 403 });
  }

  const { id } = await params;
  const ipAddress = req.headers.get("x-forwarded-for") ?? undefined;

  try {
    await revertToApproval(id, session.user.id, session.user.name ?? "Desconhecido", session.user.role, ipAddress);
    return NextResponse.json({ message: "Elogio devolvido para aprovação dos gestores" });
  } catch (err: any) {
    return NextResponse.json({ error: err.message ?? "Erro ao devolver para aprovação" }, { status: 400 });
  }
}
