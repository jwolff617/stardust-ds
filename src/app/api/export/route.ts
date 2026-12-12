import { session, needLogin } from "@/lib/api";
import { safeTimeZone } from "@/lib/time-frames";
import { exportMine } from "@/lib/entries";

// Every card you wrote, open and archived, as one readable text file.
export async function GET(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const text = await exportMine(supabase, userId, safeTimeZone(new URL(request.url).searchParams.get("tz")));
  const day = new Date().toISOString().slice(0, 10);
  return new Response(text, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="stardust-cards-${day}.md"`,
      "Cache-Control": "no-store",
    },
  });
}
