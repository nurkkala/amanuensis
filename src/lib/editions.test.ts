// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { lmsPackage } from "./editions";

it("bundles local raster assets and keeps external resources and raw scripts out of LMS pages", async () => {
  const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }));
  vi.stubGlobal("fetch", fetcher);
  try {
    const file = await lmsPackage(
      "# Lesson\n\n![Queue](assets/course/queue.png)\n\n![Other](https://example.org/other.png)\n\n<script>alert(1)</script>",
    );
    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });
    const zip = unzipSync(new Uint8Array(buf));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/assets/course/queue.png", { redirect: "error" });
    expect(strFromU8(zip["imsmanifest.xml"])).toContain("media/image0.png");
    expect([...zip["media/image0.png"]]).toEqual([1, 2, 3]);
    expect(strFromU8(zip["index.html"])).toContain('alt="Queue"');
    expect(strFromU8(zip["index.html"])).not.toMatch(/example.org|<script/);
  } finally {
    vi.unstubAllGlobals();
  }
});
