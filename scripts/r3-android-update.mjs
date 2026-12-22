#!/usr/bin/env node
// Publishes the app's JavaScript as an over-the-air update: r3-android-apk.sh --update <feed dir>.
// The feed's web server answers `/update` with updates/<expo-runtime-version>.json (its headers and
// body), or a 204 without one, and serves `/updates/assets/*` as files. The runtime version
// fingerprints the native project, so native changes need a new APK instead.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const [feed] = process.argv.slice(2);
const keyFile = process.env.R3_MOBILE_UPDATE_KEY;
if (!feed || !keyFile) {
  console.error("usage: R3_MOBILE_UPDATE_KEY=<private key> r3-android-update.mjs <feed dir>");
  process.exit(1);
}
const updatesDir = NodePath.join(NodePath.resolve(feed), "updates");
const mobile = NodeURL.fileURLToPath(new URL("../apps/mobile", import.meta.url));
const dist = NodePath.join(mobile, "dist");
const expo = (args, stdio) =>
  NodeChildProcess.execFileSync("pnpm", ["exec", ...args], {
    cwd: mobile,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", stdio, "inherit"],
  });
const json = (text) => JSON.parse(text.slice(text.indexOf("{")));

const { runtimeVersion } = json(
  expo(["expo-updates", "runtimeversion:resolve", "--platform", "android"], "pipe"),
);
if (!/^[\w.-]+$/.test(runtimeVersion ?? "")) throw new Error("no runtime version resolved");
const expoClient = json(expo(["expo", "config", "--type", "public", "--json"], "pipe"));
NodeFS.rmSync(dist, { recursive: true, force: true });
expo(["expo", "export", "--platform", "android", "--output-dir", "dist"], "inherit");

const assetsDir = NodePath.join(updatesDir, "assets");
NodeFS.mkdirSync(assetsDir, { recursive: true });
/** Writes beside the target and renames, so the server never sends half a file. */
const write = (path, data) => {
  NodeFS.writeFileSync(`${path}.tmp`, data);
  NodeFS.renameSync(`${path}.tmp`, path);
};
const publish = (path, extension, contentType) => {
  const data = NodeFS.readFileSync(NodePath.join(dist, path));
  // Expo names embedded assets by MD5; the same key lets the app reuse what its APK already holds.
  const key = NodeCrypto.createHash("md5").update(data).digest("hex");
  write(NodePath.join(assetsDir, key), data);
  return {
    key,
    hash: NodeCrypto.createHash("sha256").update(data).digest("base64url"),
    contentType,
    fileExtension: `.${extension}`,
    url: `updates/assets/${key}`,
  };
};

const { bundle, assets } = JSON.parse(
  NodeFS.readFileSync(NodePath.join(dist, "metadata.json"), "utf8"),
).fileMetadata.android;
const manifest = JSON.stringify({
  id: NodeCrypto.randomUUID(),
  createdAt: new Date().toISOString(),
  runtimeVersion,
  launchAsset: publish(bundle, "bundle", "application/javascript"),
  assets: assets.map(({ path, ext }) => publish(path, ext, "application/octet-stream")),
  metadata: {},
  extra: { expoClient },
});
const signature = NodeCrypto.sign(
  "RSA-SHA256",
  Buffer.from(manifest),
  NodeFS.readFileSync(keyFile),
).toString("base64");
// One file for body and signature, so a request never pairs an old one with a new one.
write(
  NodePath.join(updatesDir, `${runtimeVersion}.json`),
  JSON.stringify({
    headers: {
      "content-type": "application/expo+json",
      "expo-protocol-version": "1",
      "expo-sfv-version": "0",
      "cache-control": "private, max-age=0",
      "expo-signature": `sig="${signature}", keyid="main", alg="rsa-v1_5-sha256"`,
    },
    body: manifest,
  }),
);
console.log(`published an update for runtime ${runtimeVersion}`);
