import OpenAI from "openai";
import { Script } from "node:vm";
import { type Job, MODES, type Power, type Step, store } from "./common.mts";

// Режим «Праця»: план, части одновременно, сборка, проверка. Большую команду собирает отдельный ИИ, маленькую сам код.
const PARTS: Record<string, string> = {
  "Дизайн": "Напиши полный CSS: палитра, шрифты из системных, сетка, все состояния кнопок. Только CSS.",
  "Тексты": "Напиши все настоящие тексты по разделам и экранам: заголовки, абзацы, кнопки, подсказки, сообщения. Без заглушек.",
  "Графика": "Нарисуй всю графику: inline SVG или функции рисования на canvas, с id и именами из плана. Только код графики.",
  "Логика": "Напиши JavaScript: состояние, правила, управление, все рабочие кнопки, сохранение не нужно. Только код.",
  "Анимация": "Напиши движение: CSS keyframes и JavaScript на requestAnimationFrame, с учётом prefers-reduced-motion. Только код.",
  "Звук": "Напиши звуки через Web Audio: функция для каждого события из плана, запуск после первого касания, кнопка выключения. Если проекту звук не подходит, ответь одним словом НЕТ.",
  "Телефон": "Напиши CSS и JavaScript для телефона и планшета: экраны от 360px, касания, безопасные отступы. Только код.",
};
const SMALL: Record<string, string> = {
  "Дизайнер": "Напиши всю страницу без JavaScript: от <!DOCTYPE html> до </html>, со стилями, настоящими текстами, графикой SVG и всеми id из плана. Тегов script не добавляй.",
  "Программист": "Напиши весь JavaScript для страницы одним классическим скриптом, строго по id из плана. Ответь только кодом JavaScript, без HTML и тегов script.",
};
const PLAN = `Ты руководитель команды разработчиков. Остальные работают одновременно и не видят друг друга, их связывает только твой план.
Напиши точный план до 900 слов: идея и вид; палитра в hex; разделы или экраны по порядку; список всех id и классов с назначением; имена и аргументы общих функций JavaScript; события; правила и крайние случаи. Код не пиши.`;
const CHECK = `Ты проверяющий. Найди в готовой странице настоящие ошибки: обращения к несуществующим id, опечатки, нерабочие кнопки, сломанную логику, выход за экран на телефоне, невыполненные пункты задания. Вкус не обсуждай.
Верни правки: find это точный фрагмент страницы, который встречается в ней ровно один раз, replace это замена. Если всё верно, верни пустой список.`;
const EDITS = { type: "json_schema" as const, name: "edits", strict: true, schema: { type: "object", additionalProperties: false, required: ["edits"], properties: {
  edits: { type: "array", items: { type: "object", additionalProperties: false, required: ["find", "replace"], properties: { find: { type: "string" }, replace: { type: "string" } } } } } } };

export const roles = (n: 4 | 10) => (n === 4 ? ["План", ...Object.keys(SMALL), "Проверка"] : ["План", ...Object.keys(PARTS), "Сборка", "Проверка"]);

