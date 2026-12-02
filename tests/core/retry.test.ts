import { describe, expect, it } from "vitest";
import { RefusedError, retry } from "../../src/core/retry.js";

describe("retry", () => {
  it("retries a failing task until it succeeds", async () => {
    let calls = 0;
    const result = await retry("test", async () => {
      calls++;
      if (calls < 3) throw new Error("not yet");
      return "done";
    }, 1);
    expect(result).toBe("done");
    expect(calls).toBe(3);
  });

  it("does not retry a refusal", async () => {
    let calls = 0;
    await expect(
      retry("test", async () => {
        calls++;
        throw new RefusedError("no", 401);
      }, 1),
    ).rejects.toBeInstanceOf(RefusedError);
    expect(calls).toBe(1);
  });
});
