/**
 * While a 3D scene or its page is open the decorative page motion rests, so
 * the scene has the frame budget to itself (styles/motion.css). Counted, so
 * the page and its scene can both hold it.
 */
let holders = 0;

export function holdRestfulMotion(): () => void {
  holders += 1;
  document.documentElement.dataset.scene = "open";
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders <= 0) {
      holders = 0;
      delete document.documentElement.dataset.scene;
    }
  };
}
