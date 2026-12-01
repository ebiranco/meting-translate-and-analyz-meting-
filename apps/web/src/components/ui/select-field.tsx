import type * as React from "react";

import { cn } from "@/lib/utils";

interface SelectFieldProps extends React.ComponentProps<"select"> {
  label: string;
  hint?: string;
}

/** A compact, accessible native select styled to match shadcn/ui. */
function SelectField({ label, hint, className, id, children, ...props }: SelectFieldProps) {
  const fieldId = id ?? `select-${label.toLowerCase().replace(/\s+/g, "-")}`;

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={fieldId}
        className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase"
      >
        {label}
      </label>
      <select
        id={fieldId}
        data-slot="select"
        className={cn(
          "border-input bg-card h-9 w-full appearance-none rounded-md border px-3 text-sm shadow-xs transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      {hint ? <p className="text-muted-foreground/80 text-[11px]">{hint}</p> : null}
    </div>
  );
}

export { SelectField };
