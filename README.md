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

You only do this once. Never paste a key into a chat or a file: keys go only in GitHub's Secrets page (step 4).

### 1. The X account

1. Make a new X account for the bot.
2. Signed in **as the bot account**, go to **console.x.com**, create an app, and buy a small amount of credits ($5–10 lasts a while). Set a monthly spending limit there too.
3. In the app's settings, set the app permissions to **Read and write**.
4. Generate and save four values: **API Key**, **API Key Secret**, **Access Token** and **Access Token Secret**. Generate the Access Token *after* switching to Read and write. If you generated it earlier, regenerate it, or posting will be refused.
5. X's automation rules require two things on the bot's profile:
   - **The Automated label:** in the bot account's settings, find Automation under your account information, and pick the human account that manages it. This links the bot to that account publicly, so if you'd rather not tie it to your personal account, make a separate "manager" account first.
   - **A bio that says it's a bot and who runs it.** Something like: *"Soft, faded Victorian scenes, from pretty to quietly wrong. AI-generated, hand-picked, automated posting."*

### 2. The OpenAI API key

1. Go to **platform.openai.com** (this is separate from a ChatGPT subscription and billed on its own), add a payment method and a monthly budget limit.
2. Create an API key and save it.
3. OpenAI may ask you to verify your organization (a photo ID check) before it lets you use its image models. If image generation fails with a "verification" message, that's why.

### 3. The GitHub repo

1. Make a GitHub account if you don't have one (or a separate one for the bot).
2. Create a **public** repository named `arcadia-after-hours`. It has to be public for the pictures to show up inside the approval issue. No keys live in the code, so nothing private is exposed.
3. Put these files in it (Claude can push them for you, or use **Add file → Upload files** on github.com from a computer and drag the whole folder in, including the hidden `.github` folder).

### 4. Secrets

Repo → **Settings → Secrets and variables → Actions → Secrets tab → New repository secret.** Add five:

| Name | Value |
|---|---|
| `OPENAI_API_KEY` | your OpenAI key |
| `X_API_KEY` | X API Key |
| `X_API_SECRET` | X API Key Secret |
| `X_ACCESS_TOKEN` | X Access Token |
| `X_ACCESS_SECRET` | X Access Token Secret |

### 5. A practice run (nothing gets posted)

1. Same page, **Variables tab**: add `DRY_RUN` = `true`. If you're not on Eastern time, also add `TIMEZONE` (for example `America/Chicago`).
2. **Actions tab:** if GitHub asks, enable workflows. Click **Arcadia After Hours → Run workflow**, choose `generate`, and run it. After a few minutes a batch issue appears.
3. Tick two or three images in the issue.
4. Run the workflow again with `post`. The issue line gets a 🧪 instead of posting, and the run's log shows the exact post text.
5. When it all looks right, change `DRY_RUN` to `false`. From then on it runs by itself.

---

## Settings

All optional. Set them under **Settings → Secrets and variables → Actions → Variables**. Changes apply from the next hourly run.

| Variable | Default | What it does |
|---|---|---|
| `PAUSED` | `false` | `true` stops everything (no batches, no posts) until you set it back. |
| `DRY_RUN` | `false` | `true` does everything except actually posting to X. |
| `TIMEZONE` | `America/New_York` | Your time zone, for all the hours below. |
| `POST_HOURS` | `0,2,4,…,22` | Which hours get a post (every 2 hours, 12 a day). `0-23` = hourly; `8-23` = 8 AM to 11 PM; `9,13,17,21` = four a day. |
| `BATCH_HOUR` | `7` | When the day's batch is made. |
| `BATCH_SIZE` | `18` | Images per batch, a little over the 12 posting slots so you have room to say no. More choice costs more. |
| `LEVEL1_HOURS` | `7-17` | Hours that prefer Level 1. |
| `LEVEL2_HOURS` | `18-22` | Hours that prefer Level 2. |
| `LEVEL3_HOURS` | `23-6` | Hours that prefer Level 3. The batch's level mix follows these. |
| `IMAGE_QUALITY` | `high` | `low`, `medium` or `high`. |
| `IMAGE_MODEL` | `gpt-image-2.6-sunburst` | OpenAI image model. `gpt-image-2.6-flare` is the faster one. |
| `CAPTION_MODEL` | `gpt-6-luna` | The small model that writes captions and alt text. |
| `BASE_HASHTAG` | `#DrownedArcadia` | The tag on every post. The second tag is picked per post from `src/style.mjs`. |
| `BATCH_LIFE_HOURS` | `22` | How long a batch stays open before it can close. |

**The captions' voice and the hashtag lists** are in `src/style.mjs`, written in plain English. Edit that file on github.com to change them.

**When the prompt generator changes,** replace `generator/generator.html` with the new page and the bot picks up every change automatically. It drives the real generator, so prompts come out exactly as the page writes them. The bot skips anything the generator flags with a warning, and never uses the early digital camera finish.

## Cost, roughly

- **X:** about $0.015 per post. Posts never include links, since a post with a link costs about 13× more. Every 2 hours comes to about $5.50 a month.
- **OpenAI:** about 4–5¢ per high-quality image, plus a fraction of a cent for each caption. An 18-image batch every day comes to about $25 a month. `BATCH_SIZE` and `IMAGE_QUALITY` are the levers.

Set spending limits on both services and nothing can run away.

## If something goes wrong

GitHub emails you when a run fails. The run's log (Actions tab → the red run) says what happened in plain words. Common ones:

- **"Missing secret(s)":** a secret name is misspelled or missing (step 4).
- **X 401/403:** the Access Token was made before the app was switched to Read and write. Regenerate it and update the two secrets.
- **X 402 or a credits message:** the X credit balance is empty.
- **OpenAI 401 / quota / billing:** the key is wrong, or the budget is used up.
- **"verification":** OpenAI wants the organization verification from step 2.
- **Model not found:** OpenAI retired a model name. Set `IMAGE_MODEL` or `CAPTION_MODEL` to the current one.

To run anything by hand: **Actions → Arcadia After Hours → Run workflow** and pick `generate`, `post`, or `preview` (prints sample prompts, costs nothing).
