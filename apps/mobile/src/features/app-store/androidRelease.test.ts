import { expect, it } from "vite-plus/test";

import { androidReleaseFeed, newerAndroidBuild } from "./androidRelease";

it("uses the configured update host, including the private feed port", () => {
  expect(androidReleaseFeed("http://phone.example.ts.net:8099/update")).toEqual({
    apk: "http://phone.example.ts.net:8099/R3-Code.apk",
    version: "http://phone.example.ts.net:8099/R3-Code.version",
  });
  for (const url of [
    undefined,
    "not a URL",
    "http://example.org/update",
    "https://example.org/x",
  ]) {
    expect(androidReleaseFeed(url)).toBeNull();
  }
});

it("offers only newer Android version codes", () => {
  expect(newerAndroidBuild("9", "10\n")).toBe("10");
  for (const value of ["", "1", "2", "0", "3.5", "3e3", "2147483647", "https://example.org"]) {
    expect(newerAndroidBuild("2", value)).toBeNull();
  }
  expect(newerAndroidBuild(null, "2")).toBeNull();
});
