import { describe, expect, it } from "vitest";
import { decodeEntities, htmlToText, looksLikeHtml } from "../core/html";

describe("htmlToText", () => {
  it("removes scripts, styles, and page chrome", () => {
    const html = `<!doctype html><html><head><style>.x{}</style><script>alert(1)</script></head>
      <body><nav>menu home</nav><main><p>Real content here</p></main><footer>copyright</footer></body></html>`;
    const text = htmlToText(html);
    expect(text).toContain("Real content here");
    expect(text).not.toContain("alert(1)");
    expect(text).not.toContain(".x{}");
    expect(text).not.toContain("menu home");
    expect(text).not.toContain("copyright");
  });

  it("converts headings and lists to markdown-ish text", () => {
    const html = "<h2>Strategy</h2><ul><li>Grow revenue</li><li>Cut costs</li></ul>";
    const text = htmlToText(html);
    expect(text).toContain("## Strategy");
    expect(text).toContain("- Grow revenue");
    expect(text).toContain("- Cut costs");
  });

  it("keeps link URLs inline", () => {
    const html = '<p>See <a href="https://example.com/report">the report</a> for details.</p>';
    const text = htmlToText(html);
    expect(text).toContain("the report (https://example.com/report)");
  });

  it("decodes entities", () => {
    expect(decodeEntities("R&amp;D &lt;profit&gt; &quot;Q3&quot; &#39;ok&#39;")).toBe(
      `R&D <profit> "Q3" 'ok'`
    );
    expect(decodeEntities("&#8212; dash &#x2014; emdash")).toBe("— dash — emdash");
  });

  it("collapses excessive blank lines", () => {
    const text = htmlToText("<div>a</div><div></div><div></div><div></div><div>b</div>");
    expect(text).toBe("a\n\nb");
    expect(text).not.toMatch(/\n{3,}/);
  });

  it("truncates long documents with a marker", () => {
    const html = `<p>${"word ".repeat(10000)}</p>`;
    const text = htmlToText(html, 500);
    expect(text.length).toBeLessThan(600);
    expect(text).toContain("[truncated]");
  });
});

describe("looksLikeHtml", () => {
  it("detects html documents", () => {
    expect(looksLikeHtml("<!doctype html><html>")).toBe(true);
    expect(looksLikeHtml("<HTML lang=en><body>x")).toBe(true);
    expect(looksLikeHtml("just plain text {json: true}")).toBe(false);
  });
});
