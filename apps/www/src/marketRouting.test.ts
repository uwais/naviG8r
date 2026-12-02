import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const indiaHtml = readFileSync(new URL("../in/index.html", import.meta.url), "utf8");
const indiaJs = readFileSync(new URL("./main.js", import.meta.url), "utf8");

const usReturnMatch = indiaHtml.match(/location\.replace\("([^"]+)"\)/);
const US_RETURN = usReturnMatch?.[1] ?? "";

test("India page returns a US preference to /?market=us", () => {
  assert.equal(US_RETURN, "/?market=us");
  assert.match(indiaJs, /window\.location\.replace\("\/\?market=us"\)/);
  assert.doesNotMatch(indiaJs, /window\.location\.replace\("\/"\)/);
});

type Choice = "" | "us" | "in";

/** Same homepage rules as docker/www/nginx.conf. */
function edgeRedirect(url: URL, cookie: Choice, country: string): string | null {
  const market = url.searchParams.get("market") ?? "";
  if (url.pathname === "/" && market === "" && country === "IN" && cookie === "") {
    return "/in/?from=geo";
  }
  if (url.pathname === "/" && market === "" && cookie === "in") {
    return "/in/";
  }
  return null;
}

/** Head script on the India page: US preference leaves for the US homepage. */
function indiaHeadRedirect(url: URL, stored: Choice): string | null {
  const forced = (url.searchParams.get("market") || "").toLowerCase();
  if (forced === "us" || (!forced && stored === "us")) return US_RETURN;
  return null;
}

function settle(start: string, cookie: Choice, stored: Choice, country: string): URL {
  let url = new URL(start);
  const seen: string[] = [];
  for (let step = 0; step < 8; step += 1) {
    const here = `${url.pathname}${url.search}|${cookie}`;
    assert.equal(seen.includes(here), false, `redirect loop at ${here}`);
    seen.push(here);
    const edge = edgeRedirect(url, cookie, country);
    if (edge) {
      url = new URL(edge, url);
      continue;
    }
    if (url.pathname.startsWith("/in")) {
      const back = indiaHeadRedirect(url, stored);
      if (!back) return url;
      if (back.includes("market=us")) cookie = "us";
      url = new URL(back, url);
      continue;
    }
    return url;
  }
  assert.fail(`did not settle from ${start}`);
}

test("a saved US choice survives the India geo redirect", () => {
  const url = settle("http://www.example/", "", "us", "IN");
  assert.equal(`${url.pathname}${url.search}`, "/?market=us");
  assert.equal(edgeRedirect(url, "us", "IN"), null);
});

test("a US choice stored beside an India cookie settles on the US homepage", () => {
  const url = settle("http://www.example/", "in", "us", "");
  assert.equal(`${url.pathname}${url.search}`, "/?market=us");
  assert.equal(edgeRedirect(url, "us", "IN"), null);
});

test("an India preference on the India page stays there", () => {
  const url = new URL("http://www.example/in/?from=geo");
  assert.equal(indiaHeadRedirect(url, "in"), null);
  assert.equal(indiaHeadRedirect(url, ""), null);
});
