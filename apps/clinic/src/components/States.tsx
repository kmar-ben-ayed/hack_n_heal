import type { ReactNode } from "react";
import { Icon } from "./Icon";

/** Shared empty, error and loading states, so every page says the same thing the same way. */
export function EmptyState({ title, children, action, art }: { title: string; children?: ReactNode; action?: ReactNode; art?: ReactNode }) {
  return (
    <div className="empty">
      {art && <div className="empty-art">{art}</div>}
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="empty" role="alert">
      <div className="empty-art" style={{ color: "var(--c-danger)" }}><Icon name="alert" size={32} /></div>
      <h2>{message}</h2>
      <p>Vérifiez que l'API est démarrée et votre connexion, puis réessayez.</p>
      {onRetry && (
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          <Icon name="refresh" size={16} /> Réessayer
        </button>
      )}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p className="field-error" id={id} role="alert">
      <Icon name="alert" size={16} />
      <span>{children}</span>
    </p>
  );
}

/** Simple line drawing for the empty patient list: a clipboard and a plus. */
export function ClipboardArt() {
  return (
    <svg width="88" height="88" viewBox="0 0 88 88" fill="none" aria-hidden="true">
      <circle cx="44" cy="44" r="40" fill="var(--c-primary-soft)" />
      <rect x="27" y="22" width="34" height="44" rx="6" fill="var(--c-surface)" stroke="currentColor" strokeWidth="2" />
      <rect x="35" y="18" width="18" height="8" rx="3" fill="var(--c-surface)" stroke="currentColor" strokeWidth="2" />
      <path d="M34 38h20M34 46h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="60" cy="60" r="10" fill="var(--c-accent)" />
      <path d="M60 55v10M55 60h10" stroke="var(--c-surface)" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
