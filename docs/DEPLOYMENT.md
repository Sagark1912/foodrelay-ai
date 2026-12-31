# Put FoodRelay online

The API runs on Render, the website on Vercel. Both have free plans. Supabase is optional, but Render's free plan loses local files whenever it sleeps, so without Supabase open rescues are lost then.

## 1. GitHub

Create a **public** repository and push this folder. `.env` is ignored by git; check that it isn't in the list of files before you push.

## 2. Supabase (optional, recommended)

1. Create a project. Open **SQL Editor**, paste `backend/supabase.sql`, run it.
2. From the project's API settings, copy the project URL and a **secret** (or service_role) key. Never put this key in the website.

## 3. Render

1. **New > Blueprint**, choose the repository. It reads `render.yaml`.
2. Fill in `ADAPTION_API_KEY`, and `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` if you use them. Leave `ALLOWED_ORIGINS` as `http://localhost:5173` for now.
3. When it is live, open `https://YOUR-API.onrender.com/api/health`. You should see `"ok": true` and Adaption listed as ready.

## 4. Vercel

1. **Add New > Project**, choose the repository, set **Root Directory** to `frontend`.
2. Add an environment variable `VITE_API_URL` = `https://YOUR-API.onrender.com`, then deploy.
3. Copy the website address into `ALLOWED_ORIGINS` on Render, with no slash at the end. Render restarts by itself.

## 5. Check it the way a judge would

- Open the website in a private window. Start a rescue, cancel a driver, and let it finish.
- Scan a ticket's QR code with a phone on mobile data.
- Reload in the middle of a rescue. It should carry on.

## Before the demo

- Render's free plan sleeps after 15 minutes without visitors and takes about a minute to wake. Open the site a few minutes before anyone else does.
- Adaption's docs give the free plan 25 requests a minute. A decision usually takes two. `ADAPTION_DAILY_REQUESTS` stops spending after 600 a day.
- Without a disk, the Adaption activity page starts from zero whenever Render restarts. Run one rescue before showing it.
