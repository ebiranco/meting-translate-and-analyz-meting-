/**
 * Optional Tauri bridge. The web app must keep working in a normal browser, so
 * every call is guarded and the browser fallback is explicit.
 */

export function isTauri(): boolean {
  if (typeof window === "undefined") return false;
  return "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
}

/**
 * Ask the Tauri shell to open or close the floating widget window.
 * Returns `true` when the native window handled the request, `false` when a
 * browser preview tab was opened instead.
 */
export async function setWidgetWindow(open: boolean): Promise<boolean> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("toggle_widget", { open });
    return true;
  }

  if (!open) return false;

  const width = 460;
  const height = 300;
  const left = Math.max(0, window.screenX + window.outerWidth - width - 32);
  const top = Math.max(0, window.screenY + 72);
  window.open(
    "?widget=1",
    "voxlink-widget",
    `popup=yes,width=${width},height=${height},left=${left},top=${top}`,
  );
  return false;
}
