import type { MediaType } from "@/models/Message";
import type { TemplateVariable } from "@/models/FollowUpPlan";
import { resolveVariable, type LeadLike } from "./personalise";

/** Reads WhatsApp message templates as Meta returns them, and fills them in for one person. */

interface RawButton {
  type?: string;
  text?: string;
  url?: string;
  phone_number?: string;
}
interface RawComponent {
  type?: string;
  format?: string;
  text?: string;
  buttons?: RawButton[];
}

export interface ParsedTemplate {
  headerText?: string;
  headerMedia?: MediaType;
  body: string;
  footer?: string;
  buttons: { type: string; text: string }[];
  /** Everything that must be filled in, e.g. "body:1" or "header:name". */
  variableKeys: string[];
  /** Set when the template needs something this CRM cannot fill in. */
  unsupported?: string;
}

const PLACEHOLDER = /\{\{\s*([\w]+)\s*\}\}/g;
const names = (text = "") => [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))];

export function parseTemplate(components: unknown[]): ParsedTemplate {
  const list = (components ?? []) as RawComponent[];
  const find = (t: string) => list.find((c) => c.type?.toUpperCase() === t);
  const header = find("HEADER");
  const body = find("BODY");
  const format = header?.format?.toUpperCase();
  const buttons = find("BUTTONS")?.buttons ?? [];

  const out: ParsedTemplate = {
    body: body?.text ?? "",
    footer: find("FOOTER")?.text,
    buttons: buttons.map((b) => ({ type: (b.type ?? "").toUpperCase(), text: b.text ?? "" })),
    variableKeys: [],
  };

  if (format === "TEXT") {
    out.headerText = header?.text ?? "";
    out.variableKeys.push(...names(header?.text).map((n) => `header:${n}`));
  } else if (format === "IMAGE" || format === "VIDEO" || format === "DOCUMENT") {
    out.headerMedia = format.toLowerCase() as MediaType;
  } else if (format) {
    out.unsupported = `This template has a ${format.toLowerCase()} header, which the CRM does not support.`;
  }
  out.variableKeys.push(...names(body?.text).map((n) => `body:${n}`));

  if (buttons.some((b) => names(b.url).length > 0)) {
    out.unsupported = "This template has a button link that changes per person, which the CRM does not support.";
  }
  const plain = new Set(["QUICK_REPLY", "URL", "PHONE_NUMBER"]);
  const special = buttons.find((b) => !plain.has((b.type ?? "").toUpperCase()));
  if (special) out.unsupported = "This template has a special button, which the CRM does not support.";
  if (["CAROUSEL", "LIMITED_TIME_OFFER"].some((t) => find(t))) {
    out.unsupported = "This is a carousel or offer template, which the CRM does not support.";
  }
  return out;
}

export interface HeaderFile {
  type: MediaType;
  metaMediaId?: string;
  link?: string;
  fileName?: string;
}

/** WhatsApp rejects variables holding new lines, tabs or more than four spaces in a row. */
const cleanValue = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();

export type BuildResult =
  | { ok: true; components: unknown[]; preview: string }
  | { ok: false; reason: string };

export function buildTemplate(
  parsed: ParsedTemplate,
  variables: TemplateVariable[],
  lead: LeadLike,
  file?: HeaderFile
): BuildResult {
  if (parsed.unsupported) return { ok: false, reason: parsed.unsupported };

  const values = new Map<string, string>();
  for (const key of parsed.variableKeys) {
    const v = variables.find((x) => x.key === key);
    const value = v ? cleanValue(resolveVariable(v.source, v.text, lead)) : "";
    if (!value) return { ok: false, reason: `Fill in {{${key.split(":")[1]}}} in the ${key.split(":")[0]}` };
    values.set(key, value);
  }

  const parameters = (part: "header" | "body") =>
    parsed.variableKeys
      .filter((k) => k.startsWith(`${part}:`))
      .map((k) => {
        const name = k.slice(part.length + 1);
        // {{1}} is positional; {{first_name}} must be sent with its name
        return /^\d+$/.test(name)
          ? { order: Number(name), parameter: { type: "text", text: values.get(k) } }
          : { order: 0, parameter: { type: "text", parameter_name: name, text: values.get(k) } };
      })
      .sort((a, b) => a.order - b.order)
      .map((x) => x.parameter);

  const components: unknown[] = [];
  if (parsed.headerMedia) {
    if (!file || (!file.metaMediaId && !file.link)) return { ok: false, reason: `This template needs a ${parsed.headerMedia === "document" ? "PDF" : parsed.headerMedia}` };
    if (file.type !== parsed.headerMedia) return { ok: false, reason: `This template needs a ${parsed.headerMedia === "document" ? "PDF" : parsed.headerMedia}, not a ${file.type}` };
    const media: Record<string, string> = file.metaMediaId ? { id: file.metaMediaId } : { link: file.link! };
    if (file.type === "document" && file.fileName) media.filename = file.fileName;
    components.push({ type: "header", parameters: [{ type: file.type, [file.type]: media }] });
  } else {
    const header = parameters("header");
    if (header.length) components.push({ type: "header", parameters: header });
  }
  const body = parameters("body");
  if (body.length) components.push({ type: "body", parameters: body });

  const fill = (part: string, text: string) =>
    text.replace(PLACEHOLDER, (_m, name: string) => values.get(`${part}:${name}`) ?? "");
  const preview = [parsed.headerText ? fill("header", parsed.headerText) : "", fill("body", parsed.body), parsed.footer ?? ""]
    .filter(Boolean)
    .join("\n\n");
  return { ok: true, components, preview };
}
