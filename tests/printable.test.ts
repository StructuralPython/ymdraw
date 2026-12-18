import { describe, expect, it } from "vitest";
import { needsConversion } from "../src/printable";

describe("printable images: svglib draws only PNG and JPEG", () => {
  it("PNG and JPEG print as they are", () => {
    for (const m of ["image/png", "image/jpeg", "image/jpg", "IMAGE/PNG"]) expect(needsConversion(m)).toBe(false);
  });
  it("anything else is converted", () => {
    for (const m of ["image/webp", "image/gif", "image/bmp", "image/avif", "image/svg+xml", "image/x-icon"]) expect(needsConversion(m)).toBe(true);
  });
});
