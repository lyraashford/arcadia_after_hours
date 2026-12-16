# Arcadia After Hours

Posts Drowned Arcadia images to X: you approve each one, and the bot does everything else.

**How a day goes**

1. **7 AM:** the bot rolls a batch of prompts with the real prompt generator, renders them with OpenAI's image model, writes a caption, two hashtags and alt text for each, and opens a GitHub issue called **☾ Batch · (day)**. You get a notification.
2. **Whenever you like:** open the issue on your phone, tick the images you want to post, and leave the rest unticked. To change a caption, edit the issue and rewrite the `>` line under the picture.
3. **Every 2 hours:** the bot posts the next approved image. Level 1 goes out in daylight hours, Level 2 in the evening, Level 3 overnight. If there's no approved image for that level, it posts any approved one. Approved images that haven't posted yet carry over to the next day.
4. Batch issues close on their own once they've been reviewed and everything ticked has been posted. Every image, rejected ones included, is kept under **Releases** as an archive.

Everything runs on GitHub's free scheduler, so your computer can be off.

---

## One-time setup (about an hour)

You only do this once. Never paste a key into a chat or a file: keys go only in GitHub's Secrets page (step 3).

### 1. The X account

1. Make a new X account for the bot.
2. Signed in **as the bot account**, go to **console.x.com**, create an app, and buy a small amount of credits ($5–10 lasts a while). Set a monthly spending limit there too.
3. In the app's settings, set the app permissions to **Read and write**.
4. Save the app's **Client ID** and **Client Secret**. Then generate a user access token for the bot account with posts set to **Read and write** (plus media write and users read if offered) and **Include refresh token** ticked. Save the **Refresh Token**; the access token itself expires in 2 hours, and the bot makes its own from the refresh token. (New X apps don't get the older Access Token + Secret pair; the bot still supports it for apps that have it.)
5. X's automation rules require two things on the bot's profile:
   - **The Automated label:** in the bot account's settings, find Automation under your account information, and pick the human account that manages it. This links the bot to that account publicly, so if you'd rather not tie it to your personal account, make a separate "manager" account first.
   - **A bio that says it's a bot and who runs it.** Something like: *"Soft, faded Victorian scenes, from pretty to quietly wrong. AI-generated, hand-picked, automated posting."*

### 2. The OpenAI API key

1. Go to **platform.openai.com** (this is separate from a ChatGPT subscription and billed on its own), add a payment method and a monthly budget limit.
2. Create an API key and save it.
3. OpenAI may ask you to verify your organization (a photo ID check) before it lets you use its image models. If image generation fails with a "verification" message, that's why.

### 3. Secrets (where the keys go)

Repo → **Settings → Secrets and variables → Actions → New repository secret.** Add these:

| Name | Value |
|---|---|
| `OPENAI_API_KEY` | your OpenAI key |
| `X_CLIENT_ID` | X Client ID |
| `X_CLIENT_SECRET` | X Client Secret |
| `X_REFRESH_TOKEN` | X Refresh Token |

X hands out a new refresh token every time the bot uses one, so after the first run the bot keeps the newest one itself, encrypted, on a private draft release called `x-auth-state` (leave it alone). If you ever generate a new refresh token on X and update the `X_REFRESH_TOKEN` secret, the bot switches to it automatically.

Until a key is added, the hourly run just waits for it, without errors.

### 4. Practice mode

`settings.txt` starts with `DRY_RUN=true`: everything runs, but nothing goes to X. As soon as the OpenAI key is added, the next hourly run makes a batch (at any time of day, if today's batch hasn't been made yet). Tick a few, and at the next posting hour the line gets a 🧪 instead of a post. Once the X keys are in, the 🧪 line also says whether the X sign-in worked. When it all looks right, change it to `DRY_RUN=false`.

---

## Posting your own images

The pinned issue **📥 My own images** is your inbox. Comment on it with one image per comment (the image button in the GitHub app, or drag it into the box on a computer). Any text in the comment becomes the caption; hashtags at the end become the tags. Leave the text empty and the bot writes a title, tags and alt text. Your images jump the line and take the next posting slot. When one is posted, the bot replies under your comment with a ✅ and the link; delete your comment before then to cancel. Anything below a line of just `---` (or a line starting `Notes:`) is private notes: never posted, but archived with the image. Posted images and their caption, tags, notes and link are archived under **Releases → My own images**. The issue is locked, so only you can add to it (it's still public to read, like the rest of the repo).

## Settings

Everything you'd want to change is in **`settings.txt`**, with a note above each line. Open it on github.com, tap the pencil, change the value, and tap **Commit changes**. Changes apply from the next hourly run. (A GitHub Actions repo variable with the same name overrides the file, if you ever want that.)

The most useful ones:

- `PAUSED=true` stops everything until you set it back.
- `POST_HOURS` sets when posts go out (every 2 hours by default).
- `BATCH_SIZE` and `IMAGE_QUALITY` are the cost levers.
- `TIMEZONE` sets the clock for all the hours.

**Captions:** `CAPTION_STYLE` in `settings.txt` picks `title` (short gallery-label titles, the default), `note` (a line pencilled on the back of the picture) or `none` (hashtags only). The wording rules and hashtag lists live in `src/style.mjs`, written in plain English.

**When the prompt generator changes,** replace `generator/generator.html` with the new page and the bot picks up every change automatically. It drives the real generator, so prompts come out exactly as the page writes them. The bot skips anything the generator flags with a warning, and never uses the early digital camera finish.

## Cost, roughly

- **X:** about $0.015 per post. Posts never include links, since a post with a link costs about 13× more. Every 2 hours comes to about $5.50 a month.
- **OpenAI:** about 4–5¢ per high-quality image, plus a fraction of a cent for each caption. An 18-image batch every day comes to about $25 a month. `BATCH_SIZE` and `IMAGE_QUALITY` are the levers.

Set spending limits on both services and nothing can run away.

## If something goes wrong

GitHub emails you when a run fails. The run's log (Actions tab → the red run) says what happened in plain words. Common ones:

- **"Missing secret(s)":** a secret name is misspelled or missing (step 3).
- **"X sign-in failed":** the refresh token was rejected. Generate a new token on console.x.com with Include refresh token ticked, and put the new Refresh Token in `X_REFRESH_TOKEN`.
- **X 401/403 when posting:** the token lacks write permission. Regenerate it with posts set to Read and write.
- **X 402 or a credits message:** the X credit balance is empty.
- **OpenAI 401 / quota / billing:** the key is wrong, or the budget is used up.
- **"verification":** OpenAI wants the organization verification from step 2.
- **Model not found:** OpenAI retired a model name. Change `IMAGE_MODEL` or `CAPTION_MODEL` in `settings.txt` to the current one.

To run anything by hand: **Actions → Arcadia After Hours → Run workflow** and pick `generate`, `post`, or `preview` (prints sample prompts, costs nothing).

- **Missing secret(s)** only shows up on hand-started runs; the hourly run waits quietly instead.
