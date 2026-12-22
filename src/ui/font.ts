/** Registers the bundled Figtree Latin subset. Shadow roots ignore @font-face, documents do not. */

export function loadFont(): void {
  document.fonts.add(new FontFace("Figtree Variable", blockOmeFigtree, { weight: "300 900" }));
}
