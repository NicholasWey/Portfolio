(() => {
  const body = document.body;
  const curtain = document.querySelector(".transition-curtain");
  const THEME_KEY = "dashboard_theme";
  const VALID_THEMES = new Set(["dark", "light"]);

  const readStoredTheme = () => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved && VALID_THEMES.has(saved)) {
        return saved;
      }
    } catch (_error) {
      // Ignore storage read failures.
    }
    return null;
  };

  const preferredTheme = () => {
    const stored = readStoredTheme();
    if (stored) {
      return stored;
    }
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) {
      return "light";
    }
    return "dark";
  };

  let currentTheme = preferredTheme();
  document.documentElement.setAttribute("data-theme", currentTheme);

  const saveTheme = (theme) => {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch (_error) {
      // Ignore storage write failures.
    }
  };

  const setCurtainOrigin = (x, y) => {
    const px = `${Math.round(x)}px`;
    const py = `${Math.round(y)}px`;
    body.style.setProperty("--tx", px);
    body.style.setProperty("--ty", py);
  };

  const setActiveNavLink = () => {
    const here = window.location.pathname.split("/").pop() || "index.html";
    document.querySelectorAll(".site-nav a[data-nav-link]").forEach((link) => {
      const href = link.getAttribute("href");
      if (!href) {
        return;
      }
      if (href === here || (here === "" && href === "index.html")) {
        link.classList.add("active");
      }
    });
  };

  const bootReveal = () => {
    const revealNodes = [...document.querySelectorAll(".reveal")];
    if (!("IntersectionObserver" in window)) {
      revealNodes.forEach((node) => node.classList.add("visible"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.16 }
    );

    revealNodes.forEach((node, idx) => {
      node.style.transitionDelay = `${Math.min(idx * 70, 260)}ms`;
      observer.observe(node);
    });
  };

  const bootTransitions = () => {
    if (!curtain) {
      return;
    }

    setCurtainOrigin(window.innerWidth * 0.5, window.innerHeight * 0.5);
    window.setTimeout(() => {
      body.classList.remove("is-entering");
    }, 40);

    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const link = target.closest("a[data-nav-link]");
      if (!link) {
        return;
      }
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }

      const href = link.getAttribute("href");
      if (!href || href.startsWith("#")) {
        return;
      }

      const to = new URL(href, window.location.href);
      if (to.origin !== window.location.origin) {
        return;
      }
      if (to.pathname === window.location.pathname && to.hash === window.location.hash) {
        return;
      }

      event.preventDefault();
      const rect = link.getBoundingClientRect();
      setCurtainOrigin(rect.left + rect.width * 0.5, rect.top + rect.height * 0.5);
      body.classList.add("is-transitioning");
      window.setTimeout(() => {
        window.location.assign(to.href);
      }, 500);
    });
  };

  const bootThemeToggle = () => {
    const nav = document.querySelector(".site-nav");
    if (!nav) {
      return;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className = "theme-toggle";

    const syncLabel = () => {
      const nextTheme = currentTheme === "dark" ? "light" : "dark";
      const label = nextTheme === "light" ? "Light Mode" : "Dark Mode";
      button.textContent = label;
      button.setAttribute("aria-label", `Switch to ${nextTheme} mode`);
      button.setAttribute("title", `Switch to ${nextTheme} mode`);
    };

    syncLabel();
    button.addEventListener("click", () => {
      currentTheme = currentTheme === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", currentTheme);
      saveTheme(currentTheme);
      syncLabel();
    });
    nav.appendChild(button);

    if (!readStoredTheme() && window.matchMedia) {
      const media = window.matchMedia("(prefers-color-scheme: light)");
      const applySystemTheme = (isLight) => {
        currentTheme = isLight ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", currentTheme);
        syncLabel();
      };
      if (typeof media.addEventListener === "function") {
        media.addEventListener("change", (event) => {
          applySystemTheme(event.matches);
        });
      } else if (typeof media.addListener === "function") {
        media.addListener((event) => {
          applySystemTheme(event.matches);
        });
      }
    }
  };

  const setYear = () => {
    const year = String(new Date().getFullYear());
    document.querySelectorAll("[data-year]").forEach((node) => {
      node.textContent = year;
    });
  };

  setActiveNavLink();
  setYear();
  bootThemeToggle();
  bootTransitions();
  bootReveal();
})();
