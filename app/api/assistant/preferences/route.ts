import {
  DEFAULT_ASSISTANT_PREFERENCES, validAssistantPreferences,
  type AssistantPreferences,
} from "@/lib/assistant-preferences";
import { ownerContext } from "@/lib/supabase/workspace";

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET() {
  const context = await ownerContext();
  if (context.status !== "ok") return reply({ message: "Masuk untuk membuka pengaturan asisten." }, 403);
  const result = await context.supabase.from("assistant_preferences")
    .select("display_name,tone,business_kind")
    .eq("business_id", context.business.id).eq("user_id", context.ownerId).maybeSingle();
  if (result.error) return reply({ message: "Pengaturan asisten belum dapat dimuat." }, 503);
  return reply({ preferences: result.data ?? DEFAULT_ASSISTANT_PREFERENCES });
}

export async function PUT(request: Request) {
  const context = await ownerContext();
  if (context.status !== "ok") return reply({ message: "Masuk untuk mengatur asisten." }, 403);
  let input: unknown;
  try { input = await request.json(); } catch { return reply({ message: "Pengaturan tidak valid." }, 400); }
  if (!validAssistantPreferences(input)) return reply({ message: "Periksa nama, gaya, dan jenis usaha." }, 400);
  const prefs: AssistantPreferences = {
    display_name: input.display_name.trim(),
    tone: input.tone,
    business_kind: input.business_kind,
  };
  const table = context.supabase.from("assistant_preferences");
  const current = await table.select("user_id")
    .eq("business_id", context.business.id).eq("user_id", context.ownerId).maybeSingle();
  if (current.error) return reply({ message: "Pengaturan belum dapat diperiksa." }, 503);
  const values = { ...prefs, updated_at: new Date().toISOString() };
  let result = current.data
    ? await table.update(values).eq("business_id", context.business.id).eq("user_id", context.ownerId)
    : await table.insert({ business_id: context.business.id, user_id: context.ownerId, ...values });
  if (result.error?.code === "23505" && !current.data)
    result = await table.update(values).eq("business_id", context.business.id).eq("user_id", context.ownerId);
  if (result.error) return reply({ message: "Pengaturan belum tersimpan." }, 503);
  return reply({ preferences: prefs });
}
