"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleDashed, Mountain, Palette, Pyramid, Ribbon, Zap } from "lucide-react";
import { setBackground, setTheme, useBackground, useTheme } from "@/components/admin/appearance";
import { QualityPicker, type QualityLabels } from "@/components/admin/quality";
import { BACKGROUNDS, THEMES } from "@/lib/admin-theme";

const ICONS = { neon: Zap, ribbon: Ribbon, dunes: Mountain, prism: Pyramid, void: CircleDashed };

/** `names`: theme and background names by id, where they differ from the English ones. */
export type ThemePickerLabels = { button: string; theme: string; background: string; names?: Record<string, string>; quality?: QualityLabels };
const ENGLISH: ThemePickerLabels = { button: "Change theme, background and display quality", theme: "Theme", background: "Background" };

/** The theme, background and display quality menu of the admin and the client portal. */
export function ThemePicker({ labels = ENGLISH }: { labels?: ThemePickerLabels }) {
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
      <button ref={button} type="button" className="gx-icon-round" aria-label={labels.button} title={labels.button} aria-expanded={open} onClick={() => setOpen(!open)}><Palette size={18} /></button>
      {open && (
        <div className="gx-theme-pop">
          <section role="group" aria-labelledby="gx-theme-label">
            <h2 id="gx-theme-label">{labels.theme}</h2>
            {THEMES.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={theme === id} className={theme === id ? "is-on" : ""} onClick={() => setTheme(id)}>
                {/* the swatch carries the theme's own attribute, so it shows that theme's colours */}
                <i data-gx-theme={id} aria-hidden="true" />{labels.names?.[id] ?? label}{theme === id && <Check size={16} aria-hidden="true" />}
              </button>
            ))}
          </section>
          <section role="group" aria-labelledby="gx-bg-label">
            <h2 id="gx-bg-label">{labels.background}</h2>
            {BACKGROUNDS.map(({ id, label }) => {
              const Icon = ICONS[id];
              return (
                <button key={id} type="button" aria-pressed={background === id} className={background === id ? "is-on" : ""} onClick={() => setBackground(id)}>
                  <span><Icon size={17} aria-hidden="true" /></span>{labels.names?.[id] ?? label}{background === id && <Check size={16} aria-hidden="true" />}
                </button>
              );
            })}
          </section>
          <QualityPicker labels={labels.quality} />
        </div>
      )}
    </div>
  );
}
