"use client";

interface TopbarProps {
  title: string;
  children?: React.ReactNode;
}

export function Topbar({ title, children }: TopbarProps) {
  return (
    <header className="min-h-14 bg-white border-b border-border flex items-center justify-between gap-2 px-3 md:px-6 py-2 shrink-0 flex-wrap">
      <h2 className="text-base md:text-lg font-semibold text-text-main">{title}</h2>
      {children && <div className="flex items-center gap-2 flex-wrap">{children}</div>}
    </header>
  );
}
