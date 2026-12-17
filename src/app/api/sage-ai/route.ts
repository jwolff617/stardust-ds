import type Anthropic from "@anthropic-ai/sdk";
import { anthropic, MODEL_CAPABLE, MODEL_FAST } from "@/lib/anthropic";
import { session, needLogin } from "@/lib/api";
import { getEntry, nameOf } from "@/lib/entries";
import { buildPrompt } from "@/lib/sage/prompt";
import { TOOLS, encode, runTool } from "@/lib/sage/tools";
import { safeTimeZone } from "@/lib/time-frames";

export const dynamic = "force-dynamic";

const MAX_TURNS = 6;
const DONE_TAG = "[Actions completed:";
const HISTORY = 20;

// One message to Sage. Streams Sage's words, with page directives slipped in.
export async function POST(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();

  const b = await request.json();
  const prompt = String(b.message ?? "").trim().slice(0, 20000);
  if (!prompt) return Response.json({ error: "Say something first." }, { status: 400 });
  const timeZone = safeTimeZone(b.timeZone);
  let conversationId: string | null = typeof b.conversationId === "string" ? b.conversationId : null;

  const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle();

  let history: Anthropic.MessageParam[] = [];
  if (conversationId) {
    const { data } = await supabase
      .from("messages")
      .select("role, content")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(HISTORY);
    history = (data ?? [])
      .reverse()
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    // The model needs to start on the user's turn.
    while (history.length && history[0].role !== "user") history.shift();
  } else {
    const { data } = await supabase.from("conversations").insert({ user_id: userId, title: prompt.slice(0, 60) }).select("id").single();
    conversationId = data?.id ?? null;
  }
  if (conversationId) await supabase.from("messages").insert({ conversation_id: conversationId, role: "user", content: prompt });

  // What's open, so "add to this" has a meaning.
  let open = "";
  if (typeof b.openId === "string") {
    const e = await getEntry(supabase, userId, b.openId);
    if (e) open = e.mine ? `their ${e.kind} "${e.title}" (${e.type}, ${e.ring}, ${e.timeFrame})${e.archived ? ", archived" : ""}` : `${e.author?.name}'s public note "${e.title}" (not theirs; read only)`;
  }
  const today = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date());
  const offset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value.replace("GMT", "") || "+00:00";
  const system = await buildPrompt(supabase, { name: nameOf(profile?.display_name), today, zone: `${timeZone}, UTC${offset}`, open });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (t: string) => controller.enqueue(encoder.encode(t));
      const ctx = { supabase, userId, timeZone, emit: (d: Parameters<typeof encode>[0]) => send(encode(d)) };
      let finalText = "";
      let usedTools = false;
      // What Sage actually did this turn. Saved with its reply (not shown), so on
      // the next message it can see that a save really happened.
      const done: string[] = [];
      try {
        let messages: Anthropic.MessageParam[] = [...history, { role: "user", content: prompt }];
        let model: string = MODEL_FAST;
        for (let turn = 0; turn < MAX_TURNS; turn++) {
          let turnText = "";
          const run = anthropic.messages.stream({
            model,
            max_tokens: 4096,
            ...(model === MODEL_FAST ? { output_config: { effort: "low" as const } } : {}),
            system,
            tools: TOOLS,
            messages,
          });
          run.on("text", (delta) => {
            turnText += delta;
            send(delta);
          });
          const msg = await run.finalMessage();
          const calls = msg.content.filter((c): c is Anthropic.ToolUseBlock => c.type === "tool_use");
          // Nothing at all from the fast model: try once on the capable one.
          if (model === MODEL_FAST && calls.length === 0 && !turnText.trim() && msg.stop_reason === "end_turn") {
            model = MODEL_CAPABLE;
            continue;
          }
          finalText += turnText;
          if (calls.length === 0) break;
          usedTools = true;
          const results: Anthropic.ToolResultBlockParam[] = [];
          for (const call of calls) {
            const out = await runTool(call.name, call.input as Record<string, unknown>, ctx);
            if (out.ok) done.push(`${call.name} ${JSON.stringify(Object.fromEntries(Object.entries(out).filter(([k]) => k !== "ok" && k !== "items")))}`);
            results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify(out), is_error: !out.ok });
          }
          messages = [...messages, { role: "assistant", content: msg.content }, { role: "user", content: results }];
        }
        if (!finalText.trim()) {
          finalText = usedTools ? "Done." : "Can you say that another way?";
          send(finalText);
        }
        if (conversationId) {
          const record = done.length ? `${finalText}\n\n${DONE_TAG} ${done.join("; ")}]` : finalText;
          await supabase.from("messages").insert({ conversation_id: conversationId, role: "assistant", content: record });
          await supabase.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
        }
      } catch (err) {
        send(`\n[Error: ${(err as Error).message}]`);
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "X-Conversation-Id": conversationId ?? "" },
  });
}
