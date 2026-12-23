import type { Config } from "@netlify/functions";
import OpenAI from "openai";
import { authed, fail, LOCKED, MODES, PER_MESSAGE, power, short, spend } from "../lib/common.mts";

const INSTRUCTIONS = `Тебя зовут Genius. Ты дружелюбный чат-бот на базе модели GPT от OpenAI.
Отвечай на языке собеседника, ясно и по делу. Пиши обычным текстом, без Markdown-разметки.
Ты видишь присланные фото, PDF и текстовые файлы. Видео приходит как несколько кадров без звука: говори об этом, если спрашивают про звук.
Инструмент create_image рисует новую картинку по описанию (лимит 2 за 30 минут). Изменить присланное фото он не может.
Инструмент create_app делает мини-приложение или игру на HTML с названием и иконкой и сам ставит на рабочий стол внутри Genius (лимит 1 за 5 минут). На главный экран самого устройства ты ничего поставить не можешь.
Вызывай инструмент только когда просят создать картинку или приложение. Перед вызовом напиши одно короткое предложение о том, что делаешь. Не говори, что уже готово: результат появится в чате сам.`;

const RICH = `
Сейчас включён режим 50, самый сильный. Думай глубже. Для create_image и create_app пиши очень подробное описание: художественный замысел, композиция, свет, материалы, палитра, детали, движение. Не выдумывай того, что противоречит просьбе.`;

const tool = (name: string, description: string, properties: Record<string, object>) => ({
  type: "function" as const, name, description, strict: true,
  parameters: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
});
const TOOLS = [
  tool("create_image", "Нарисовать новую картинку", {
    prompt: { type: "string", description: "Подробное описание картинки: сюжет, стиль, свет, композиция" },
    size: { type: "string", enum: ["square", "landscape", "portrait"] },
  }),
  tool("create_app", "Создать мини-приложение или игру", {
    name: { type: "string", description: "Короткое название, до 20 символов, как просил пользователь" },
    prompt: { type: "string", description: "Полное техническое задание: что делает, правила, управление, вид" },
    icon: { type: "string", description: "Описание картинки для иконки, со всеми пожеланиями пользователя" },
  }),
];

const str = (s: unknown, max: number): s is string => typeof s === "string" && s.length > 0 && s.length <= max;
function part(f: any) {
  if (f?.type === "image" && str(f.data, 3_000_000) && /^data:image\/(jpeg|png|webp);base64,/.test(f.data))
    return { type: "input_image", image_url: f.data, detail: "auto" };
  if (f?.type === "pdf" && str(f.data, 4_500_000) && f.data.startsWith("data:application/pdf;base64,") && str(f.name, 200))
    return { type: "input_file", filename: f.name, file_data: f.data };
  if (f?.type === "text" && str(f.text, 60_000) && str(f.name, 200))
    return { type: "input_text", text: `Файл «${f.name}»:\n${f.text}` };
  return null;
}
function convert(m: any) {
  if (m?.role === "assistant" && str(m.content, 12000)) return { role: "assistant", content: m.content };
  if (m?.role !== "user" || !str(m.content, 12000)) return null;
  const files = Array.isArray(m.files) ? m.files.slice(0, 12).map(part) : [];
  if (files.includes(null)) return null;
  return files.length ? { role: "user", content: [{ type: "input_text", text: m.content }, ...files] } : { role: "user", content: m.content };
}

export default async (req: Request) => {
  if (!authed(req)) return LOCKED();
  const body = await req.json().catch(() => null);
  const input = Array.isArray(body?.messages) ? body.messages.slice(-20).map(convert) : [];
  if (!input.length || input.includes(null) || input.at(-1).role !== "user") return fail("Некорректное сообщение.", 400);
  if (!process.env.OPENAI_API_KEY) return fail("GPT ещё не подключён к сайту.", 503);

  const mode = power(body.power), m = MODES[mode];
  const poor = mode === 50 ? await short("chat", PER_MESSAGE) : null;
  if (poor) return fail(poor, 429);

  try {
    let out = 0, counted = mode !== 50;
    // если ответ остановили, точного счёта нет: берём оценку по длине текста
    const guess = () => input.reduce((n: number, x: any) => n + (typeof x.content === "string" ? x.content.length / 3
      : x.content.reduce((k: number, c: any) => k + (c.text ? c.text.length / 3 : 1000), 0)), 800) + out / 3;
    const count = async (n: number) => { if (!counted) { counted = true; await spend("chat", Math.min(n, PER_MESSAGE)).catch(console.error); } };
    const stream = await new OpenAI().responses.create({
      model: m.chat, instructions: INSTRUCTIONS + (mode === 50 ? RICH : ""), ...(m.effort ? { reasoning: { effort: m.effort } } : {}), input, tools: TOOLS, parallel_tool_calls: false,
      max_output_tokens: m.chatMax, stream: true,
    });
    const enc = new TextEncoder();
    return new Response(
      new ReadableStream({
        async start(c) {
          const send = (o: object) => c.enqueue(enc.encode(JSON.stringify(o) + "\n"));
          try {
            for await (const e of stream) {
              if (e.type === "response.output_text.delta") { out += e.delta.length; send({ text: e.delta }); }
              if ((e.type === "response.completed" || e.type === "response.incomplete") && e.response.usage) await count(e.response.usage.total_tokens);
              if (e.type === "response.output_item.done" && e.item.type === "function_call")
                send({ tool: e.item.name, args: JSON.parse(e.item.arguments) });
              if (e.type === "response.failed" || e.type === "error") throw new Error("generation failed");
            }
          } catch (err) {
            console.error(err);
            try { send({ error: "Ответ прервался. Попробуйте ещё раз." }); } catch {}
          }
          await count(guess());
          try { c.close(); } catch {}
        },
        async cancel() { stream.controller.abort(); await count(guess()); },
      }),
      { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } },
    );
  } catch (err) {
    console.error(err);
    return fail("GPT сейчас не отвечает. Попробуйте ещё раз.", 502);
  }
};
export const config: Config = {
  path: "/api/chat", method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 12 },
};
