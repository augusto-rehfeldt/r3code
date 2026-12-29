import {
  createHourlyCheck,
  fetchAppStoreUpdate,
  storePageUrl,
} from "@t3tools/client-runtime/app-store";
import * as Atom from "effect/reactivity/Atom";
import { requireNativeModule } from "expo";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { Platform } from "react-native";

import { subscribeAppActive } from "../../lib/appState";
import { whenLaunchSettled } from "../../lib/launchSettled";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { appAtomRegistry } from "../../state/atom-registry";

import { androidReleaseFeed, newerAndroidBuild } from "./androidRelease";

const isR3Android = Platform.OS === "android" && Application.applicationId === "com.r3code.mobile";
const release = isR3Android ? androidReleaseFeed(Constants.expoConfig?.updates?.url) : null;

export const storePlatform = Platform.OS === "ios" ? "ios" : "android";

/** The newer store release this device can install, or null. */
export const storeUpdateAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:store-update"),
);

async function readStoreUpdate(): Promise<string | null> {
  if (isR3Android) {
    if (!release) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(release.version, { signal: controller.signal });
      if (!response.ok) return null;
      return newerAndroidBuild(Application.nativeBuildVersion, await response.text());
    } finally {
      clearTimeout(timer);
    }
  }
  if (Platform.OS === "android") {
    const playStore = requireNativeModule<{ readVersionCode: () => Promise<number | null> }>(
      "T3StoreUpdate",
    );
    const versionCode = await playStore.readVersionCode();
    return versionCode === null ? null : String(versionCode);
  }
  // The binary's own version: an over-the-air update can change the one in the Expo config.
  const { applicationId, nativeApplicationVersion } = Application;
  if (applicationId === null || nativeApplicationVersion === null) return null;
  return fetchAppStoreUpdate({
    bundleId: applicationId,
    appVersion: nativeApplicationVersion,
    osVersion: String(Platform.Version),
  });
}

export function installStoreUpdateChecks(): () => void {
  const check = createHourlyCheck(async () => {
    appAtomRegistry.set(storeUpdateAtom, await readStoreUpdate());
  });
  const checkAfterLaunch = () => void whenLaunchSettled().then(check);
  checkAfterLaunch();
  return subscribeAppActive(checkAfterLaunch);
}

export function openStorePage(): void {
  if (isR3Android && !release) return;
  void tryOpenExternalUrl(release?.apk ?? storePageUrl(storePlatform));
}
