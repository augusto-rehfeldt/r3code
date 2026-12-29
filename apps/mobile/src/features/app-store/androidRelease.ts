/** Use only the app's configured feed. A version response cannot redirect the download. */
export function androidReleaseFeed(updateUrl: string | undefined) {
  if (!updateUrl) return null;
  try {
    const url = new URL(updateUrl);
    if (url.username || url.password || url.pathname !== "/update") return null;
    if (
      url.protocol !== "https:" &&
      !(url.protocol === "http:" && url.hostname.endsWith(".ts.net"))
    ) {
      return null;
    }
    return {
      version: url.origin + "/R3-Code.version",
      apk: url.origin + "/R3-Code.apk",
    };
  } catch {
    return null;
  }
}

export function newerAndroidBuild(installed: string | null, published: string): string | null {
  const candidate = published.trim();
  if (!installed || !/^[1-9]\d{0,9}$/.test(installed) || !/^[1-9]\d{0,9}$/.test(candidate)) {
    return null;
  }
  return Number(candidate) <= 2100000000 && Number(candidate) > Number(installed)
    ? candidate
    : null;
}
