# food-tracker

Snap a photo of your food, get calories, protein, fat and carbs, and track your day.
Runs as a web app you add to your iPhone home screen, and works on any computer browser.

- **Food recognition:** Google Gemini (free tier) names each food and estimates grams.
- **Nutrition data:** [USDA FoodData Central](https://fdc.nal.usda.gov/) (public domain, CC0). Nutrition data provided by USDA FoodData Central.
- **Storage and login:** Supabase (free tier).
- **Hosting:** GitHub Pages (free).

Everything here is free. No API keys live in this repo: the Gemini and USDA keys are
Supabase secrets, and the Supabase *publishable* key in `config.js` is safe to share
because every table uses Row Level Security.

## One-time setup

All in the [Supabase dashboard](https://supabase.com/dashboard/project/ubgojjocsvkydopfctyf).

1. **Database.** SQL Editor → New query → paste [`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql) → Run.
2. **Photo function.** Edge Functions → Deploy a new function → Via editor. Name it `analyze-food`,
   replace the sample code with [`supabase/functions/analyze-food/index.ts`](supabase/functions/analyze-food/index.ts), then Deploy.
3. **Secrets.** Edge Functions → Secrets. Add `GEMINI_API_KEY` and `USDA_API_KEY`.
4. **Login redirect.** Authentication → URL Configuration → Site URL:
   `https://simonlogan323.github.io/food-tracker/`
5. **Hosting.** In this repo: Settings → Pages → Deploy from a branch → `main`, `/ (root)`.

## Put it on your iPhone

Open `https://simonlogan323.github.io/food-tracker/` in Safari → Share → **Add to Home Screen**.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The app |
| `config.js` | Supabase URL and publishable key |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home-screen app support |
| `supabase/migrations/` | Database tables and security rules |
| `supabase/functions/analyze-food/` | Photo → foods → USDA nutrition |
