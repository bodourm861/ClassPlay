# Putting ClassPlay online (free, about 15 minutes)

You need two free accounts. Neither one asks for a credit card:

| What | Service | Why |
|---|---|---|
| Database, teacher login, live updates, file storage | **Supabase** (Free plan) | Keeps your library and runs the live games |
| The website itself | **GitHub Pages** (free) | Gives you a web address to share with students |

> Want to try it first? Upload the folder to GitHub Pages (step 3) **without** doing step 1–2.
> It opens in **Demo mode**: everything works, but only inside your own browser (open student links in other tabs).

---

## Step 1: Create the Supabase project

1. Go to **supabase.com** and click **Start your project**. Sign up with your email or GitHub.
2. Click **New project**. Choose a name (e.g. `classplay`), type a database password (save it somewhere), pick the region **closest to your school**, and keep the **Free** plan.
3. Wait about 1–2 minutes until the project is ready.

## Step 2: Create the tables (copy and paste once)

1. In the left menu open **SQL Editor** and click **New query**.
2. Open the file `supabase/schema.sql` from this folder, copy **everything**, and paste it into the editor.
3. Click **Run**. You should see *Success. No rows returned*.

Then:

4. Left menu → **Authentication → Sign In / Providers** → make sure **Email** is enabled.
   *Tip:* to avoid waiting for confirmation emails, you can turn **Confirm email** off. You are the only person who creates a teacher account.
5. Left menu → **Project Settings → API** (on some projects: **API Keys**). Copy:
   * the **Project URL** (looks like `https://abcdxyz.supabase.co`)
   * the **anon public** key (newer projects call it **publishable** key). Do **not** use the `service_role`/secret key.
6. Open `js/config.js` in any text editor (Notepad is fine) and paste them between the quotes:

```js
export const SUPABASE_URL = 'https://abcdxyz.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOi...';
```

## Step 3: Put the website online with GitHub Pages

1. Create a free account at **github.com**.
2. Click **+ → New repository**. Name it `classplay` and set it to **Public**. The free GitHub Pages plan needs a public repository. The code holds no secrets: the anon key is designed to be public, and your data is protected by the database rules.
3. On the new repository page click **uploading an existing file**. Drag in **all the files and folders inside** the `classplay` folder (`index.html`, `teacher.html`, `play.html`, `css`, `js`, `supabase`…). Then click **Commit changes**.
4. Go to **Settings → Pages**. Under *Build and deployment* choose **Deploy from a branch**, branch **main**, folder **/(root)**, then **Save**.
5. After about a minute your site is live at
   `https://YOUR-GITHUB-NAME.github.io/classplay/`

*Alternative:* Netlify Drop (app.netlify.com/drop) also works by dragging the folder in. Its free plan now runs on monthly credits and pauses the site when they run out, so GitHub Pages is the safer free choice.

## Step 4: Connect the two and create your teacher account

1. In Supabase → **Authentication → URL Configuration**, set **Site URL** to
   `https://YOUR-GITHUB-NAME.github.io/classplay/teacher.html`. Password-reset emails then link back to your site.
2. Open `https://YOUR-GITHUB-NAME.github.io/classplay/teacher.html`.
3. Click **Create account**, enter your email and a password. If you left *Confirm email* on, click the link in the email first. Then sign in.
4. The green badge in the menu should say **● Live (Supabase)**.

## Step 5: First test with a colleague or your own phone

1. Create a lesson → upload a worksheet → **Generate** → **Approve** → **▶ Start live game**.
2. Click **🔗 Copy link** and open it on your phone (or send it to a colleague).
3. Enter a name → you appear on the teacher screen → **Start game** → **Show question 1** → answer on the phone → **Close** → **Reveal** → **Next**.

---

## Free-plan limits (as published by Supabase)

| Limit | Free plan | What it means for a class |
|---|---|---|
| Live connections at the same time | 200 | about 6 classes of 30 playing at the same moment |
| Real-time messages | 2 million / month | a 40-minute lesson with 30 students uses roughly 5,000–10,000 |
| Database | 500 MB | thousands of lessons and questions (text is tiny) |
| File storage (original worksheets) | 1 GB | roughly 200–1,000 worksheets depending on size |
| Data transfer | 5 GB / month | comfortably enough for daily lessons |
| **Pausing** | after **7 days without any use** | Your data is kept. Open supabase.com → your project → **Restore project**, wait a minute, and you're back. Use it at least weekly or restore it after holidays. |

ClassPlay never needs a paid upgrade. If a limit is ever reached, Supabase stops the extra usage. It does not charge you, because the free plan has no card attached.

## Updating ClassPlay later

Upload the changed files to the same GitHub repository (they replace the old ones). Your lessons and results stay in Supabase.

## Troubleshooting

* **“Cannot connect”** → check the two values in `js/config.js` (no extra spaces, keep the quotes).
* **Students see “We could not find that game”** → the project may be paused (see above), or the code was mistyped.
* **Teacher sign-up email never arrives** → turn off *Confirm email* (Step 2.4) and sign up again, or check the spam folder.
* **Opening `teacher.html` by double-clicking the file shows nothing** → browsers block this for security. Use the GitHub Pages address, or for local testing run `python3 -m http.server` in the folder and open `http://localhost:8000/teacher.html`.
