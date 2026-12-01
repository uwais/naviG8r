import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { indiaToUsHref, usToIndiaHref } from "./marketRedirect.js";

const here = dirname(fileURLToPath(import.meta.url));

test("India page sends a US preference to apex with ?market=us so nginx cannot geo-bounce it", () => {
  assert.equal(indiaToUsHref("us", ""), "/?market=us");
  assert.equal(indiaToUsHref("us", "in"), "/?market=us");
  assert.equal(indiaToUsHref("", "us"), "/?market=us");
  assert.equal(indiaToUsHref("", "in"), "");
  assert.equal(indiaToUsHref("", ""), "");
  assert.equal(indiaToUsHref("in", "us"), "");
});

test("US apex sends an India preference to /in/ with ?market=in", () => {
  assert.equal(usToIndiaHref("in", "", true), "/in/?market=in");
  assert.equal(usToIndiaHref("", "in", true), "/in/?market=in");
  assert.equal(usToIndiaHref("", "us", true), "");
  assert.equal(usToIndiaHref("", "in", false), "");
  assert.equal(usToIndiaHref("us", "in", true), "");
});

test("India inline script writes the US cookie and uses ?market=us before leaving /in/", () => {
  const html = readFileSync(join(here, "../in/index.html"), "utf8");
  assert.match(html, /navig8r_market=us;path=\//);
  assert.match(html, /location\.replace\("\/\?market=us"\)/);
  assert.doesNotMatch(html, /location\.replace\("\/"\)/);
});

test("US inline script writes the India cookie and uses ?market=in before leaving apex", () => {
  const html = readFileSync(join(here, "../public/index.html"), "utf8");
  assert.match(html, /navig8r_market=in;path=\//);
  assert.match(html, /location\.replace\("\/in\/\?market=in"\)/);
});

test("US page script sends India preference to /in/?market=in, not bare /in/", () => {
  const js = readFileSync(join(here, "../public/main.js"), "utf8");
  assert.match(js, /location\.replace\('\/in\/\?market=in'\)/);
  assert.doesNotMatch(js, /location\.replace\('\/in\/'\)/);
});

test("India bundled script leaves through indiaToUsHref, not a bare apex path", () => {
  const js = readFileSync(join(here, "main.js"), "utf8");
  assert.match(js, /indiaToUsHref/);
  assert.doesNotMatch(js, /location\.replace\("\/"\)/);
});
