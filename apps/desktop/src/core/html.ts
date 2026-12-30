const DROP_BLOCKS = [
  "script",
  "style",
  "noscript",
  "nav",
  "header",
  "footer",
  "aside",
  "form",
  "svg",
  "iframe",
].join("|");

const BLOCK_TAGS = [
  "p",
  "div",
  "section",
  "article",
  "li",
  "tr",
  "table",
  "blockquote",
  "ul",
  "ol",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
].join("|");

/**
 * Converts fetched HTML into compact readable text for LLM consumption.
 * Removes scripts/styles/chrome, turns headings into markdown, keeps
 * link URLs inline, decodes entities, and collapses whitespace.
 */
export function htmlToText(html: string, maxLength = 12000): string {
  let text = html;
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(new RegExp(`<(${DROP_BLOCKS})[\\s>][\\s\\S]*?</\\1>`, "gi"), " ");
  text = text.replace(/<(br|hr)\s*\/?>/gi, "\n");
  text = text.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level, inner) => {
    const hashes = "#".repeat(Number(level));
    return `\n${hashes} ${stripTags(inner)}\n`;
  });
  text = text.replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, inner) => {
    const label = stripTags(inner).trim();
    if (!label) return "";
    if (href === label || /^#/.test(String(href))) return label;
    return `${label} (${href})`;
  });
  text = text.replace(/<li[^>]*>/gi, "- ");
  text = text.replace(new RegExp(`</?(${BLOCK_TAGS})[^>]*>`, "gi"), "\n");
  text = text.replace(/<[^>]+>/g, " ");
  text = decodeEntities(text);
  text = text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line, i, lines) => line !== "" || (i > 0 && lines[i - 1] !== ""))
    .join("\n");
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  if (text.length > maxLength) {
    return `${text.slice(0, maxLength)}\n\n[truncated]`;
  }
  return text;
}

export function looksLikeHtml(body: string): boolean {
  const head = body.slice(0, 1000).trim().toLowerCase();
  return head.startsWith("<!doctype html") || head.includes("<html") || head.includes("<body");
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ""));
}

export function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, code) => {
      const n = parseInt(code, 16);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    });
}
