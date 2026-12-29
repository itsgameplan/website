"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { LIT } from "@/components/sections/dawn-section";
import { openWall } from "@/components/ui/page-split";
import { createBlackHole } from "@/lib/black-hole";
import { createEclipse } from "@/lib/eclipse";
import { glassStage } from "@/lib/glass-stage";
import { canDraw, keepPace, renderLevel, tuned } from "@/lib/render-quality";
import { createTunnel, TEAM } from "@/lib/tunnel";

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Comes closer and closer, and arrives: something that is only nearly gone would still be drawn. */
const damp = (from: number, to: number, pace: number, dt: number) => Math.abs(to - from) < 5e-4 ? to : from + (to - from) * (1 - Math.exp(-pace * dt));
const span = (y: number, from: number, to: number) => clamp((y - from) / Math.max(1, to - from));

/** The black hole's dust drifts all over the window until the hole draws it in. */
const drift = /* glsl */ `
  vec3 gStreamPos, gStreamCol;
  void stream() { gStreamPos = vec3(position.x * 1.3, position.y * 3.4, position.z); gStreamCol = vec3(1.0, 0.62, 0.25); }
`;
/** In seconds from the first spark: when the title comes. */
const TITLE = 1.5;

/**
 * The scene behind the home page: a light breaks past the edge of a dark sphere (home, lib/eclipse.ts) → its edge closes into a black hole
 * (sectors, lib/black-hole.ts) → through it to the marble (team, lib/tunnel.ts) → the services' white room (process, lib/glass-shapes.ts) → the
 * light once more, faintly, behind the footer. Everything but the first light follows the scroll. A new `replay` lets the light come again.
 */
