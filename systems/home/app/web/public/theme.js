/* global document, matchMedia */
// Thème sombre du système, posé avant le rendu pour éviter un flash clair. Fichier à part (et
// non inline) pour que la CSP n'autorise que les scripts du site.
if (matchMedia("(prefers-color-scheme: dark)").matches) {
  document.documentElement.classList.add("dark");
}
