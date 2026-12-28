/** What the old computer on /software types on its screen: a boot, then small programs, one after another, for as long as anyone watches. */

/** How many lines fit on the glass, and how many characters on a line. */
export const ROWS = 13, COLS = 38;

/** `type`: written character by character, as if by hand. The rest appears at once. `wait`: seconds before the next line. */
type Line = { text: string; type?: boolean; wait: number };
const out = (text: string, wait = .16): Line => ({ text, wait });
const typed = (text: string, wait = .32): Line => ({ text, type: true, wait });

const BOOT: Line[] = [
  out("Disk Boot...OK", .3), out("Memory Check...OK", .36), out("Loading System...OK", .3), out("Extensions...Loaded", .4), out(""),
  out("> INIT sequence complete"), out("> USER login: team"), out("> SYSTEM: ready for commands", .6), out(""),
  typed('>> echo "Welcome to the Age of AI"', .4), out("Welcome to the Age of AI", 1.8),
];

const PROGRAMS: Line[][] = [
  [
    out(""), typed(">> edit orders.py", .4),
    typed("def handle(order):", .15), typed("    facts = ai.read(order)", .15), typed("    draft = ai.reply(facts)", .15),
    typed("    return team.review(draft)", .5), out(""),
    typed(">> run orders.py", .5), out("reading order......OK", .5), out("drafting reply.....OK", .5), out("waiting for a person to approve", 2.6),
  ],
  [
    out(""), typed(">> edit report.py", .4),
    typed("for site in company.sites:", .15), typed("    data = site.today()", .15), typed("    notes.add(ai.sum_up(data))", .5), out(""),
    typed(">> run report.py", .5), out("collecting figures.OK", .5), out("writing summary....OK", .5), out("sent to the team for review", 2.6),
  ],
];

/** The screen after the first page of text, for people who asked for less motion. */
export const STILL = BOOT.map((l) => l.text);

/** `step(dt)` moves the typing on and says whether the picture changed; `lines` is what the screen shows. */
export function crtProgram() {
  const lines: string[] = [];
  let queue = [...BOOT], next = 0, at = 0, pause = .2, current: Line | undefined;
  return {
    lines,
    step(dt: number) {
      let changed = false;
      pause -= dt;
      while (pause <= 0) {
        if (!current) {
          if (!queue.length) queue = [...PROGRAMS[next++ % PROGRAMS.length]];
          current = queue.shift()!;
          lines.push(current.type ? "" : current.text);
          if (lines.length > ROWS) lines.shift();
          at = current.type ? 0 : current.text.length;
        } else if (at < current.text.length) {
          lines[lines.length - 1] = current.text.slice(0, ++at);
        }
        changed = true;
        if (at < current.text.length) pause += current.text[at] === " " ? .02 : .028 + Math.random() * .04;
        else { pause += current.wait; current = undefined; }
      }
      return changed;
    },
  };
}