export function HomeScene({ replay }: { replay: number }) {
  const box = useRef<HTMLDivElement>(null), again = useRef<() => void>(undefined);
  useEffect(() => { if (replay) again.current?.(); }, [replay]);

  useEffect(() => {
    const container = box.current;
    if (!container) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches, phone = window.innerWidth < 700, level = renderLevel();
    let renderer: THREE.WebGLRenderer;
    try {
      if (!canDraw()) throw new Error("No graphics card to draw with");
      renderer = tuned(new THREE.WebGLRenderer({ powerPreference: "high-performance" }));
    } catch { window.dispatchEvent(new CustomEvent(LIT, { detail: "flat" })); openWall(); return; }
    renderer.setClearColor(0x000000, 1);
    renderer.domElement.className = "gp-morph-canvas";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.prepend(renderer.domElement);

    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, .01, 100), same = new THREE.Matrix4();
    const shared = { uTime: { value: 0 }, uScale: { value: 1 }, uLocal: { value: new THREE.Vector4() }, uStreamScale: { value: 1 }, uStreamPhase: { value: 0 } };
    const hole = createBlackHole(renderer, drift, shared, phone ? 40000 : level === 0 ? 55000 : level === 1 ? 95000 : 140000, level === 2 && !phone);
    const tunnel = createTunnel(hole.painted, phone ? 420 : 900), eclipse = createEclipse();
    scene.add(hole.gas, hole.dust, eclipse.view, tunnel.view, tunnel.gold);

    /* ---- layout: measured when the page changes, never while it scrolls ---- */
    const sectors = document.getElementById("sectors"), holeEl = sectors?.querySelector<HTMLElement>("[data-hole]");
    const team = document.getElementById("team"), room = document.getElementById("process");
    const sun = document.querySelector(".gp-ar") ? 0 : Math.PI; // the light comes from where the title starts
    let w = 0, h = 0, half = 3.3, ratio = 1, radius = 0;
    let sectorTop = 0, teamTop = 0, teamStep = 1, roomEnd = Infinity, roomLeaves = 0;
    const pace = keepPace(() => size());
    function size() {
      const width = Math.max(1, window.innerWidth), height = Math.max(1, container!.clientHeight || window.innerHeight); // 100lvh: a phone's address bar changes nothing
      const next = Math.min(1.75, pace.ratio(width, height)), changed = width !== w || height !== h || next !== ratio, first = !w;
      w = width; h = height; ratio = next;
      const y = window.scrollY, top = (el: Element | null) => (el?.getBoundingClientRect().top ?? 0) + y;
      sectorTop = top(sectors); teamTop = top(team);
      radius = (holeEl?.offsetWidth ?? 0) / 2;
      if (team) teamStep = team.offsetHeight / (TEAM.end + 1);
      if (room) { roomEnd = room.getBoundingClientRect().bottom + y; roomLeaves = roomEnd - (room.firstElementChild as HTMLElement).offsetHeight; }
      if (!changed) return;
      renderer.setPixelRatio(ratio); renderer.setSize(w, h, false);
      camera.aspect = w / h;
      half = camera.aspect < .9 ? 2.25 / .86 / camera.aspect : 2.25 / .68;
      const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      camera.position.z = half / slope;
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      shared.uScale.value = h * ratio / (2 * slope);
      shared.uStreamScale.value = Math.max(1, half * camera.aspect / 4.4);
      if (!first) draw(); // the canvas was wiped
    }

    /* ---- where everything is, by scroll ---- */
    const read = () => {
      const y = window.scrollY;
      return {
        // the sphere glides to the middle and its edge closes, then the black hole takes over
        glide: span(y, h * .08, sectorTop - h * .3), hole: span(y, sectorTop - h * .75, sectorTop + h * .4),
        through: clamp((y - teamTop) / teamStep, -1, TEAM.room.to),
      };
    };
    const state = { glide: 0, hole: 0, through: -1 };
    const began = performance.now();
    let raf = 0, last = began, time = 0;
    /** When the first spark comes. Whoever arrives further down the page finds it lit. */
    let dawn = still || window.scrollY > window.innerHeight * .5 ? -1e6 : Infinity, told = false;

    function draw() {
      const y = window.scrollY, t = (performance.now() - dawn) / 1000;
      const landscape = w / h >= .9, side = sun ? 1 : -1;
      if (!told && t > TITLE) { told = true; window.dispatchEvent(new Event(LIT)); }

      // the first light: a spark, then the edge lights up from it, both ways
      const burst = smooth(t / 1.3) * (1 + .8 * Math.exp(-((t - 1.35) ** 2) / .16)), alive = still ? 1 : 1 + .035 * Math.sin(time * .9) + .02 * Math.sin(time * 2.3);
      const reach = .05 + 2.2 * smooth((t - .35) / 2.8), flare = smooth((t - .3) / 2.2);
      const behind = y > roomEnd - h * 1.05; // the footer comes up
      if (behind) {
        // a horizon in the space above its first line, that moves with the page
        const wide = Math.max(w, h) * 2.4;
        eclipse.place(0, h / 2 - (roomEnd - y + h * .085) - wide, wide, Math.PI / 2, w, h);
        eclipse.light(.75, 2.2, .5, 1.1, 0, time);
      } else {
        const go = still ? 0 : smooth(state.glide), close = still ? 0 : smooth((state.glide - .3) / .7), R = landscape ? Math.min(h * .47, w * .4) : Math.min(w * .74, h * .4);
        const x = side * ((landscape ? .27 : .13) * w + R - w / 2);
        eclipse.place(lerp(x, 0, go), lerp(h * .02, 0, go), lerp(R, radius || R, go), sun, w, h);
        const level = still ? 1 - span(y, h * .25, h * .8) : 1 - smooth((state.hole - .5) / .4);
        eclipse.light(t > 0 ? level : 0, reach, burst * alive * (1 - smooth(close * 1.25)), flare * (1 - close * .7), close, time);
      }

      if (holeEl && !still) {
        const loose = state.through > 2 ? 1 : 0; // past the marble it lets go of its dust
        const trip = tunnel.update(state.through, radius, w, h, roomEnd - y, y - roomLeaves, time, glassStage.services);
        tunnel.ratio = ratio;
        if (trip.alone || trip.grown > 30) hole.gas.visible = hole.dust.visible = false;
        else hole.update(state.hole, loose, 0, 0, radius * (loose ? 1 : trip.grown), w, h, half, same);
        if (trip.alone && !behind) eclipse.view.visible = false;
      }
      shared.uTime.value = time;
      renderer.render(scene, camera);
    }

    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      if (!pace.frame(now)) return;
      const dt = Math.min(.05, (now - last) / 1000), quick = dt * 1.7, to = read();
      last = now; time += dt;
      state.glide = damp(state.glide, to.glide, 4, quick);
      state.hole = damp(state.hole, to.hole, 4, quick);
      state.through = Math.abs(to.through - state.through) > 4 ? to.through : damp(state.through, to.through, 5, quick);
      // it stays black until the wall between pages has opened (by itself after a while, see page-split.tsx)
      if (dawn === Infinity && ("gpOpen" in document.documentElement.dataset || now - began > 4000)) dawn = now + 650;
      draw();
    }
    again.current = () => { if (!still) { dawn = performance.now() + 2000; told = false; } };

    size();
    Object.assign(state, read());
    const watch = new ResizeObserver(size);
    watch.observe(document.body);
    window.addEventListener("resize", size, { passive: true });
    if (still) { window.addEventListener("scroll", draw, { passive: true }); draw(); } else raf = requestAnimationFrame(frame);
    container.classList.add("is-ready");

    // once the first pictures come at an even pace the wall in front opens; what lies further down is prepared after the light has come
    let settling = 0, later = 0, even = 0, before = performance.now();
    const prepare = () => { if (still) return; hole.prepare(); tunnel.prepare(); try { renderer.compile(scene, camera); } catch { /* when it is needed, then */ } };
    const settle = (now: number) => {
      even = now - before < 40 ? even + 1 : 0; before = now;
      if (even < 4 && now - began < 1500) { settling = requestAnimationFrame(settle); return; }
      openWall();
      later = window.setTimeout(prepare, 5200);
    };
    settling = requestAnimationFrame(settle);

    return () => {
      if (glassStage.services) Object.assign(glassStage.services, { near: 1, shown: glassStage.services.shown.fill(1) }); // nobody brings them near any more
      cancelAnimationFrame(raf); cancelAnimationFrame(settling); clearTimeout(later);
      watch.disconnect();
      window.removeEventListener("resize", size); window.removeEventListener("scroll", draw);
      again.current = undefined;
      hole.dispose(); tunnel.dispose(); eclipse.dispose();
      renderer.dispose(); renderer.domElement.remove();
    };
  }, []);

  return <div ref={box} className="gp-morph-scene" aria-hidden="true" />;
}
