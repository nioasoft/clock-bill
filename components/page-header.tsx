interface PageHeaderProps {
  title: string;
  subtitle?: string;
  children?: React.ReactNode;
  /** One short action: keep it beside the title on phones too. */
  inlineAction?: boolean;
}

export function PageHeader({ title, subtitle, children, inlineAction = false }: PageHeaderProps) {
  return (
    // Stacked on mobile so action buttons get a full row instead of being
    // squeezed next to the title and wrapping their own label text.
    <div className={`mb-5 flex gap-4 sm:mb-6 sm:flex-row sm:justify-between ${inlineAction ? "items-center justify-between" : "flex-col sm:items-start"}`}>
      <div className="min-w-0">
        <h1 className="text-balance font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1.5 max-w-2xl text-pretty text-base leading-relaxed text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {children && (
        <div className={`flex flex-wrap ${inlineAction ? "shrink-0" : "w-full"} items-center gap-2 sm:w-auto sm:justify-end [&>a]:min-h-11 [&>a]:whitespace-nowrap [&>button]:min-h-11 [&>button]:whitespace-nowrap`}>
          {children}
        </div>
      )}
    </div>
  );
}
