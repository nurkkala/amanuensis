import { activityOf, assessmentOf } from "./curriculum.js";

export const rolePattern = /[\p{L}\p{N}][\p{L}\p{M}\p{N} ’'\-]{0,31}/u.source;
export const validRole = new RegExp("^" + rolePattern + "$", "u");
export const roles = [
  "Preface",
  "Prologue",
  "Introduction",
  "Orientation",
  "Appendix",
  "Reference",
  "Instructor Note",
  "Section",
];
type Attributes = { classes: string[]; kv: [string, string][] };

export function sectionRole({ classes, kv }: Attributes) {
  if (!classes.includes("unnumbered")) return "";
  if (classes.includes("instructor")) return "Instructor Note";
  const label = kv.find(([key]) => key === "section-role")?.[1]?.trim();
  return label && validRole.test(label) ? label : "Section";
}

export function roleAttributes<T extends Attributes>(attrs: T, role: string) {
  const classes = attrs.classes.filter((c) => c !== "unnumbered" && c !== "instructor");
  const kv = attrs.kv.filter(([key]) => key !== "section-role");
  if (role) classes.push("unnumbered");
  if (role === "Instructor Note") classes.push("instructor");
  else if (role && role !== "Section") kv.push(["section-role", role]);
  return { ...attrs, classes, kv };
}

export function sectionTone(attrs: Attributes) {
  if (attrs.classes.includes("instructor")) return "instructor";
  if (sectionRole(attrs)) return "supplement";
  if (assessmentOf(attrs.classes)) return "assessment";
  return activityOf(attrs.classes) ? "practice" : "structure";
}

export function sectionHint(label: string, attrs: Attributes) {
  const role = sectionRole(attrs);
  if (role === "Instructor Note") return "Unnumbered instructor material. Hidden in student editions.";
  if (role) return role + " · Unnumbered. Leaves the surrounding sequence unchanged.";
  if (assessmentOf(attrs.classes) || activityOf(attrs.classes))
    return label + " · Numbered separately within its parent section.";
  return label + " · Numbered by heading depth and position.";
}

export function rolePrefix(attrs: Attributes, title: string) {
  const role = sectionRole(attrs);
  if (!role || role === "Section" || title.toLowerCase().startsWith(role.toLowerCase())) return "";
  return role + ": ";
}
