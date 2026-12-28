import type { Dictionary, Chapter } from "@/i18n/translations";
import { ArrowUpRight } from "lucide-react";

export function HeroSection({ t, onNavigate, replayKey }: { t: Dictionary; replayKey: number; onNavigate: (id: Chapter) => void; }) {
  return (
      <section id="home" className="gp-hero gp-sky gp-grid" key={replayKey}>
        <div className="gp-hero-content">
          <h1 className="gp-display gp-hero-title"><span className="gp-intro-2">{t.heroA} <br />{t.heroB}</span></h1>
          <div className="gp-hero-bottom gp-intro-4">
            <button className="gp-primary" onClick={() => onNavigate("ventures")}>{t.explore}<ArrowUpRight size={19}/></button>
          </div>
        </div>
      </section>
  );
}
