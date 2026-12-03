/* DataPort BI — Baseline Sample Dataset for Immediate Launch & Testing */
window.DEMO_DATA = window.DEMO_DATA || {
  cargo: [
    {
      period: "2026-09",
      cluster: "Великі порти",
      port_name: "Південний",
      direction: "Експорт",
      group_level_1: "Навалочні",
      cargo_name: "Залізорудна сировина",
      operator_name: "ДП «МТП «Південний»",
      ownership_type: "Державна",
      volume: 1840.5,
      prev_year: 1620.0,
      teu: 0,
      vessels: 34
    },
    {
      period: "2026-09",
      cluster: "Великі порти",
      port_name: "Одеса",
      direction: "Експорт",
      group_level_1: "Наливні та зернові",
      cargo_name: "Зернові вантажі",
      operator_name: "ТОВ «Бруклін-Київ»",
      ownership_type: "Приватна",
      volume: 1295.0,
      prev_year: 1180.0,
      teu: 4200,
      vessels: 41
    },
    {
      period: "2026-09",
      cluster: "Великі порти",
      port_name: "Чорноморськ",
      direction: "Експорт",
      group_level_1: "Генеральні та тарно-штучні",
      cargo_name: "Металопродукція та контейнери",
      operator_name: "ДП «МТП «Чорноморськ»",
      ownership_type: "Державна",
      volume: 980.2,
      prev_year: 910.4,
      teu: 8650,
      vessels: 29
    },
    {
      period: "2026-09",
      cluster: "Дунайські порти",
      port_name: "Ізмаїл",
      direction: "Експорт",
      group_level_1: "Наливні та зернові",
      cargo_name: "Зернові та олійні вантажі",
      operator_name: "ДП «Ізмаїльський МТП»",
      ownership_type: "Державна",
      volume: 745.8,
      prev_year: 812.0,
      teu: 1120,
      vessels: 52
    },
    {
      period: "2026-09",
      cluster: "Дунайські порти",
      port_name: "Рені",
      direction: "Імпорт",
      group_level_1: "Наливні та зернові",
      cargo_name: "Нафтопродукти та пальне",
      operator_name: "ДП «Ренійський МТП»",
      ownership_type: "Державна",
      volume: 410.4,
      prev_year: 395.5,
      teu: 0,
      vessels: 24
    },
    {
      period: "2026-10",
      cluster: "Великі порти",
      port_name: "Південний",
      direction: "Експорт",
      group_level_1: "Навалочні",
      cargo_name: "Залізорудна сировина",
      operator_name: "ДП «МТП «Південний»",
      ownership_type: "Державна",
      volume: 1960.0,
      prev_year: 1710.0,
      teu: 0,
      vessels: 37
    },
    {
      period: "2026-10",
      cluster: "Великі порти",
      port_name: "Одеса",
      direction: "Експорт",
      group_level_1: "Наливні та зернові",
      cargo_name: "Зернові вантажі",
      operator_name: "ТОВ «Бруклін-Київ»",
      ownership_type: "Приватна",
      volume: 1410.6,
      prev_year: 1245.0,
      teu: 4980,
      vessels: 45
    },
    {
      period: "2026-10",
      cluster: "Великі порти",
      port_name: "Чорноморськ",
      direction: "Експорт",
      group_level_1: "Генеральні та тарно-штучні",
      cargo_name: "Металопродукція та контейнери",
      operator_name: "ДП «МТП «Чорноморськ»",
      ownership_type: "Державна",
      volume: 1065.3,
      prev_year: 940.0,
      teu: 9420,
      vessels: 32
    },
    {
      period: "2026-10",
      cluster: "Дунайські порти",
      port_name: "Ізмаїл",
      direction: "Експорт",
      group_level_1: "Наливні та зернові",
      cargo_name: "Зернові та олійні вантажі",
      operator_name: "ДП «Ізмаїльський МТП»",
      ownership_type: "Державна",
      volume: 790.0,
      prev_year: 830.0,
      teu: 1280,
      vessels: 55
    },
    {
      period: "2026-10",
      cluster: "Дунайські порти",
      port_name: "Рені",
      direction: "Імпорт",
      group_level_1: "Наливні та зернові",
      cargo_name: "Нафтопродукти та пальне",
      operator_name: "ДП «Ренійський МТП»",
      ownership_type: "Державна",
      volume: 438.2,
      prev_year: 402.0,
      teu: 0,
      vessels: 26
    }
  ],
  shipCalls: [
    { period: "2026-10", port_name: "Південний", vessel_name: "MV OCEAN STAR", cargo_name: "ЗРС", tonnage: 68500 },
    { period: "2026-10", port_name: "Одеса", vessel_name: "MV DANUBE BREEZE", cargo_name: "Зерно", tonnage: 32400 },
    { period: "2026-10", port_name: "Чорноморськ", vessel_name: "MV BLACK SEA TRADER", cargo_name: "Контейнери / Метал", tonnage: 24800 },
    { period: "2026-10", port_name: "Ізмаїл", vessel_name: "MV DELTA SUN", cargo_name: "Зернові", tonnage: 6400 }
  ],
  berths: [
    { period: "2026-10", port_name: "Південний", berth_name: "Причал № 5", operator_name: "ДП «МТП «Південний»", cargo_name: "ЗРС", volume: 820.4 },
    { period: "2026-10", port_name: "Одеса", berth_name: "Причал № 2", operator_name: "ТОВ «Бруклін-Київ»", cargo_name: "Зернові", volume: 615.0 },
    { period: "2026-10", port_name: "Чорноморськ", berth_name: "Причал № 1", operator_name: "ДП «МТП «Чорноморськ»", cargo_name: "Контейнери", volume: 540.2 },
    { period: "2026-10", port_name: "Ізмаїл", berth_name: "Причал № 7", operator_name: "ДП «Ізмаїльський МТП»", cargo_name: "Навалочні", volume: 310.5 }
  ],
  corridors: [
    { period: "2026-10", cluster: "Великі порти", port_name: "Одеса", total_volume: 1410.6, grain_volume: 980.0, vessels: 45 },
    { period: "2026-10", cluster: "Великі порти", port_name: "Чорноморськ", total_volume: 1065.3, grain_volume: 520.0, vessels: 32 },
    { period: "2026-10", cluster: "Великі порти", port_name: "Південний", total_volume: 1960.0, grain_volume: 410.0, vessels: 37 }
  ],
  attacks: [
    {
      event_date: "2026-09-18",
      objects_total: 12,
      objects_delta: 1,
      vessels_total: 4,
      vessels_delta: 0,
      casualties_total: 2,
      casualties_delta: 0
    },
    {
      event_date: "2026-10-22",
      objects_total: 13,
      objects_delta: 1,
      vessels_total: 5,
      vessels_delta: 1,
      casualties_total: 2,
      casualties_delta: 0
    }
  ],
  notes: [
    {
      period: "2026-10",
      port_name: "Південний",
      operator_name: "ДП «МТП «Південний»",
      reasons: "Зростання експортних партій ЗРС морським коридором",
      actions: "Оптимізація обробки суден на глибоководних причалах"
    }
  ],
  operatorsDict: [
    { id: 1, raw_name: "МТП Південний", canonical_name: "ДП «МТП «Південний»", port_name: "Південний", ownership_type: "Державна" },
    { id: 2, raw_name: "Бруклін-Київ", canonical_name: "ТОВ «Бруклін-Київ»", port_name: "Одеса", ownership_type: "Приватна" },
    { id: 3, raw_name: "МТП Чорноморськ", canonical_name: "ДП «МТП «Чорноморськ»", port_name: "Чорноморськ", ownership_type: "Державна" }
  ]
};
window.demoData = window.DEMO_DATA;