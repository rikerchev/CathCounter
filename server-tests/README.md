# Сървърни тестове

Тестват СЪРВЪРНИЯ код (`server/`) срещу истинска Postgres база: вход и регистрация, права и маскиране на данни, лични данни на инвентара, push сигнали, временни пощи, опити за регистрация, парола на Google акаунти.

## Пускане в GitHub (автоматично)
Файлът `ci-github/server-tests.yml` се копира в `.github/workflows/server-tests.yml`. След това всеки push към `main` пуска тестовете (GitHub -> Actions -> "Сървърни тестове"). Червено = някой тест се е счупил; отворете изпълнението и вижте реда с `FAIL`.

## Пускане на вашия компютър (по желание)
Нужни са Node 22 и Postgres (например Docker: `docker run -d --name cc-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=cctest -p 5433:5432 postgres:16`).

```
npm install --no-save --no-package-lock postgres bcryptjs jsonwebtoken nodemailer @vercel/functions tsx@4 typescript@5 @types/node@22
psql postgresql://postgres:test@127.0.0.1:5433/cctest -v ON_ERROR_STOP=1 -f server/schema/schema.sql
DATABASE_URL=postgresql://postgres:test@127.0.0.1:5433/cctest node server-tests/run.mjs
```

## Важно
- САМО тестова база. Тестовете ИЗТРИВАТ редове от users, catches, baits и др. `run.mjs` отказва да тръгне, ако името на базата не съдържа `test` или `ci`.
- Никога срещу Supabase на catchcount.app.
- Нов тест = нов файл `tN.ts` със същия вид (брои `chk`, на края `process.exit(bad ? 1 : 0)`); `run.mjs` го намира сам.
- `_setup.ts` създава таблиците, които сървърът прави сам при първа употреба; `_users.ts` слага двамата потребители за push тестовете.
