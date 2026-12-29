import { useEffect, useRef, type CSSProperties } from "react";
import type { Locale } from "@/i18n/translations";
import { canDraw } from "@/lib/render-quality";
import { TEAM } from "@/lib/tunnel";

const [FROM, TO] = TEAM.words, [LEAVE, GONE] = TEAM.away;

/**
 * Who we are, on a slab of white marble. The way there leads through the black hole of the section before (lib/tunnel.ts, drawn behind the
 * page), so this section is tall and its words stay in place until one arrives. Without 3D they stand on a picture of the marble.
 */
export function TeamSection({ locale }: { locale: Locale }) {
  const ar = locale === "ar", section = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = section.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!canDraw()) { el.toggleAttribute("data-flat", true); return; }
    let raf = 0, last = 0, y = NaN, was = -1;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const to = -el.getBoundingClientRect().top / (el.offsetHeight / (TEAM.end + 1)), dt = Math.min(.05, (now - last) / 1000);
      last = now;
      y = Number.isNaN(y) || Math.abs(to - y) > 3 ? to : y + (to - y) * (1 - Math.exp(-dt * 6));
      const shown = Math.round(Math.max(0, Math.min(1, (y - FROM) / (TO - FROM), (GONE - y) / (GONE - LEAVE))) * 200) / 200;
      if (shown !== was) el.style.setProperty("--shown", String(was = shown));
    };
    const sight = new IntersectionObserver(([e]) => { cancelAnimationFrame(raf); if (e.isIntersecting) raf = requestAnimationFrame(frame); });
    sight.observe(el);
    return () => { sight.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  return (
    <section ref={section} id="team" className="gp-team" style={{ "--way": TEAM.end + 1 } as CSSProperties} aria-labelledby="team-title">
      <div className="gp-team-inner">
        <h2 className="gp-display" id="team-title">{ar ? <>فريق واحد<br />يسبق بسنوات</> : <>One team<br />Years ahead</>}</h2>
        <div className="gp-team-text">
          <p className="gp-team-who">{ar
            ? <>نحن مهندسون وخبراء في الأعمال والقانون وفنانون ومطوّرو برمجيات ومتخصصون في الذكاء الاصطناعي، نعمل جميعًا على هدف واحد: <strong>أعمالك.</strong></>
            : <>We are engineers, business and legal experts, artists, software programmers and AI specialists, all working on one thing: <strong>your business.</strong></>}</p>
          <p>{ar
            ? "كل حل رقمي نطوّره فريد ومصمّم على طريقة عملك، ليضعك متقدّمًا بسنوات على أي منافس."
            : "Every digital solution we build is unique, tailored to the way you work and made to put you years ahead of any competition."}</p>
        </div>
      </div>
    </section>
  );
}
