import type { ReactNode } from "react";

export default function Panel({ title, actions, children, className = "", id }: { title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return <section className={`panel ${className}`} aria-labelledby={id}>
    <div className="panel-head"><h2 id={id} className="mr-auto">{title}</h2>{actions}</div>
    {children}
  </section>;
}

/** Loading, empty and failed content inside a panel or page. */
export function Notice({ children, retry, alert = false }: { children: ReactNode; retry?: () => void; alert?: boolean }) {
  return <div className="flex flex-col items-center gap-3 px-4 py-10 text-center text-muted" role={alert ? "alert" : undefined}>
    <div>{children}</div>
    {retry && <button type="button" className="button" onClick={retry}>Try again</button>}
  </div>;
}
