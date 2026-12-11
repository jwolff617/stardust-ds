import { createClient } from "@/lib/supabase/server";
import { stardustDefinitions } from "@/lib/dictionary";

const PAGE_SIZE = 12;

// The Stardust Dictionary, a page at a time, for the Dictionary popup.
// ?letter=B jumps to the page where B starts. Open to everyone.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const letter = (searchParams.get("letter") ?? "").trim().toUpperCase().slice(0, 1);
  const supabase = await createClient();
  const all = await stardustDefinitions(supabase);
  const totalPages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  let page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  if (letter) {
    const i = all.findIndex((d) => d.term.toUpperCase().replace(/^THE\s+/, "") >= letter);
    page = i < 0 ? totalPages : Math.floor(i / PAGE_SIZE) + 1;
  }
  page = Math.min(page, totalPages);
  const items = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return Response.json({ items, page, totalPages });
}
