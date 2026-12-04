// DataPort · UI Enhancements (shadcn/ui Area Chart aesthetic, Motion, Anime.js, Mobile Drawer)
(() => {
  const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // 1. Стилізація Chart.js у естетиці shadcn/ui Charts (Area / Bar)
  if (window.Chart) {
    const c = window.Chart;
    c.defaults.font.family = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    c.defaults.font.size = 12;
    c.defaults.color = '#64748b';
    c.defaults.plugins.tooltip.backgroundColor = '#0f172a';
    c.defaults.plugins.tooltip.titleColor = '#f8fafc';
    c.defaults.plugins.tooltip.bodyColor = '#e2e8f0';
    c.defaults.plugins.tooltip.padding = 10;
    c.defaults.plugins.tooltip.cornerRadius = 8;
    c.defaults.plugins.tooltip.displayColors = true;
    c.defaults.elements.bar.borderRadius = 6;
    c.defaults.elements.line.tension = 0.35;
    c.defaults.elements.line.borderWidth = 2.2;
    c.defaults.elements.point.radius = 2.5;
    c.defaults.elements.point.hoverRadius = 5;

    // Плагін градієнтної заливки для лінійних / area-графіків (у стилі shadcn/ui Area Chart)
    c.register({
      id: 'shadcnAreaStyle',
      beforeDatasetsDraw(chart) {
        if (chart.config.type !== 'line') return;
        const { ctx, chartArea } = chart;
        if (!chartArea) return;
        chart.data.datasets.forEach((ds, idx) => {
          const baseColor = typeof ds.borderColor === 'string'
            ? ds.borderColor
            : (idx === 0 ? '#0f4c81' : '#0ea5e9');
          const grad = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          grad.addColorStop(0, baseColor.startsWith('#') ? `${baseColor}38` : 'rgba(15, 76, 129, 0.22)');
          grad.addColorStop(1, baseColor.startsWith('#') ? `${baseColor}00` : 'rgba(15, 76, 129, 0.0)');
          ds.fill = true;
          ds.backgroundColor = grad;
        });
      },
      beforeLayout(chart) {
        const scales = chart.options?.scales;
        if (!scales) return;
        if (scales.x?.grid) scales.x.grid.display = false;
        if (scales.y?.grid) {
          scales.y.grid.color = 'rgba(148, 163, 184, 0.18)';
          scales.y.grid.tickLength = 0;
        }
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    // 2. Мобільний drawer навігації
    const shell = document.getElementById('appShell');
    const openBtn = document.getElementById('mobileMenuBtn');
    const closeBtn = document.getElementById('closeMobileMenuBtn');
    const backdrop = document.getElementById('sidebarBackdrop');

    const setSidebar = (open) => {
      if (!shell) return;
      shell.classList.toggle('sidebar-open', open);
      if (openBtn) openBtn.setAttribute('aria-expanded', String(open));
    };

    openBtn?.addEventListener('click', () => setSidebar(!shell.classList.contains('sidebar-open')));
    closeBtn?.addEventListener('click', () => setSidebar(false));
    backdrop?.addEventListener('click', () => setSidebar(false));
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (window.innerWidth <= 900) setSidebar(false);
        animateActivePage();
      });
    });

    // 3. Motion (motion.dev) для плавного входу та перемикання сторінок
    const animateWithMotion = (el, keyframes, opts) => {
      if (prefersReducedMotion || !el || !window.Motion?.animate) return;
      try {
        window.Motion.animate(el, keyframes, opts);
      } catch (_) {}
    };

    const authCard = document.querySelector('.auth-card');
    animateWithMotion(authCard, { opacity: [0, 1], transform: ['translateY(10px)', 'translateY(0px)'] }, { duration: 0.35 });

    function animateActivePage() {
      const activePage = document.querySelector('.page.active');
      if (!activePage) return;
      animateWithMotion(activePage, { opacity: [0, 1], transform: ['translateY(6px)', 'translateY(0px)'] }, { duration: 0.24 });
    }

    // 4. Anime.js для плавного лічильника KPI
    if (!prefersReducedMotion && window.anime) {
      const kpiIds = [
        'kpiVolume', 'kpiVessels', 'kpiAvgBatch', 'kpiExportShare', 'kpiTeu', 'kpiActiveOps',
        'berthKpiTonnage', 'berthKpiCount', 'berthKpiCalls', 'corKpiTotal', 'corKpiGrain',
        'repOpsCount', 'repCr3', 'repCr5', 'repHhi'
      ];

      kpiIds.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;

        const observer = new MutationObserver(() => {
          if (el.dataset.animating === '1') return;
          const raw = el.textContent.trim();
          const cleaned = raw.replace(/[\s\u00A0]/g, '').replace(',', '.');
          const match = cleaned.match(/^([+-]?\d+(?:\.\d+)?)(.*)$/);
          if (!match) return;

          const targetNum = parseFloat(match[1]);
          const suffix = raw.replace(/^[\s\u00A0+-]*[\d\s\u00A0.,]+/, '');
          const decimals = (match[1].split('.')[1] || '').length;
          const prevNum = parseFloat(el.dataset.lastVal || '0') || 0;
          if (!Number.isFinite(targetNum) || targetNum === prevNum) return;

          el.dataset.lastVal = String(targetNum);
          el.dataset.animating = '1';
          const state = { val: prevNum };

          window.anime({
            targets: state,
            val: targetNum,
            duration: 380,
            easing: 'easeOutCubic',
            update: () => {
              el.textContent = state.val.toFixed(decimals) + suffix;
            },
            complete: () => {
              el.textContent = raw;
              el.dataset.animating = '0';
            }
          });
        });

        observer.observe(el, { childList: true, characterData: true, subtree: true });
      });
    }
  });
})();