// DataPort · Chart.js (пігулки + shadcn Area + datalabels) + Motion + Anime.js
(() => {
  const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  if (window.Chart) {
    const c = window.Chart;
    if (window.ChartDataLabels && !c.registry?.plugins?.get("datalabels")) {
      c.register(window.ChartDataLabels);
    }

    c.defaults.font.family = '"Inter", "Segoe UI", system-ui, sans-serif';
    c.defaults.font.size = 11.5;
    c.defaults.color = "#64748b";
    c.defaults.plugins.tooltip.backgroundColor = "#0f2744";
    c.defaults.plugins.tooltip.titleColor = "#f8fafc";
    c.defaults.plugins.tooltip.bodyColor = "#e2e8f0";
    c.defaults.plugins.tooltip.padding = 10;
    c.defaults.plugins.tooltip.cornerRadius = 8;

    // Пігулкоподібні стовпці за замовчуванням
    c.defaults.elements.bar.borderRadius = 999;
    c.defaults.elements.bar.borderSkipped = false;

    c.defaults.elements.line.tension = 0.35;
    c.defaults.elements.line.borderWidth = 2.4;
    c.defaults.elements.point.radius = 2.5;
    c.defaults.elements.point.hoverRadius = 5;

    if (!c.defaults.plugins.datalabels) c.defaults.plugins.datalabels = {};
    c.defaults.plugins.datalabels.display = false;

    c.register({
      id: "shadcnAreaStyle",
      beforeDatasetsDraw(chart) {
        if (chart.config.type !== "line") return;
        const { ctx, chartArea } = chart;
        if (!chartArea) return;
        chart.data.datasets.forEach((ds, idx) => {
          const base = typeof ds.borderColor === "string"
            ? ds.borderColor
            : (idx === 0 ? "#0f2744" : "#0ea5e9");
          const grad = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          grad.addColorStop(0, base.startsWith("#") ? `${base}38` : "rgba(14, 165, 233, 0.22)");
          grad.addColorStop(1, base.startsWith("#") ? `${base}00` : "rgba(14, 165, 233, 0.0)");
          ds.fill = true;
          ds.backgroundColor = grad;
        });
      },
      beforeLayout(chart) {
        const scales = chart.options?.scales;
        if (!scales) return;
        if (scales.x?.grid) scales.x.grid.display = false;
        if (scales.y?.grid) {
          scales.y.grid.color = "rgba(148, 163, 184, 0.18)";
          scales.y.grid.tickLength = 0;
        }
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    const animateMotion = (el, kf, opts) => {
      if (prefersReducedMotion || !el || !window.Motion?.animate) return;
      try { window.Motion.animate(el, kf, opts); } catch (_) {}
    };

    animateMotion(
      document.querySelector(".auth-card"),
      { opacity: [0, 1], transform: ["translateY(10px)", "translateY(0px)"] },
      { duration: 0.32 }
    );

    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const active = document.querySelector(".page.active");
        animateMotion(active, { opacity: [0, 1], transform: ["translateY(6px)", "translateY(0px)"] }, { duration: 0.2 });
      });
    });

    if (!prefersReducedMotion && window.anime) {
      const kpiIds = [
        "kpiVolume", "kpiVessels", "kpiAvgBatch", "kpiExportShare", "kpiTeu", "kpiActiveOps",
        "berthKpiTonnage", "berthKpiCount", "berthKpiCalls", "corKpiTotal", "corKpiGrain",
        "repOpsCount", "repCr3", "repCr5", "repHhi"
      ];
      kpiIds.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        const obs = new MutationObserver(() => {
          if (el.dataset.animating === "1") return;
          const raw = el.textContent.trim();
          const cleaned = raw.replace(/[\s\u00A0]/g, "").replace(",", ".");
          const m = cleaned.match(/^([+-]?\d+(?:\.\d+)?)(.*)$/);
          if (!m) return;
          const target = parseFloat(m[1]);
          const suffix = raw.replace(/^[\s\u00A0+-]*[\d\s\u00A0.,]+/, "");
          const dec = (m[1].split(".")[1] || "").length;
          const prev = parseFloat(el.dataset.lastVal || "0") || 0;
          if (!Number.isFinite(target) || target === prev) return;
          el.dataset.lastVal = String(target);
          el.dataset.animating = "1";
          const st = { v: prev };
          window.anime({
            targets: st,
            v: target,
            duration: 340,
            easing: "easeOutCubic",
            update: () => { el.textContent = st.v.toFixed(dec) + suffix; },
            complete: () => { el.textContent = raw; el.dataset.animating = "0"; }
          });
        });
        obs.observe(el, { childList: true, characterData: true, subtree: true });
      });
    }
  });
})();