const bare = (s: string) => { const m = /^\s*```[\w-]*\n([\s\S]*?)\n?```\s*$/.exec(s); return (m ? m[1] : s).trim(); };
function page(s: string) {
  const a = s.search(/<!doctype html|<html/i), b = s.toLowerCase().lastIndexOf("</html>");
  if (a < 0 || b < a) throw new Error("no html");
  return s.slice(a, b + 7);
}
/** Разбирает скрипты страницы, не запуская их. Возвращает первую ошибку или пустую строку. */
export function broken(html: string) {
  for (const [, attrs, code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
    if (type && !/javascript$/.test(type)) continue;
    try { new Script(code); } catch (e: any) { return `${e.message} (${String(e.stack).split("\n").slice(0, 2).join(" ").slice(0, 300)})`; }
  }
  return "";
}
export function patch(html: string, edits: { find: string; replace: string }[]) {
  for (const { find, replace } of edits) if (find && html.split(find).length === 2) html = html.replace(find, () => replace);
  return html;
}

export async function crew(job: Job, mode: Power, rules: string, art: string) {
  const ai = new OpenAI({ maxRetries: 0, timeout: 5 * 60_000 }), s = store(), signal = AbortSignal.timeout(13 * 60_000), m = MODES[mode], light = MODES[1];
  const steps: Step[] = roles(job.crew!).map((name) => ({ name, state: "wait" }));
  let saving: Promise<unknown> = Promise.resolve(); // записи по очереди, чтобы старая не легла поверх новой
  const mark = (name: string, state: Step["state"]) => {
    steps.find((x) => x.name === name)!.state = state;
    const now = JSON.stringify(steps);
    saving = saving.then(() => s.set(`steps/${job.id}`, now)).catch(console.error);
  };
  const task = `Название: ${job.name}\n\nЗадание:\n${job.prompt}`;
  async function ask(name: string, strong: boolean, instructions: string, input: string, max: number, format?: typeof EDITS) {
    mark(name, "work");
    try {
      const stream = await ai.responses.create({ model: strong ? m.app : light.app, instructions, input, reasoning: { effort: "low" }, max_output_tokens: max, stream: true, ...(format ? { text: { format } } : {}) }, { signal });
      let out = "";
      for await (const e of stream) {
        if (e.type === "response.output_text.delta") out += e.delta;
        if (e.type === "response.completed" || e.type === "response.incomplete" || e.type === "response.failed") console.log("crew usage", job.crew, name, JSON.stringify(e.response.usage));
        if (e.type === "response.failed" || e.type === "response.incomplete" || e.type === "error") throw new Error(e.type);
      }
      if (!out.trim()) throw new Error("empty");
      mark(name, "done");
      return out;
    } catch (e) { mark(name, "fail"); throw e; }
  }

  try {
    const plan = await ask("План", true, PLAN + art, task, 6000), brief = `${task}\n\nОбщий план команды:\n${plan}`;
    const part = (name: string, what: string, strong: boolean, max: number) => ask(name, strong, `Ты в команде разработчиков, твоя роль: ${name}. ${what}\nРаботай строго по плану: те же id, классы и имена функций. Никаких внешних файлов и сетевых запросов. localStorage и cookies не используй.`, brief, max);
    let html: string;
    if (job.crew === 4) {
      const [look, code] = await Promise.all(Object.entries(SMALL).map(([n, w]) => part(n, w, true, 20_000)));
      const js = bare(code).replace(/^<script[^>]*>|<\/script>$/gi, "").replace(/<\/script/gi, "<\\/script");
      const base = page(look), at = base.toLowerCase().lastIndexOf("</body>"), cut = at < 0 ? base.length - 7 : at;
      html = `${base.slice(0, cut)}<script>\n${js}\n</script>\n${base.slice(cut)}`;
    } else {
      const names = Object.keys(PARTS), got = await Promise.allSettled(names.map((n) => part(n, PARTS[n], false, 10_000)));
      const ready = got.flatMap((g, i) => (g.status === "fulfilled" ? [`### ${names[i]}\n${bare(g.value)}`] : []));
      if (ready.length < 4) throw new Error("too few parts"); // без одной-двух частей сборщик справится сам
      html = page(await ask("Сборка", true, `${rules}\n${art}\nТы сборщик. Соедини части команды в одну законченную страницу, убери повторы и противоречия, недостающее допиши.`, `${brief}\n\nЧасти команды:\n${ready.join("\n\n")}`, 40_000));
    }
    // проверка: сначала разбор кода, потом правки; правка, после которой код сломан, не принимается
    for (let i = 0; i < 2; i++) {
      const bug = broken(html);
      if (i && !bug) break;
      const fixed = await ask("Проверка", true, CHECK, `${task}\n\n${bug ? `Скрипт не запускается, исправь первым делом: ${bug}\n\n` : ""}Страница:\n${html}`, 14_000, EDITS)
        .then((t) => patch(html, JSON.parse(t).edits), (e) => { console.error(e); return html; });
      if (bug || !broken(fixed)) html = fixed;
    }
    if (broken(html)) { mark("Проверка", "fail"); throw new Error("script broken"); }
    return page(html);
  } finally { await saving; }
}
