import type { Dictionary } from "@/i18n/translations";

export function BuiltSection({ t }: { t: Dictionary }) {
  return (
    <section id="built" className="gp-built">
      <div className="gp-ticker gp-built-ticker" role="list" aria-label={t.builtLabel}>
        <div className="gp-ticker-track">
          {[0, 1].map((k) => (
            <span key={k} aria-hidden={k === 1 ? "true" : undefined}>
              {t.buildItems.map((item) => <b key={item} role={k === 0 ? "listitem" : undefined}>{item}<i>✳</i></b>)}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
