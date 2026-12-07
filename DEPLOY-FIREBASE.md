# Putting ClassPlay online with Firebase (free Spark plan, about 15 minutes)

Use this guide **instead of** DEPLOY.md if you choose Firebase rather than Supabase.
You need two free accounts. Neither asks for a credit card: a **Google account** (for Firebase) and **GitHub** (for the website).

## Step 1: Create the Firebase project
1. Open **console.firebase.google.com** and sign in with your Google account.
2. Click **Create a project** (or *Add project*). Name it `classplay` and continue.
3. When asked about Google Analytics, you can switch it **off**. Click **Create project**.
4. The project starts on the free **Spark** plan. Do **not** upgrade to Blaze.

## Step 2: Switch on sign-in
1. Left menu → **Build → Authentication** → **Get started**.
2. In the **Sign-in method** tab enable:
   * **Email/Password** (for you, the teacher). Turn on the first switch only, then click **Save**.
   * **Anonymous** (for students. It is invisible to them, and they still only type their first name). Click **Save**.

## Step 3: Create the database
1. Left menu → **Build → Firestore Database** → **Create database**.
2. Choose the **Standard** edition if asked, pick the location closest to your school, and choose **Start in production mode**. Click **Create**.
3. Open the **Rules** tab. Delete everything there, then paste the whole content of `firebase/firestore.rules` from this folder.
4. Click **Publish**.

## Step 4: Connect the website to Firebase
1. Click the ⚙️ gear next to *Project Overview* → **Project settings** → **General** tab.
2. Under **Your apps** click the web icon **`</>`**. Type a nickname (e.g. `classplay-web`), do **not** tick Firebase Hosting, and click **Register app**.
3. You will see a `firebaseConfig` block. Copy each value into `js/config.js`, inside `FIREBASE_CONFIG`:

```js
export const FIREBASE_CONFIG = {
  apiKey: 'AIza....',
  authDomain: 'classplay-xxxx.firebaseapp.com',
  projectId: 'classplay-xxxx',
  storageBucket: 'classplay-xxxx.firebasestorage.app',
  messagingSenderId: '1234567890',
  appId: '1:1234567890:web:abcdef',
};
```
Leave `SUPABASE_URL` empty. These values are designed to be public. Your data is protected by the rules from Step 3.

## Step 5: Put the website online (GitHub Pages)
1. Create a free account at **github.com** → **+ → New repository** → name `classplay` → **Public** → *Create*.
2. Click **uploading an existing file**. Drag in **everything inside** the `classplay` folder, then **Commit changes**.
3. **Settings → Pages** → *Deploy from a branch* → branch **main**, folder **/(root)** → **Save**.
4. After about a minute: `https://YOUR-GITHUB-NAME.github.io/classplay/`

## Step 6: Allow your website address in Firebase
Firebase → **Authentication → Settings → Authorized domains → Add domain**, then type `YOUR-GITHUB-NAME.github.io`.

## Step 7: Create your teacher account and test
1. Open `https://YOUR-GITHUB-NAME.github.io/classplay/teacher.html` → **Create account** (email + password).
2. The menu badge should say **● Live (Firebase)**.
3. Create a lesson → upload → Generate → Approve → **▶ Start live game** → open the link on your phone → play one question.

---

## Free Spark-plan limits (published by Firebase)
| | Free per day / total | What it means |
|---|---|---|
| Document reads | 50,000 per day | one 40-minute game with 30 students uses roughly 3,000–6,000, so about 8–15 games a day |
| Document writes | 20,000 per day | far more than needed |
| Stored data | 1 GB | thousands of lessons; original files up to 8 MB each are kept |
| Payment method | none needed | if a quota runs out, that service stops until it resets. You are never charged |

## Important differences from the Supabase version
* **Keep the teacher dashboard open during a game.** On the free plan there is no server code, so your
  dashboard marks the answers. Students still cannot skip, answer twice, answer a closed question,
  answer while paused or after the timer. The Firestore rules refuse all of these.
* No project pausing after 7 days (unlike Supabase).
* Original worksheet files are stored inside the database (max 8 MB each). Cloud Storage needs the paid Blaze plan.

## Troubleshooting
* **“Permission denied”** → the rules were not published (Step 3.3–3.4).
* **Students get an error when joining** → *Anonymous* sign-in is not enabled (Step 2).
* **“This sign-in method is not switched on”** → enable *Email/Password* (Step 2).
* **“The free daily Firebase quota has been used up”** → it resets the next day.
