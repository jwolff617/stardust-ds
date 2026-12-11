import { createClient } from "@/lib/supabase/server";
import { safeTimeZone } from "@/lib/time-frames";

// Every API route starts here: the database client and who's signed in.
export async function session() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

export const needLogin = () => Response.json({ error: "Log in first." }, { status: 401 });

export function reply<T>(r: { ok: true; value: T } | { ok: false; error: string }) {
  return r.ok ? Response.json(r.value ?? { ok: true }) : Response.json({ error: r.error }, { status: 400 });
}

export const tzOf = (request: Request) => safeTimeZone(request.headers.get("x-time-zone"));
