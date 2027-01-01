# Museum Map

Choose the museum you are in, take a picture of a piece or type its name, and read about it: what it is, when and how it was made, its story and its artist. If you like it, save it to your map. Saved finds are private unless you share them with friends.

## Set it up once

### 1. Supabase (the database)

1. Open your project at https://supabase.com/dashboard
2. Open **SQL Editor**, paste everything from [`supabase/setup.sql`](supabase/setup.sql), and click **Run**. It is safe to run again.
3. Open **Authentication > Sign In / Providers** and turn off **Allow new users to sign up**. The app stays locked until you do, because anyone who can sign up could see finds you share with friends.
4. Open **Authentication > Users > Add user > Create new user**. Enter your email and a password, and tick **Auto Confirm User**.

### 2. Vercel (the website)

Open the project, then **Settings > Environment Variables**, and add:

| Name | Value | Where to find it |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://YOUR-PROJECT-ID.supabase.co` | **Connect** button at the top of your Supabase project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The publishable key, starting `sb_publishable_` | Supabase **Settings > API Keys** |
| `GEMINI_API_KEY` | Your Gemini key | https://aistudio.google.com/apikey |

Never use a key that starts with `sb_secret_`. The app refuses it.

Then open **Deployments**, open the menu on the newest one, and choose **Redeploy**. New values only take effect after a redeploy.

If something is missing, the website itself says which setting to fix.

## Add a friend

In Supabase, **Authentication > Users > Add user > Create new user**, tick **Auto Confirm User**, and send them the site link and password. They can change the password under **Account**.

## Good to know

- Supabase pauses free projects after a week without use. Open the Supabase dashboard to resume it.
- Photos go to Google Gemini for recognition. On its free tier, Google may use that content to improve its products.
- The museum stays chosen for 12 hours, or until you tap **Change**.
- Pieces the museum lists on Wikidata come first. Not every museum lists its collection there, and smaller pieces may only show their artist.
- Typing a name searches Wikipedia and Wikidata directly. It never uses Gemini, so it has no daily limit and works without a Gemini key.
- Photos, and the **Ask Gemini** link, use Gemini. A photo is only stored if you save the find.
- Gemini lookups stop at 100 a day for the whole map. The limit is in `supabase/setup.sql`.

- For an independent artist with no Wikipedia article, save the piece with your own title, notes, and their website or Instagram. The search buttons open Google in a new tab and cost nothing.

## Keep it free

- Vercel: stay on **Hobby** and do not start a Pro trial.
- Supabase: keep the organization on **Free**.
- Gemini: in [AI Studio > Projects](https://aistudio.google.com/projects), the key's project should show **Set up billing**. That means no billing account is attached. Leave it that way.

## Work on it locally

Copy `.env.example` to `.env.local`, fill it in, then run `npm install` and `npm run dev`. `node test/rules.mjs` checks the privacy rules in `setup.sql`.

Map data © OpenStreetMap contributors. Article text and images come from Wikipedia.
