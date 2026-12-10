"use client";

import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";

const QUARTERS = [1, 2, 3, 4];

interface Props {
  value: number[];
  onChange: (quarters: number[]) => void;
  className?: string;
}

/** Dropdown de trimestre que aceita múltiplas seleções; vazio = "todos os trimestres". */
export function QuarterMultiFilter({ value, onChange, className = "w-52" }: Props) {
  function toggle(q: number) {
    if (value.includes(q)) onChange(value.filter((v) => v !== q));
    else onChange([...value, q].sort((a, b) => a - b));
  }

  const label =
    value.length === 0
      ? "Todos os trimestres"
      : value.map((q) => `T${q}`).join(", ");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`flex h-10 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 ${className}`}
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="h-4 w-4 opacity-50 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[10rem]">
        {QUARTERS.map((q) => (
          <DropdownMenuCheckboxItem
            key={q}
            checked={value.includes(q)}
            onCheckedChange={() => toggle(q)}
            onSelect={(e) => e.preventDefault()}
          >
            T{q}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
