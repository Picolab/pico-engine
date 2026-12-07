import * as React from "react";

/**
 * Read named fields from a schema try form (query args or event attrs).
 *
 * Text is sent as typed, the way HTTP sends it, so a digit string such as an
 * 18-digit id stays a string instead of becoming a lossy number (#627).
 * Typed fields convert: Number inputs to numbers, the Boolean select to
 * true/false, Map/Array textareas from JSON. A text field whose value looks
 * like a JSON map or array (starts with { or [) is parsed too, so untyped
 * attrs can still be given structure.
 */
export function serializeFormAttrsOrArgs(e: React.FormEvent<HTMLFormElement>) {
  const form = e.currentTarget;
  const attrs: { [name: string]: unknown } = {};
  for (let i = 0; i < form.elements.length; i++) {
    const elm = form.elements[i] as
      | HTMLInputElement
      | HTMLSelectElement
      | HTMLTextAreaElement
      | null;
    if (elm && elm.name) {
      const val = elm.value;
      if (val === "") continue;
      attrs[elm.name] = convertFieldValue(elm, val);
    }
  }
  return attrs;
}

function convertFieldValue(
  elm: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  val: string
): unknown {
  if (elm instanceof HTMLInputElement && elm.type === "number") {
    return Number(val);
  }
  if (elm instanceof HTMLSelectElement && (val === "true" || val === "false")) {
    return val === "true";
  }
  if (elm instanceof HTMLTextAreaElement || /^\s*[{[]/.test(val)) {
    try {
      return JSON.parse(val);
    } catch {
      // not JSON: send the text as typed
    }
  }
  return val;
}
