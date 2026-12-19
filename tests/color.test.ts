import test from "node:test";
import assert from "node:assert/strict";
import {
  contrastRatio,
  hexToRgb,
  mixHex,
  normalizeHex,
  relativeLuminance,
  rgbToHex,
  rgba,
} from "@/lib/color";

test("normalizeHex accepts 3- and 6-digit hex values", () => {
  assert.equal(normalizeHex("#abc"), "#aabbcc");
  assert.equal(normalizeHex("#FF5A2A"), "#ff5a2a");
  assert.equal(normalizeHex("  #123456  "), "#123456");
});

test("normalizeHex rejects non-hex input", () => {
  for (const value of [null, undefined, 123, "red", "rgb(0,0,0)", "#12", "#12345", "#1234567", "#ggg"]) {
    assert.equal(normalizeHex(value), null);
  }
});

test("hex conversion, mixing, and rgba produce predictable values", () => {
  assert.deepEqual(hexToRgb("#ff8000"), { r: 255, g: 128, b: 0 });
  assert.equal(rgbToHex({ r: 300, g: -20, b: 15.6 }), "#ff0010");
  assert.equal(mixHex("#000000", "#ffffff", 0), "#000000");
  assert.equal(mixHex("#000000", "#ffffff", 1), "#ffffff");
  assert.equal(mixHex("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(mixHex("#000000", "#ffffff", 5), "#ffffff");
  assert.equal(rgba("#ff8000", 0.5), "rgba(255, 128, 0, 0.5)");
  assert.equal(rgba("#ff8000", 2), "rgba(255, 128, 0, 1)");
});

test("contrastRatio matches WCAG extremes and is symmetric", () => {
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#ffffff", "#ffffff"), 1);
  assert.equal(contrastRatio("#ff5a2a", "#1b0f0a"), contrastRatio("#1b0f0a", "#ff5a2a"));
  assert.ok(contrastRatio("#ffffff", "#1b0f0a") > 4.5);
  assert.ok(relativeLuminance("#ffffff") > 0.99);
  assert.equal(relativeLuminance("#000000"), 0);
});
