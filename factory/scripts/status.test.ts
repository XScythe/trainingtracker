import { describe, expect, test } from "bun:test";
import { deployState } from "./status";

describe("deployState", () => {
  const blobs = { checkout: "aaa", main: "bbb" };
  test("deployed main's file is current", () => {
    expect(deployState({ blob: "bbb", at: "t" }, blobs)).toStartWith("current");
  });
  test("deployed the checkout's file while main moved on is behind", () => {
    expect(deployState({ blob: "aaa", at: "t" }, blobs)).toStartWith("behind main");
  });
  test("anything else is stale, and no stamp is unknown", () => {
    expect(deployState({ blob: "ccc", at: "t" }, blobs)).toStartWith("stale");
    expect(deployState(null, blobs)).toStartWith("unknown");
  });
});
