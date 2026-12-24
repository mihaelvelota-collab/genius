import type { Config } from "@netlify/functions";
import OpenAI from "openai";
import { crew } from "../lib/crew.mts";
import { auth, budget, ID, type Job, MODES, type Power, power, refund, release, spend, store } from "../lib/common.mts";

const SIZES: Record<string, string> = { square: "1024x1024", landscape: "1536x1024", portrait: "1024x1536" };
const BIG: Record<string, string> = { square: "2048x2048", landscape: "2048x1152", portrait: "1152x2048" };
const APP_RULES = `Ты опытный разработчик. Сделай мини-приложение одним файлом HTML по заданию.
Ответь только кодом, от <!DOCTYPE html> до </html>, без пояснений и без Markdown.
Весь CSS и JavaScript внутри файла. Никаких внешних файлов, библиотек, шрифтов и сетевых запросов. Графику рисуй через CSS, SVG, canvas или символы Unicode.
Приложение работает в изолированном iframe: localStorage, cookie, alert, confirm, prompt и новые окна недоступны, не используй их.
Работает пальцем и мышью, на планшете, телефоне и компьютере, без прокрутки вбок; элементы управления не меньше 44px.
Игра должна быть законченной: полные правила, начало заново, понятный конец. Для игры на двоих добавь простого соперника-компьютера, если в задании не сказано иначе.
Интерфейс на языке задания, аккуратный и красивый. Проверь код на ошибки перед ответом.`;

const ART = `
Это режим максимального качества: результат должен выглядеть как работа сильной студии.
Сначала реши художественную идею из самой темы: своя палитра, шрифты с характером из системных, одна главная сцена на первом экране. Избегай шаблонов: одинаковые карточки, фиолетовые градиенты, эмодзи вместо иконок, пустые лозунги.
Рисуй детально: свет с одной стороны, тени, слои глубины, материалы, узнаваемые формы. Движение плавное, на requestAnimationFrame, с уважением к prefers-reduced-motion.
У игры: меню, плавное управление, отклик на каждое действие, звуки через Web Audio после первого касания с кнопкой выключения, нарастающая сложность, счёт, экран конца. У сайта: полная страница от шапки до подвала, настоящие тексты, рабочие элементы.
Одна ошибка в скрипте портит всё: перепроверь логику, границы и размеры экрана от 360px.`;

const ai = () => new OpenAI({ maxRetries: 0, timeout: 12 * 60_000 }); // повтор стоил бы кредитов ещё раз

async function picture(uid: string, prompt: string, shape: string, mode: Power, icon = false) {
  const m = MODES[mode], quality = icon ? m.icon : m.quality;
  const make = (size: string) => ai().images.generate({ model: m.image, prompt, size, quality, output_format: "jpeg", output_compression: 95 } as any);
  const base = SIZES[shape] ?? SIZES.square;
  const r = m.big && !icon
    ? await make(BIG[shape] ?? BIG.square).catch((e) => { // большой размер не принят: берём обычный
        if (e?.status === 400 && (e.param === "size" || /size|resolution/i.test(e.message ?? ""))) return make(base);
        throw e;
      })
    : await make(base);
  const usage = (r as any).usage;
  console.log("image usage", mode, quality, JSON.stringify(usage));
  if (mode === 50) await spend("make", usage?.total_tokens ?? 8000);
  const b64 = (r as any).data?.[0]?.b64_json;
  if (!b64) throw new Error("no image");
  const id = crypto.randomUUID();
  await store().set(`img/${id}`, new Blob([Buffer.from(b64, "base64")]), { metadata: { uid } });
  return id;
}

async function code(job: Job, mode: Power) {
  const m = MODES[mode], room = mode === 50 ? Math.min(40_000, (await budget()).make - 5000) : 32_000;
  const stream = await ai().responses.create({
    model: m.app, instructions: APP_RULES + (mode === 50 ? ART : ""), input: `Название: ${job.name}\n\nЗадание:\n${job.prompt}`,
    reasoning: { effort: m.appEffort }, max_output_tokens: Math.max(8000, room), stream: true,
  });
  let out = "";
  for await (const e of stream) {
    if (e.type === "response.output_text.delta") out += e.delta;
    if (e.type === "response.completed" || e.type === "response.incomplete" || e.type === "response.failed") {
      console.log("app usage", mode, JSON.stringify(e.response.usage));
      if (mode === 50) await spend("make", e.response.usage?.total_tokens ?? out.length / 3);
    }
    if (e.type === "response.failed" || e.type === "response.incomplete" || e.type === "error") throw new Error(e.type);
  }
  const a = out.search(/<!doctype html|<html/i), b = out.toLowerCase().lastIndexOf("</html>");
  if (a < 0 || b < a) throw new Error("no html");
  return out.slice(a, b + 7);
}

export default async (req: Request) => {
  const user = await auth(req);
  if (!user) return;
  const { id } = await req.json().catch(() => ({}));
  if (!ID.test(id ?? "")) return;
  const s = store(), key = `job/${id}`;
  const job = (await s.get(key, { type: "json" })) as Job | null;
  if (!job || job.uid !== user.id || job.status !== "work") return;
  // повторный запуск той же задачи не должен платить дважды
  if (!(await s.set(`lock/${id}`, "1", { onlyIfNew: true })).modified) return;
  const mode = power(job.power);
  try {
    if (job.kind === "image") job.result = await picture(job.uid, job.prompt, job.size!, mode);
    else {
      const [html, icon] = await Promise.all([
        job.crew ? crew(job, mode, APP_RULES, ART) : code(job, mode),
        picture(job.uid, `Иконка приложения «${job.name}»: ${job.icon || job.prompt.slice(0, 500)}. Один крупный выразительный объект, квадрат на весь кадр без рамки и скруглений, без текста, читается в маленьком размере.`, "square", mode, true)
          .catch((e) => (console.error(e), null)),
      ]);
      await s.setJSON(`u/${job.uid}/app/${id}`, { html }, { metadata: { name: job.name, icon, at: job.at } });
      job.result = id;
    }
    job.status = "done";
  } catch (err: any) {
    console.error(err);
    job.status = "error";
    job.error = err?.code === "moderation_blocked" || err?.status === 400
      ? "GPT отказался это делать. Попробуйте описать иначе." : "Не получилось создать. Лимит и поинты не потрачены, попробуйте ещё раз.";
    await release(job.kind, job.at, job.uid, job.tier).catch(console.error);
    if (job.crew === 10) await release("crew", job.at, job.uid, job.tier).catch(console.error);
    await refund(job).catch(console.error);
  }
  await s.setJSON(key, job);
};
export const config: Config = { path: "/api/work", method: "POST", background: true };
