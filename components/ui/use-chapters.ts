import { useEffect, useState } from "react";
import { leavePage } from "@/components/ui/page-split";
import type { Chapter, Locale } from "@/i18n/translations";
import { chapterPath } from "@/lib/site-links";

/** What the home page and the portfolio share: gliding to a chapter, or to the page it is on, and the click sound that can go with it. */
export function useChapters(locale: Locale) {
  const [soundOn, setSoundOn] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const jump = (id: Chapter) => {
    const target = document.getElementById(id);
    if (!target) return leavePage(chapterPath(locale, id));
    // glide with the smooth-scroll engine when it is running, so jumps feel like the rest of the page
    if (window.__gpLenis && !reducedMotion) window.__gpLenis.scrollTo(target, { duration: 1.8 });
    else target.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth" });
  };
  const playSound = () => {
    if (!soundOn) return;
    try {
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(620, context.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(390, context.currentTime + 0.07);
      gain.gain.setValueAtTime(0.025, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.09);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.09);
      oscillator.onended = () => void context.close();
    } catch { /* audio is optional */ }
  };
  return { jump, go: (id: Chapter) => { playSound(); jump(id); }, reducedMotion, soundOn, onSound: () => setSoundOn(!soundOn) };
}
