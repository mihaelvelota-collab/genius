import type { Config } from "@netlify/functions";
import OpenAI from "openai";
import { authed, ID, type Job, release, store } from "../lib/common.mts";

const IMAGE_MODEL = "gpt-image-2.6-sunburst";
const APP_MODEL = "gpt-6.1-terra";
const SIZES: Record<string, string> = { square: "1024x1024", landscape: "1536x1024", portrait: "1024x1536" };
const APP_RULES = `Ты опытный разработчик. Сделай мини-приложение одним файлом HTML по заданию.
Ответь только кодом, от <!DOCTYPE html> до </html>, без пояснений и без Markdown.
Весь CSS и JavaScript внутри файла. Никаких внешних файлов, библиотек, шрифтов и сетевых запросов. Графику рисуй через CSS, SVG, canvas или символы Unicode.
Приложение работает в изолированном iframe: localStorage, cookie, alert, confirm, prompt и новые окна недоступны, не используй их.
Работает пальцем и мышью, на планшете, телефоне и компьютере, без прокрутки вбок; элементы управления не меньше 44px.
Игра должна быть законченной: полные правила, начало заново, понятный конец. Для игры на двоих добавь простого соперника-компьютера, если в задании не сказано иначе.
Интерфейс на языке задания, аккуратный и красивый. Проверь код на ошибки перед ответом.`;

const ai = () => new OpenAI({ maxRetries: 0, timeout: 12 * 60_000 }); // повтор стоил бы кредитов ещё раз

async function picture(prompt: string, size: string, quality: "high" | "medium") {
  const r = await ai().images.generate({ model: IMAGE_MODEL, prompt, size: size as any, quality, output_format: "jpeg", output_compression: 95 } as any);
  console.log("image usage", quality, size, JSON.stringify((r as any).usage));
  const b64 = (r as any).data?.[0]?.b64_json;
  if (!b64) throw new Error("no image");
  const id = crypto.randomUUID();
  await store().set(`img/${id}`, new Blob([Buffer.from(b64, "base64")]));
  return id;
}

async function code(job: Job) {
  const stream = await ai().responses.create({
    model: APP_MODEL, instructions: APP_RULES, input: `Название: ${job.name}\n\nЗадание:\n${job.prompt}`,
    reasoning: { effort: "low" }, max_output_tokens: 32000, stream: true,
  });
  let out = "";
  for await (const e of stream) {
    if (e.type === "response.output_text.delta") out += e.delta;
    if (e.type === "response.completed") console.log("app usage", JSON.stringify(e.response.usage));
    if (e.type === "response.failed" || e.type === "response.incomplete" || e.type === "error") throw new Error(e.type);
  }
  const a = out.search(/<!doctype html|<html/i), b = out.toLowerCase().lastIndexOf("</html>");
  if (a < 0 || b < a) throw new Error("no html");
  return out.slice(a, b + 7);
}

export default async (req: Request) => {
  if (!authed(req)) return;
  const { id } = await req.json().catch(() => ({}));
  if (!ID.test(id ?? "")) return;
  const s = store(), key = `job/${id}`;
  const job = (await s.get(key, { type: "json" })) as Job | null;
  if (!job || job.status !== "work") return;
  // повторный запуск той же задачи не должен платить дважды
  if (!(await s.set(`lock/${id}`, "1", { onlyIfNew: true })).modified) return;
  try {
    if (job.kind === "image") job.result = await picture(job.prompt, SIZES[job.size!] ?? SIZES.square, "high");
    else {
      const [html, icon] = await Promise.all([
        code(job),
        picture(`Иконка приложения «${job.name}»: ${job.icon || job.prompt.slice(0, 500)}. Один крупный выразительный объект, квадрат на весь кадр без рамки и скруглений, без текста, читается в маленьком размере.`, SIZES.square, "medium")
          .catch((e) => (console.error(e), null)),
      ]);
      await s.setJSON(`app/${id}`, { html }, { metadata: { name: job.name, icon, at: job.at } });
      job.result = id;
    }
    job.status = "done";
  } catch (err: any) {
    console.error(err);
    job.status = "error";
    job.error = err?.code === "moderation_blocked" || err?.status === 400
      ? "GPT отказался это делать. Попробуйте описать иначе." : "Не получилось создать. Лимит не потрачен, попробуйте ещё раз.";
    await release(job.kind, job.at).catch(console.error);
  }
  await s.setJSON(key, job);
};
export const config: Config = { path: "/api/work", method: "POST", background: true };
