# DataPort — аналітика морських портів

Вебзастосунок (HTML + Vanilla JS) на **GitHub Pages** з базою даних у **Supabase**. Без серверів і без Streamlit:
Excel-файли розбираються прямо в браузері (SheetJS), графіки — Chart.js, експорт — `.xlsx` / `.pdf`.



## Повний режим (обов’язково)

Без налаштованого Supabase застосунок **не працює в демо**: потрібні Auth + RLS + schema.

1. **Supabase → SQL Editor** → виконати `supabase/schema.sql` (ідемпотентно).
2. **Authentication → Users** → створити користувача (email/пароль).
3. Видати роль запису:
   ```sql
   update auth.users
      set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
    where email = 'your@email.gov.ua';
   ```
   Після цього користувач має вийти й увійти знову.
4. **Project Settings → API** → скопіювати `Project URL` і `anon public` key.
5. **GitHub → Settings → Secrets and variables → Actions → Variables**:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
6. **Settings → Pages → Source: GitHub Actions**, запушити в `main`.
7. Увійти на сайті своїм email/паролем → **Імпорт** → обрати кілька `.xlsx` «з ПО» → **Обробити та зберегти в Supabase**.

### Що пишеться в БД

| Тип файлу | Таблиці |
|-----------|---------|
| 23-м (з ПО) | `dim_ports`, `dim_operators`, `dim_cargo`, `fact_cargo_turnover` (заміна за report_date+direction) |
| 25-вод (помісячний, з ПО) | `fact_port_vessels`, `fact_operator_notes` |
| Коридори | `fact_corridors_cargo`, `fact_corridors_vessels`, `fact_corridors_attacks` (повна заміна) |
| Форми 12/13 | лише локальна сесія (суднозаходи/причали) — окремі fact-таблиці в schema поки не винесені |

Накопичувальні файли («січень–жовтень») і «без ПО» парсер **свідомо відхиляє**.

```
web/                    статичний сайт (його публікує GitHub Pages)
  index.html, styles.css, app.js
  supabase_client.js    вхід (Supabase Auth), REST-запити з пагінацією, запис
  etl_parser.js         парсер форм 23-м, 25-вод та «Коридори»
  reports.js, demo_data.js, config.js
supabase/schema.sql     таблиці, індекси, представлення v_cargo_analytics, RLS
tests/                  юніт-тести парсера + скрипт перевірки на реальних файлах
.github/workflows/      deploy-pages (деплой), keep-supabase-alive, ci
```

## Перший запуск (один раз)

### 1. Supabase
1. **SQL Editor → вставте `supabase/schema.sql` → Run.** Скрипт ідемпотентний, наявні дані не видаляє
   (додає ключ `fact_id`, індекси, перестворює представлення, вмикає RLS).
2. **Authentication → Providers → Email**: вимкніть **Allow new users to sign up** (акаунти створює лише адміністратор).
3. **Authentication → Users → Add user**: створіть користувачів (email + пароль).
4. Видайте ролі (у SQL Editor). `admin`/`editor` можуть завантажувати й видаляти дані, решта — лише читати:
   ```sql
   update auth.users
      set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
    where email = 'user@example.com';
   ```
   Після зміни ролі користувач має вийти й увійти знову.
5. **Project Settings → API**: скопіюйте `Project URL` та `anon public` ключ. **`service_role` ключ у репозиторій не потрапляє ніколи.**

### 2. GitHub
1. **Settings → Secrets and variables → Actions → вкладка Variables**: додайте `SUPABASE_URL` та `SUPABASE_ANON_KEY`.
   (anon-ключ публічний за задумом: дані захищені входом і RLS, а не таємністю ключа.)
2. **Settings → Pages → Source: GitHub Actions**.
3. Запуште в `main` — workflow `Deploy to GitHub Pages` проженe тести, згенерує `web/config.js` із Variables і опублікує сайт
   на `https://<користувач>.github.io/<репозиторій>/`.
4. Workflow `Keep Supabase alive` щоразу через 4 дні пінгує БД, щоб безкоштовний проєкт не призупинявся.

## Щомісячна робота
`📤 Завантаження Excel` → оберіть файли **«з ПО»** (`23-м`, `25-вод`) за один місяць → *Обробити та зберегти*.
Кнопка «Лише перевірити» розбирає файл без запису в БД. Файл «Коридори» (історія + атаки) завантажується окремо
і **цілком перезаписує** таблиці коридорів.

Парсер відхиляє/попереджає про:
* **накопичувальні файли** («січень–жовтень») — вони не є даними за один місяць;
* файли **«без ПО»** — у них немає операторів, нічого не записується;
* розбіжність суми по оператору з рядком `ВСЬОГО ВАНТАЖІВ`, суму суден по портах ≠ «Всього по всім морським портам»,
  рядки вантажів, яких немає в `CARGO_META`.

## Локальна розробка
```bash
npm ci
npm test                                   # юніт-тести парсера
npm run serve                              # http://localhost:3000 (демо-режим, якщо config.js без ключів)
node tests/validate-real-files.mjs <папка_з_xlsx>   # контрольні суми на реальних файлах
```
Реальні звіти відомства (`*.xlsx`) у `.gitignore` — у репозиторій їх не комітьте.

## Безпека
* Пароль у коді відсутній: вхід через **Supabase Auth**, дані — через **RLS** (`supabase/schema.sql`, розділ 4).
  Без входу таблиці повертають порожній результат; запис — лише `admin`/`editor`.
* Усе, що потрапляє в `innerHTML` (дані з БД та Excel), екранується; на сторінці діє Content-Security-Policy.
* Сторінка на GitHub Pages публічна, але без облікового запису даних не видно.
