const PRINT_TARGET_ATTRIBUTE = "data-print-active";

/**
 * Prints (or saves as PDF) a single document region instead of the whole
 * workspace page. Every printable document carries an id; the one passed here
 * is the only region the browser keeps visible while printing, so the saved PDF
 * contains just that document.
 */
export function printDocument(documentId: string) {
  const target = document.getElementById(documentId);
  if (!target) {
    window.print();
    return;
  }

  target.setAttribute(PRINT_TARGET_ATTRIBUTE, "true");
  const cleanup = () => {
    target.removeAttribute(PRINT_TARGET_ATTRIBUTE);
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  // Browsers that do not fire afterprint still get the marker cleared.
  window.setTimeout(cleanup, 4000);
}
