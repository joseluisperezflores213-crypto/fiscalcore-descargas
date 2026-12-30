(() => {
  const root = document.documentElement;
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const storageKey = "fiscalcore.website.theme";
  let savedTheme = null;

  try {
    const value = localStorage.getItem(storageKey);
    if (value === "light" || value === "dark") savedTheme = value;
  } catch {
    // La página sigue funcionando si el navegador restringe el almacenamiento.
  }

  root.classList.add("js");

  function applyTheme(theme) {
    root.dataset.theme = theme;
    const dark = theme === "dark";
    const button = document.getElementById("theme-toggle");
    if (button) {
      button.setAttribute("aria-pressed", String(dark));
      button.setAttribute("aria-label", dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro");
      button.querySelector(".theme-label").textContent = dark ? "Oscuro" : "Claro";
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      "content", dark ? "#131c2d" : "#f7f8fc"
    );
  }

  const currentTheme = () => savedTheme || (system.matches ? "dark" : "light");
  applyTheme(currentTheme());

  document.addEventListener("DOMContentLoaded", () => {
    const themeButton = document.getElementById("theme-toggle");
    const menuButton = document.getElementById("menu-toggle");
    const navigation = document.getElementById("site-navigation");
    applyTheme(currentTheme());
    themeButton.hidden = false;
    themeButton.addEventListener("click", () => {
      savedTheme = root.dataset.theme === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(storageKey, savedTheme);
      } catch {
        // El tema elegido se conserva durante esta visita.
      }
      applyTheme(savedTheme);
    });
    const followSystem = () => {
      if (!savedTheme) applyTheme(currentTheme());
    };
    if (system.addEventListener) system.addEventListener("change", followSystem);
    else system.addListener(followSystem);

    function setMenu(open) {
      navigation.classList.toggle("is-open", open);
      menuButton.setAttribute("aria-expanded", String(open));
      menuButton.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
    }

    menuButton.hidden = false;
    menuButton.addEventListener("click", () => {
      setMenu(menuButton.getAttribute("aria-expanded") !== "true");
    });
    navigation.addEventListener("click", event => {
      if (event.target.closest("a")) setMenu(false);
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
        setMenu(false);
        menuButton.focus();
      }
    });
    const mobile = window.matchMedia("(max-width: 52rem)");
    const resetMenu = () => setMenu(false);
    if (mobile.addEventListener) mobile.addEventListener("change", resetMenu);
    else mobile.addListener(resetMenu);
  });
})();
