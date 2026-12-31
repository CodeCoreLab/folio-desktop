import { hasFolioAi, isMobileApp } from "../../platform/capabilities";
import { platformName } from "../../platform/window-chrome";
import type { PluginManifest } from "./store/manifest-types";

/** The system as a plugin is told it (folio.env.platform). */
export function pluginPlatform(): string {
  return platformName();
}

/** Whether a plugin runs on this system (its manifest's platforms). */
export function runsHere(manifest: PluginManifest): boolean {
  // A plugin made for iOS's web view runs in Android's as well.
  return manifest.platforms.includes(isMobileApp ? "ios" : "desktop");
}

/** Whether the market offers a plugin here: it runs here, and where there
 *  is no Folio AI (iOS) it doesn't need it. */
export function offeredHere(
  manifest: PluginManifest,
  folioAi: boolean = hasFolioAi,
): boolean {
  return runsHere(manifest) && (folioAi || !manifest.needsFolioAi);
}

/** Whether the store marks it as the computer's only. */
export const desktopOnly = (manifest: Pick<PluginManifest, "platforms">) =>
  !manifest.platforms.includes("ios");

/** Whether a plugin may run in this Folio: its version range (as the
 *  backend read it: `needsFolio`, null when it fits) and its platforms. */
export function fitsHere(
  manifest: PluginManifest,
  needsFolio: string | null | undefined,
): boolean {
  return !needsFolio && runsHere(manifest);
}
