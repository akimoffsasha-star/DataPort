// Демо-дані для локального перегляду без підключення до Supabase
(function () {
  function getDemoDataset() {
    return {
      source: "demo",
      cargoView: [
        {
          report_date: "2026-10-01",
          period_str: "2026-10",
          direction: "Експорт",
          cluster: "Дунайський кластер",
          port_name: "Ізмаїльський морський порт",
          operator_name: "ДП «Ізмаїльський МТП»",
          ownership_type: "Державний",
          cargo_name: "Зернові вантажі",
          group_level_1: "Суховантажні сипучі",
          group_level_2: "Хлібні",
          unit: "тис. тонн",
          volume: 412.4,
          volume_prev_month: 388.0,
          volume_prev_year: 355.0
        },
        {
          report_date: "2026-10-01",
          period_str: "2026-10",
          direction: "Експорт",
          cluster: "Дунайський кластер",
          port_name: "Ренійський морський порт",
          operator_name: "Приватний термінал Рені",
          ownership_type: "Приватний на причалах АМПУ",
          cargo_name: "Олія",
          group_level_1: "Наливні",
          group_level_2: "Олія",
          unit: "тис. тонн",
          volume: 164.8,
          volume_prev_month: 171.2,
          volume_prev_year: 149.0
        },
        {
          report_date: "2026-10-01",
          period_str: "2026-10",
          direction: "Експорт",
          cluster: "Велика Одеса",
          port_name: "Одеський морський порт",
          operator_name: "Одеський зерновий термінал",
          ownership_type: "Приватний на власних причалах",
          cargo_name: "Зернові вантажі",
          group_level_1: "Суховантажні сипучі",
          group_level_2: "Хлібні",
          unit: "тис. тонн",
          volume: 685.0,
          volume_prev_month: 640.0,
          volume_prev_year: 590.0
        },
        {
          report_date: "2026-10-01",
          period_str: "2026-10",
          direction: "Імпорт",
          cluster: "Велика Одеса",
          port_name: "Морський порт Чорноморськ",
          operator_name: 'Морський торговельний порт "Чорноморськ"',
          ownership_type: "Державний",
          cargo_name: "Контейнери(теu)",
          group_level_1: "Спецпоказники",
          group_level_2: "Контейнери",
          unit: "TEU",
          volume: 14250,
          volume_prev_month: 13100,
          volume_prev_year: 11800
        },
        {
          report_date: "2026-10-01",
          period_str: "2026-10",
          direction: "Експорт",
          cluster: "Велика Одеса",
          port_name: 'Морський порт "Південний"',
          operator_name: 'ДП «МТП «Південний»',
          ownership_type: "Державний",
          cargo_name: "Руда всяка",
          group_level_1: "Суховантажні сипучі",
          group_level_2: "Руда всяка",
          unit: "тис. тонн",
          volume: 530.6,
          volume_prev_month: 502.0,
          volume_prev_year: 470.0
        },
        {
          report_date: "2026-09-01",
          period_str: "2026-09",
          direction: "Експорт",
          cluster: "Дунайський кластер",
          port_name: "Ізмаїльський морський порт",
          operator_name: "ДП «Ізмаїльський МТП»",
          ownership_type: "Державний",
          cargo_name: "Зернові вантажі",
          group_level_1: "Суховантажні сипучі",
          group_level_2: "Хлібні",
          unit: "тис. тонн",
          volume: 388.0,
          volume_prev_month: 370.0,
          volume_prev_year: 340.0
        }
      ],
      vessels: [
        { report_date: "2026-10-01", period_str: "2026-10", cluster: "Дунайський кластер", port_name: "Ізмаїльський морський порт", vessels_count: 148 },
        { report_date: "2026-10-01", period_str: "2026-10", cluster: "Дунайський кластер", port_name: "Ренійський морський порт", vessels_count: 74 },
        { report_date: "2026-10-01", period_str: "2026-10", cluster: "Велика Одеса", port_name: "Одеський морський порт", vessels_count: 112 },
        { report_date: "2026-10-01", period_str: "2026-10", cluster: "Велика Одеса", port_name: "Морський порт Чорноморськ", vessels_count: 89 },
        { report_date: "2026-10-01", period_str: "2026-10", cluster: "Велика Одеса", port_name: 'Морський порт "Південний"', vessels_count: 66 },
        { report_date: "2026-09-01", period_str: "2026-09", cluster: "Дунайський кластер", port_name: "Ізмаїльський морський порт", vessels_count: 139 }
      ],
      notes: [
        {
          report_date: "2026-10",
          port_name: "Ізмаїльський морський порт",
          operator_name: "ДП «Ізмаїльський МТП»",
          decline_reason: "Погодні обмеження на гирлі Бистре та коливання фрахтових ставок",
          work_done: "Проведено днопоглиблювальні та регламентні роботи біля причалів"
        }
      ],
      operators: [
        { operator_id: 1, raw_name: "ДП «Ізмаїльський МТП»", canonical_name: "ДП «Ізмаїльський МТП»", port_name: "Ізмаїльський морський порт", ownership_type: "Державний" },
        { operator_id: 2, raw_name: "Одеський зерновий термінал", canonical_name: "Одеський зерновий термінал", port_name: "Одеський морський порт", ownership_type: "Приватний на власних причалах" },
        { operator_id: 3, raw_name: 'ДП «МТП «Південний»', canonical_name: 'ДП «МТП «Південний»', port_name: 'Морський порт "Південний"', ownership_type: "Державний" }
      ],
      corridorsCargo: [
        { report_date: "2026-09-01", period_str: "2026-09", cluster: "Велика Одеса", port_name: "Одеський морський порт", metric_type: "Всього", volume: 1520.0 },
        { report_date: "2026-09-01", period_str: "2026-09", cluster: "Велика Одеса", port_name: "Одеський морський порт", metric_type: "Зерно", volume: 940.0 },
        { report_date: "2026-09-01", period_str: "2026-09", cluster: "Велика Одеса", port_name: "Одеський морський порт", metric_type: "Інші вантажі (незернові)", volume: 580.0 },
        { report_date: "2026-10-01", period_str: "2026-10", cluster: "Велика Одеса", port_name: "Одеський морський порт", metric_type: "Всього", volume: 1680.0 },
        { report_date: "2026-10-01", period_str: "2026-10", cluster: "Велика Одеса", port_name: "Одеський морський порт", metric_type: "Зерно", volume: 1050.0 },
        { report_date: "2026-10-01", period_str: "2026-10", cluster: "Велика Одеса", port_name: "Одеський морський порт", metric_type: "Інші вантажі (незернові)", volume: 630.0 }
      ],
      corridorsVessels: [
        { report_date: "2026-09-01", period_str: "2026-09", cluster: "Велика Одеса", port_name: "Одеський морський порт", vessels_count: 105 },
        { report_date: "2026-10-01", period_str: "2026-10", cluster: "Велика Одеса", port_name: "Одеський морський порт", vessels_count: 112 }
      ],
      corridorsAttacks: [
        { attack_date: "2026-09-15", period_str: "2026-09", objects_damaged: 12, vessels_damaged: 3, casualties: 2, delta_objects: 2, delta_vessels: 1, delta_casualties: 0 },
        { attack_date: "2026-10-18", period_str: "2026-10", objects_damaged: 14, vessels_damaged: 4, casualties: 2, delta_objects: 2, delta_vessels: 1, delta_casualties: 0 }
      ]
    };
  }

  window.DataPortDemo = getDemoDataset;
})();
