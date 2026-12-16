"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";

interface Person {
  id: string;
  name: string;
}

interface Props {
  people: Person[];
  value: string[];
  onChange: (ids: string[]) => void;
  placeholder?: string;
  className?: string;
}

/** Dropdown de colaboradores que aceita múltiplas seleções, com busca; vazio = "todos". */
export function PersonMultiFilter({ people, value, onChange, placeholder = "Todos os colaboradores", className = "w-56" }: Props) {
  const [search, setSearch] = useState("");

  function toggle(id: string) {
    if (value.includes(id)) onChange(value.filter((v) => v !== id));
    else onChange([...value, id]);
  }

  const filtered = useMemo(
    () => people.filter((p) => p.name.toLowerCase().includes(search.toLowerCase())),
    [people, search]
  );

  const selectedNames = people.filter((p) => value.includes(p.id)).map((p) => p.name);
  const label =
    selectedNames.length === 0
      ? placeholder
      : selectedNames.length === 1
      ? selectedNames[0]
      : `${selectedNames.length} colaboradores`;

  return (
    <DropdownMenu onOpenChange={(open) => !open && setSearch("")}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`flex h-10 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 ${className}`}
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="h-4 w-4 opacity-50 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[16rem] max-h-80 overflow-y-auto">
        <div className="flex items-center gap-2 px-2 py-1.5 sticky -top-1 bg-popover">
          <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Buscar colaborador..."
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        {filtered.length === 0 && (
          <p className="px-2 py-2 text-sm text-muted-foreground">Nenhum colaborador encontrado</p>
        )}
        {filtered.map((p) => (
          <DropdownMenuCheckboxItem
            key={p.id}
            checked={value.includes(p.id)}
            onCheckedChange={() => toggle(p.id)}
            onSelect={(e) => e.preventDefault()}
          >
            {p.name}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
