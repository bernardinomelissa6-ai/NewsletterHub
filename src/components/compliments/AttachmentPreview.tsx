"use client";

import { ExternalLink, FileText, Paperclip } from "lucide-react";
import { EmailAttachmentPreview } from "./EmailAttachmentPreview";

export function getAttachmentKind(url: string, type?: string | null, name?: string | null): "pdf" | "image" | "email" | "other" {
  const ext = (name ?? url).split("?")[0].split(".").pop()?.toLowerCase() ?? "";
  if (type === "application/pdf" || ext === "pdf") return "pdf";
  if ((type ?? "").startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return "image";
  if (ext === "msg" || ext === "eml") return "email";
  return "other";
}

// Nomes de arquivo no storage ficam como "<timestamp>_<nome-original>"; quando
// não há attachmentName salvo (listas antigas), recupera o nome original a partir da URL
function fallbackFileName(url: string): string {
  const last = url.split("?")[0].split("/").pop() ?? "Anexo";
  try {
    return decodeURIComponent(last).replace(/^\d+_/, "");
  } catch {
    return last.replace(/^\d+_/, "");
  }
}

interface Props {
  url: string;
  name?: string | null;
  type?: string | null;
  complimentId?: string;
}

export function AttachmentPreview({ url, name, type, complimentId }: Props) {
  const kind = getAttachmentKind(url, type, name);
  const displayName = name ?? fallbackFileName(url);
  const stop = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium flex items-center gap-2">
          <Paperclip className="w-4 h-4" /> Anexo
        </p>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
          onClick={stop}
        >
          <ExternalLink className="w-3.5 h-3.5" /> Abrir em nova aba
        </a>
      </div>

      {kind === "pdf" && (
        <iframe
          src={url}
          title="Pré-visualização do anexo"
          className="w-full h-[520px] rounded-lg border"
        />
      )}

      {kind === "image" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={displayName}
          className="w-full max-h-[520px] object-contain rounded-lg border bg-muted/30"
        />
      )}

      {kind === "email" && complimentId && <EmailAttachmentPreview complimentId={complimentId} />}

      {(kind === "other" || (kind === "email" && !complimentId)) && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-lg border p-4 bg-muted/30 hover:bg-muted/60 transition-colors"
          onClick={stop}
        >
          <FileText className="w-8 h-8 text-muted-foreground shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{displayName}</p>
            <p className="text-xs text-muted-foreground">Pré-visualização não disponível para este tipo de arquivo · clique para abrir</p>
          </div>
        </a>
      )}
    </div>
  );
}
