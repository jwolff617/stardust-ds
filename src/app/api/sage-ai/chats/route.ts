import { session, needLogin } from "@/lib/api";

export const dynamic = "force-dynamic";

const DONE = /\n*\[Actions completed:[\s\S]*$/;

// GET: your recent Sage chats. GET ?id=...: one chat's messages, oldest first.
export async function GET(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    const { data } = await supabase.from("conversations").select("id, title, updated_at").eq("user_id", userId).order("updated_at", { ascending: false }).limit(20);
    return Response.json(data ?? []);
  }
  const { data } = await supabase.from("messages").select("role, content, created_at").eq("conversation_id", id).order("created_at", { ascending: true }).limit(200);
  return Response.json(
    (data ?? []).filter((m) => m.role === "user" || m.role === "assistant").map((m) => ({ role: m.role, text: String(m.content).replace(DONE, "") })),
  );
}
