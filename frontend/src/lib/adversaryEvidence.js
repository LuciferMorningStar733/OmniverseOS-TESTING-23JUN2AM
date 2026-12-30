export function critiqueText(data, phase) {
  if (data?.schema !== 1 || data.phase !== phase) throw Error("Unverified analysis");
  if (data.status === "unavailable" && data.text === null) return null;
  if (data.status !== "analysis" || typeof data.text !== "string" || !data.text.trim() || data.text.length > 10000)
    throw Error("Unverified analysis");
  return data.text;
}
export function historyResult(messages) {
  if (!Array.isArray(messages)) throw Error("Invalid history");
  const matches = (role, section) => messages.filter(m => m?.role === role && (!section || m.meta?.section === section));
  const find=(role,section)=>matches(role,section)[0];
  const idea = find("user")?.content;
  const attack = find("assistant", "attack");
  const survive = find("assistant", "survive");
  const valid = (v, max) => typeof v === "string" && v.trim() && v.length <= max;
  if (!valid(idea, 5000)) return null;
  const a = valid(attack?.content, 10000) ? attack.content : "";
  const b = valid(survive?.content, 10000) ? survive.content : "";
  return {idea, attack:a, survive:b, verified: Boolean(a && b && matches("user").length===1 && matches("assistant","attack").length===1 && matches("assistant","survive").length===1 && attack.meta?.schema === 1 && survive.meta?.schema === 1)};
}
