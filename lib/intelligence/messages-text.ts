/**
 * Message text rules shared by every channel. Pure: no database, no AI. English and Arabic.
 */
const ARABIC_MARKS = /[ً-ٰٟـ]/g;
/** Lower case, Arabic spelling variants made equal (أ/إ/آ → ا, ى → ي, ة → ه), everything but letters and digits to spaces. */
export function normalise(text: string) {
  return text.toLowerCase().replace(ARABIC_MARKS, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(new RegExp("[^\\p{L}\\p{N}]+", "gu"), " ").trim();
}

/** Courtesies that ask for nothing. Words that could be a decision ("ok", "yes", "approved", "great") are left out on purpose. */
const COURTESY = new Set(("thanks thank you thx many much so very a lot again hi hello hey dear all team good morning afternoon evening best kind warm regards cheers sincerely received well noted with "
  + "have nice lovely day weekend you too happy for your the "
  + "شكرا جزيلا لك لكم الف مرحبا اهلا السلام عليكم ورحمه الله وبركاته صباح مساء الخير تحياتي تحيه طيبه وبعد مع خالص تم الاستلام وصل وصلت يوم سعيد").split(" "));
/** A message that clearly needs no AI: empty, or nothing but courtesies. A question is never one. */
export function isCourtesy(text: string) {
  if (/[?؟]/.test(text)) return false;
  // "thanks for the quick reply" is a courtesy, "thanks. Update the help message" is not
  const words = normalise(text.replace(/\bfor (?:the|your) (?:(?:quick|fast|kind) )?(?:help|reply|update|message|response)\b/gi, " ")).split(" ").filter(Boolean);
  // no words at all: empty, or a thumbs up, which can be an approval
  if (!words.length) return !new RegExp("\\p{Extended_Pictographic}", "u").test(text);
  return words.length <= 8 && words.every((w) => COURTESY.has(w)) && /thank|thx|regards|cheers|received|noted|hello|\bhi\b|morning|evening|weekend|شكر|تحي|سلام|الخير|مرحبا|اهلا|استلام|وصل/.test(words.join(" "));
}

/** Lines of `text` that earlier messages already contain (a quoted reply without quote marks), removed. Short lines stay. */
export function withoutRepeats(text: string, earlier: string[]) {
  const seen = new Set<string>();
  for (const e of earlier) for (const line of e.split("\n")) { const n = normalise(line); if (n.length >= 30) seen.add(n); }
  if (!seen.size) return text;
  const kept = text.split("\n").filter((line) => !seen.has(normalise(line))).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  // nothing else left: the sender really wrote it again (a reminder), so it stays
  return kept.length >= 3 && normalise(kept) && !isCourtesy(kept) ? kept : text;
}

/* ───────────── how alike two pieces of work are ───────────── */

const STOP = new Set(("the a an and or of to in on for with from by at is are was be it its this that our your their my we you they not new please client clients reported report request requested customer "
  + "issue issues problem problems task work make made via when some all page pages website site app "
  + "في من على الى عن مع هذا هذه التي الذي ان او و ثم لا ما هل العميل مشكله المشكله طلب الموقع صفحه الصفحه").split(" "));
const FIX = /^(fix\w*|repair\w*|resolv\w*|investigat\w*|debug\w*|bug\w*|broken|error\w*|fail\w*|slow\w*|crash\w*|correct\w*|troubleshoot\w*|اصلاح|اصلح|تصليح|عطل|خطا|فحص|بطء)$/;
const BUILD = /^(build\w*|creat\w*|design\w*|develop\w*|implement\w*|add\w*|setup|set|write|prepare\w*|deliver\w*|launch\w*|انشاء|تصميم|تطوير|اضافه|اعداد|بناء)$/;
const CHANGE = /^(chang\w*|updat\w*|replac\w*|translat\w*|remov\w*|mov\w*|resiz\w*|includ\w*|integrat\w*|connect\w*|redesign\w*|upload\w*|adjust\w*|improv\w*|تحديث|تغيير|تعديل|حذف|ازاله|ترجمه|ربط|استبدال|اضف|حدث|غير|عدل|احذف)$/;
const stem = (w: string) => /^[a-z]/.test(w) ? (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w) : w.replace(/^(وال|بال|لل|ال)(?=.{3})/, "");
function parts(text: string) {
  const words = normalise(text).split(" ").filter((w) => w.length > 1 && !STOP.has(w));
  const kind = words.some((w) => FIX.test(w)) ? "FIX" : words.some((w) => BUILD.test(w)) ? "BUILD" : "OTHER";
  return { kind, words: new Set(words.filter((w) => !FIX.test(w) && !BUILD.test(w)).map(stem)) };
}
/** 0 to 1: shared meaningful words of two titles. Building something and repairing it are different work, so that counts half. */
export function similarity(a: string, b: string) {
  const x = parts(a), y = parts(b);
  if (!x.words.size || !y.words.size) return 0;
  let shared = 0;
  for (const w of x.words) if (y.words.has(w)) shared++;
  const score = (2 * shared) / (x.words.size + y.words.size);
  return x.kind !== y.kind && x.kind !== "OTHER" && y.kind !== "OTHER" ? score / 2 : score;
}
/** How much of `title` the message itself mentions (0 to 1). */
export function mentioned(title: string, text: string) {
  const t = parts(title).words, m = parts(text).words;
  if (!t.size) return 0;
  let hit = 0;
  for (const w of t) if (m.has(w)) hit++;
  return hit / t.size;
}
/** "Please add ..." rather than "... is still missing". */
export const asksForWork = (text: string) => normalise(text).split(" ").some((w) => BUILD.test(w) || CHANGE.test(w));
/**
 * Does this message speak about this existing task, and not merely mention its subject? "Add the suite to the rooms page" names
 * the task "Design the rooms page" but asks for something new, so a request must be nearly the task itself.
 */
export const sameWork = (title: string, text: string) => (asksForWork(text) ? mentioned(title, text) >= 0.99 && similarity(title, text) >= SAME : mentioned(title, text) >= 0.5);
const LATIN = /[a-z]{3}/i, ARABIC = /[\u0621-\u064a]{3}/;
/** Can these two texts share words at all? An Arabic request and an English plan can't. */
export const sameScript = (a: string, b: string) => (LATIN.test(a) && LATIN.test(b)) || (ARABIC.test(a) && ARABIC.test(b));
/** Speaks about a website or app, rather than, say, the client's printer. */
export const aboutProduct = (text: string) => /\b(web ?sites?|sites?|apps?|application|platform|(?:home|landing|web)? ?pages?|homepage|forms?|buttons?|links?|menus?|log ?in|sign ?(?:in|up)|checkout|dashboard|portal|screens?|mobile|newsletter|banners?|gallery|galleries|images?|photos?|videos?|search|booking)\b/i.test(text)
  || /موقع|صفح|تطبيق|نموذج|زر|رابط|روابط|قائم|شاش|صور|حجز|دخول|تسجيل|بوابه|منصه/.test(normalise(text));
/** At or above this, two pieces of work may be the same. */
export const ALIKE = 0.6;
export const SAME = 0.75;

/* ───────────── relative dates ───────────── */

const DAYS: [RegExp, number][] = [
  [/\bsunday\b|(?:^| )(?:ال|يوم )?الاحد(?: |$)/, 0], [/\bmonday\b|(?:^| )الاثنين(?: |$)/, 1], [/\btuesday\b|(?:^| )الثلاثاء(?: |$)/, 2], [/\bwednesday\b|(?:^| )الاربعاء(?: |$)/, 3],
  [/\bthursday\b|(?:^| )الخميس(?: |$)/, 4], [/\bfriday\b|(?:^| )الجمعه(?: |$)/, 5], [/\bsaturday\b|(?:^| )السبت(?: |$)/, 6],
];
/**
 * The days a message means by "tomorrow" or "Thursday", counted from the day it was sent in the given time zone.
 * "Next Thursday", "last Thursday" and "Thursdays" can mean several days, so they give nothing.
 */
export function relativeDates(text: string, sentAt: string | null, timeZone = "Africa/Cairo"): string[] {
  if (!sentAt || Number.isNaN(Date.parse(sentAt))) return [];
  const sent = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(sentAt))}T00:00:00Z`);
  const plus = (n: number) => new Date(sent.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const t = normalise(text), out: string[] = [];
  if (/\btoday\b|(?:^| )اليوم(?: |$)/.test(t)) out.push(plus(0));
  if (/\btomorrow\b|(?:^| )(?:غدا|بكره|بكرا)(?: |$)/.test(t) && !/day after tomorrow|بعد (?:غد|بكره|بكرا)/.test(t)) out.push(plus(1));
  if (!/\b(next|last|previous|every|each)\b|القادم|المقبل|الماضي|كل /.test(t)) for (const [re, day] of DAYS) if (re.test(t)) out.push(plus(((day - sent.getUTCDay() + 7) % 7) || 7));
  return out;
}
