"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleDashed, Mountain, Palette, Pyramid, Ribbon, Zap } from "lucide-react";
import { setBackground, setTheme, useBackground, useTheme } from "@/components/admin/appearance";
import { BACKGROUNDS, THEMES } from "@/lib/admin-theme";

const ICONS = { neon: Zap, ribbon: Ribbon, dunes: Mountain, prism: Pyramid, void: CircleDashed };

/** The theme and background selector in the top bar. */
export function ThemePicker() {
  const theme = useTheme(), background = useBackground();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div className="gx-theme" ref={root}>
      <button ref={button} type="button" className="gx-icon-round" aria-label="Change theme and background" aria-expanded={open} onClick={() => setOpen(!open)}><Palette size={18} /></button>
      {open && (
        <div className="gx-theme-pop">
          <section role="group" aria-labelledby="gx-theme-label">
            <h2 id="gx-theme-label">Theme</h2>
            {THEMES.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={theme === id} className={theme === id ? "is-on" : ""} onClick={() => setTheme(id)}>
                {/* the swatch carries the theme's own attribute, so it shows that theme's colours */}
                <i data-gx-theme={id} aria-hidden="true" />{label}{theme === id && <Check size={16} aria-hidden="true" />}
              </button>
            ))}
          </section>
          <section role="group" aria-labelledby="gx-bg-label">
            <h2 id="gx-bg-label">Background</h2>
            {BACKGROUNDS.map(({ id, label }) => {
              const Icon = ICONS[id];
              return (
                <button key={id} type="button" aria-pressed={background === id} className={background === id ? "is-on" : ""} onClick={() => setBackground(id)}>
                  <span><Icon size={17} aria-hidden="true" /></span>{label}{background === id && <Check size={16} aria-hidden="true" />}
                </button>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
}
