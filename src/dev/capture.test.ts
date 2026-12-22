import { Window } from "happy-dom";
import { expect, it } from "vitest";
import { captureStructure } from "./capture";

const PAGE = "https://www.erome.com/a/Xy12abCD";
const HTML = `<html><head><title>Secret title</title><meta name="csrf-token" content="tok-secret">
<link rel="next" href="/explore?page=2"></head>
<body class="logged-in secretname-theme">
<a href="/secretname" title="Secret title">Secret name</a>
<a id="save-collection-Xy12abCD" class="save-collection" data-target="#dialogModal">Save</a>
<a href="/search?q=hidden%20words">hidden words</a>
<div class="modal">
  <input type="checkbox" class="checkbox-collection" data-collection="c998877" data-album="Xy12abCD" checked>
  <input type="checkbox" class="checkbox-collection" data-collection="c112233" data-album="Xy12abCD">
  <input type="checkbox" class="checkbox-collection" data-collection="c445566" data-album="Xy12abCD">
</div>
<div id="QwErTySecret"><div id="1" class="media-group"></div></div>
<div id="album-7654321" class="album" data-id="7654321"></div>
<img src="https://cdn.invalid/secret.jpg" alt="Secret title">
<script>var secretVariable = 1;</script>
</body></html>`;

it("keeps the structure and drops everything that could name an album, person or collection", () => {
  const window = new Window();
  const page = new window.DOMParser().parseFromString(HTML, "text/html");
  const text = captureStructure(page as unknown as Document, PAGE);
  expect(text).not.toMatch(/secret|hidden|xy12|998877|112233|7654321|cdn\.invalid|tok-/i);
  expect(text).toContain("page /a/*");
  expect(text).toContain("a#save-collection-*.save-collection[data-target=#dialogModal] (text)");
  expect(text).toContain("a[href=/search?q=*] (text)");
  expect(text).toContain("link[rel=next href=/explore?page=*]");
  expect(text).toContain("div#album-<number>.album[data-id=<number>]");
  expect(text).toMatch(/div#\*\n\s+div#N\.media-group/);
  expect(text).toMatch(/2 times:\n\s+input\.checkbox-collection\[type=checkbox data-collection/);
  expect(text).toContain("checked :checked]");
});
