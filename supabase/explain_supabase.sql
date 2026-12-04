-- ============================================================================
-- DataPort · Перевірка продуктивності (EXPLAIN ANALYZE) у Supabase SQL Editor
-- Виділяйте потрібний блок і натискайте Run (без \echo).
-- ============================================================================

-- 1) Факт vs MV: вантажообіг за місяць
explain (analyze, buffers)
select direction, sum(volume) as volume_sum, count(*) as cnt
from fact_cargo_turnover
where report_date >= date '2026-07-01'
  and report_date <  date '2026-08-01'
group by direction;

explain (analyze, buffers)
select direction, sum(volume_sum) as volume_sum, sum(row_count) as cnt
from mv_cargo_monthly_kpi
where period_str = '2026-07'
group by direction;

-- 2) Порт: факт + join vs MV
explain (analyze, buffers)
select p.port_name, f.direction, sum(f.volume) as volume_sum
from fact_cargo_turnover f
join dim_ports p on p.port_id = f.port_id
where f.report_date >= date '2026-01-01'
  and p.port_name = 'Ізмаїльський морський порт'
group by p.port_name, f.direction;

explain (analyze, buffers)
select port_name, direction, volume_sum
from mv_port_month_stats
where port_name = 'Ізмаїльський морський порт'
  and period_str >= '2026-01'
order by period_str;

-- 3) Суднозаходи: факт vs MV (безпечно як для date, так і для text)
explain (analyze, buffers)
select port_name, count(*) as calls, coalesce(sum(cargo_qty), 0) as qty
from fact_ship_calls
where left(report_month::text, 7) = '2026-07'
group by port_name;

explain (analyze, buffers)
select * from mv_ship_calls_month where period_str = '2026-07';

-- 4) Діагностика індексів та стану кешу
select relname as table_name, indexrelname as index_name, idx_scan,
       pg_size_pretty(pg_relation_size(indexrelid)) as index_size
from pg_stat_user_indexes
where schemaname = 'public'
order by idx_scan asc, pg_relation_size(indexrelid) desc
limit 30;

select * from dataport_cache_meta order by cache_name;