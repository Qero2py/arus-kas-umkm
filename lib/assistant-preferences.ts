export type AssistantTone = "friendly" | "concise" | "formal";
export type AssistantBusinessKind = "general" | "retail" | "food" | "service";
export type AssistantPreferences = {
  display_name: string;
  tone: AssistantTone;
  business_kind: AssistantBusinessKind;
};

export const DEFAULT_ASSISTANT_PREFERENCES: AssistantPreferences = {
  display_name: "Arus",
  tone: "friendly",
  business_kind: "general",
};

export function validAssistantPreferences(value: unknown): value is AssistantPreferences {
  if (!value || typeof value !== "object") return false;
  const prefs = value as Record<string, unknown>;
  return typeof prefs.display_name === "string"
    && prefs.display_name.trim().length >= 2
    && prefs.display_name.trim().length <= 24
    && !/[\x00-\x1f\x7f]/.test(prefs.display_name)
    && (prefs.tone === "friendly" || prefs.tone === "concise" || prefs.tone === "formal")
    && (prefs.business_kind === "general" || prefs.business_kind === "retail"
      || prefs.business_kind === "food" || prefs.business_kind === "service");
}
