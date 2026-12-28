/**
 * How a section that stays in place while one scrolls turns the page's position into the way of its camera, as on /software: the page
 * scrolls freely and the picture follows it. Between two scenes the camera moves for `flights[i]` window heights; before the first
 * flight and after each one it stands still for `holds[i]`, so that nobody scrolls past a scene without having seen it.
 */
export function sceneWay(flights: number[], holds: number[]) {
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0), length = sum(flights) + sum(holds);
  /** Where scene i is reached. */
  const reached = (i: number) => sum(flights.slice(0, i)) + sum(holds.slice(0, i));
  const heightOf = (section: HTMLElement) => section.offsetHeight / (length + 1); // a window without its address bar: the same all the way
  return {
    /** The height of the section is this and one more window: `--way` in the stylesheet. */
    length,
    /** Which scene the page is at: 0 for the first, 1.5 halfway from the second to the third. */
    at(section: HTMLElement | null) {
      if (!section) return 0;
      let y = -section.getBoundingClientRect().top / heightOf(section) - holds[0];
      for (let i = 0; i < flights.length; i++) {
        if (y <= 0) return i;
        if (y < flights[i]) { const t = y / flights[i]; return i + .4 * t + .6 * t * t * (3 - 2 * t); } // sets off and arrives softly
        y -= flights[i] + holds[i + 1];
      }
      return flights.length;
    },
    /** Where the page has to stand for scene i, in pixels. */
    place: (section: HTMLElement, i: number) => section.getBoundingClientRect().top + window.scrollY + (reached(i) + holds[i] * .4) * heightOf(section),
  };
}
