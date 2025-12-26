/* pdp-gallery.js - simple product image gallery (main image + thumbnail strip) */
(() => {
  const initGallery = (galleryEl) => {
    if (!galleryEl) return;
    if (galleryEl.dataset.siGalleryInited === "1") return;
    galleryEl.dataset.siGalleryInited = "1";

    const track = galleryEl.querySelector("[data-si-gallery-track]");
    const prev = galleryEl.querySelector("[data-si-gallery-prev]");
    const next = galleryEl.querySelector("[data-si-gallery-next]");

    const getPanels = () => Array.from(galleryEl.querySelectorAll("[data-si-gallery-panel]"));
    const getThumbs = () => Array.from(galleryEl.querySelectorAll("[data-si-gallery-thumb]"));

    let activeIndex = getThumbs().findIndex((t) => t.classList.contains("is-active"));
    if (activeIndex < 0) activeIndex = 0;

    const updateArrows = () => {
      const disabled = getPanels().length <= 1;
      if (prev) prev.disabled = disabled;
      if (next) next.disabled = disabled;
    };

    const setActive = (index, { scrollThumb = true } = {}) => {
      const panels = getPanels();
      const thumbs = getThumbs();
      if (!panels.length || !thumbs.length) return;

      const count = panels.length;
      const nextIndex = count ? ((index % count) + count) % count : 0;
      activeIndex = nextIndex;

      panels.forEach((panel, idx) => {
        const isActive = idx === nextIndex;
        panel.hidden = !isActive;
        panel.classList.toggle("is-active", isActive);
      });

      thumbs.forEach((thumb, idx) => {
        const isActive = idx === nextIndex;
        thumb.classList.toggle("is-active", isActive);
        thumb.setAttribute("aria-current", isActive ? "true" : "false");
      });

      if (scrollThumb && thumbs[nextIndex] && typeof thumbs[nextIndex].scrollIntoView === "function") {
        thumbs[nextIndex].scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
      }

      updateArrows();
    };

    const getIndexFromEl = (el) => {
      const raw = el?.dataset?.siGalleryIndex;
      const parsed = raw ? parseInt(String(raw), 10) : NaN;
      return Number.isFinite(parsed) ? parsed : null;
    };

    galleryEl.addEventListener("click", (e) => {
      const thumb = e.target.closest("[data-si-gallery-thumb]");
      if (!thumb || !galleryEl.contains(thumb)) return;
      const idx = getIndexFromEl(thumb);
      if (idx === null) return;
      setActive(idx);
    });

    if (prev) {
      prev.addEventListener("click", () => {
        setActive(activeIndex - 1);
        if (track) track.focus?.();
      });
    }

    if (next) {
      next.addEventListener("click", () => {
        setActive(activeIndex + 1);
        if (track) track.focus?.();
      });
    }

    galleryEl.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setActive(activeIndex - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setActive(activeIndex + 1);
      }
    });

    // Initial state
    setActive(activeIndex, { scrollThumb: false });
  };

  const initAll = (root = document) => {
    root.querySelectorAll("[data-si-gallery]").forEach(initGallery);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initAll(document));
  } else {
    initAll(document);
  }

  // Shopify theme editor support
  document.addEventListener("shopify:section:load", (e) => {
    initAll(e.target);
  });
})();
