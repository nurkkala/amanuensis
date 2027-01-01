// @vitest-environment jsdom
// What a model writes is shown as HTML, so nothing in it may ask another site for anything.
import { describe, expect, it } from "vitest";
import { markdownHtml } from "../components/common";

const html = (text: string) => markdownHtml(text);

describe("a model's reply", () => {
  it("shows the address of a picture on the web, with a button, in place of the picture", () => {
    const out = html('See ![a **map**](https://e.org/a.png?words=secret "Title") here.');
    expect(out).not.toContain("<img");
    expect(out).toContain("https://e.org/a.png?words=secret");
    expect(out).toContain('data-show-picture="https://e.org/a.png?words=secret"');
  });

  it("knows a web address however it is written", () => {
    for (const src of ["//e.org/a.png", "HTTPS://e.org/a.png", "https:\\\\e.org/a.png", "/\\e.org/a.png", " https://e.org/a.png", "ht\ntps://e.org/a.png"]) {
      const out = html(`<img src="${src}">`);
      expect(out, src).not.toContain("<img");
      expect(out, src).toMatch(/data-show-picture="https?:\/\/e\.org\/a\.png"/);
    }
  });

  it("has nothing else that loads by itself", () => {
    const u = "https://e.org/x";
    const out = html(
      `<style>@import url(${u});</style><p style="background:url(${u})">One</p><p style="background:u\\72l(${u})">Two</p><p style="background:image-set('${u}' 1x)">Three</p>` +
        `<video src="${u}" poster="${u}"></video><audio src="${u}"></audio><picture><source srcset="${u}"><img src="data:image/png;base64,AA" srcset="${u} 2x"></picture>` +
        `<svg><image href="${u}"/><use href="${u}#a"/><rect fill="url(${u}#a)"/></svg><table background="${u}"><tr><td>Four</td></tr></table><input type="image" src="${u}">`,
    );
    for (const word of ["One", "Two", "Three", "Four"]) expect(out).toContain(word);
    expect(out).not.toContain("e.org");
  });

  it("keeps links, equations, tables, checklists and pictures that need no request elsewhere", () => {
    const out = html("[a link](https://e.org/) and $\\sqrt{x^2}$\n\n- [x] done\n\n| a |\n| --- |\n| b |\n\n![dot](data:image/png;base64,AA)");
    expect(out).toContain('href="https://e.org/"');
    expect(out).toContain('class="katex"');
    expect(out).toMatch(/style="[^"]*height/);
    expect(out).toContain("<svg");
    expect(out).toContain('type="checkbox"');
    expect(out).toContain("<table>");
    expect(out).toContain('src="data:image/png;base64,AA"');
  });
});
