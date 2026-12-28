/** Chrome/Edge's offer to install the app; prompt() opens their own install window, once per offer. */
export type InstallPrompt = Event & { prompt(): Promise<unknown> };

declare global {
  interface Window { mbInstallPrompt?: InstallPrompt | null }
}

/** Fired after INSTALL_SCRIPT has kept or dropped the browser's offer. */
export const INSTALL_CHANGE = "mb-install-change";

/** Runs in <head>: the browser can make its offer before React has started, so it is kept here for the button. */
export const INSTALL_SCRIPT = `(function(){function set(e){window.mbInstallPrompt=e;window.dispatchEvent(new Event("${INSTALL_CHANGE}"))}
window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();set(e)});
window.addEventListener("appinstalled",function(){set(null)})})()`;
