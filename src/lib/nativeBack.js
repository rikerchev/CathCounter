// v7.061 - what the Back button of the Android application (APK) means right now. The native shell (android-wrapper/native/
// MainActivity.java) asks the page through window.__ccBackState() and acts on the answer:
//   { action: "handled" }          the page has just closed its own menu - nothing else to do;
//   { action: "back" }             go back in the page's history (HierarchicalBack.jsx makes that follow the menu hierarchy);
//   { action: "exit", msg: "..." } the user is on the start page (Табло): the shell asks to press once more, and leaves on the second press.
export function backState({ pathname, openGroup, mobileOpen, closeMenu, message }) {
  // a menu opened with the menu button (not the "back from a page" step, which is a history entry of its own) is closed first
  if (mobileOpen && !openGroup) {
    if (typeof closeMenu === "function") closeMenu();
    return { action: "handled" };
  }
  if (pathname === "/" && !openGroup) return { action: "exit", msg: message || "" };
  return { action: "back" };
}
