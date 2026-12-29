# Owner Handover Guide

This guide explains how to set up and run **Nuvio Community Directory** (`https://nuvio-plugin-library.vercel.app`) without touching code.

## What You Have

- **Public website:** Visitors can browse plugins and HTTP add-ons, filter by language, read the install guide, and send new links through `/submit`.
- **Automatic database:** Once connected on Vercel, listings, submissions, banners, settings, and country counts are stored in Neon Postgres. Tables and starter entries are created automatically on the first visit.
- **Hidden admin panel:** Only you know its web address and password. Anyone guessing `/admin` or `/login` sees a plain 404 page.

## First-Time Setup on Vercel (About 3 Minutes)

### 1. Add the Database

1. Open your project in Vercel.
2. Go to **Storage**, click **Create Database**, and choose **Neon Postgres**.
3. Click **Connect** to link it to this project.

Vercel adds `DATABASE_URL` automatically. You do not need to run SQL or copy any table files; the site creates the tables and loads the initial listings from `data/catalog.json` on first load.

### 2. Add Your 2 Secret Keys

1. In Vercel, go to **Settings** then **Environment Variables**.
2. Add **`ADMIN_PATH`**: pick a random, hard-to-guess slug made of letters, numbers, hyphens, or underscores (at least 8 characters). Example format: `ops-k9m4x2p7`. Avoid obvious words like `admin`, `login`, `dashboard`, or `console`, and never share this URL publicly.
3. Add **`ADMIN_TOKEN`**: create a strong random password with at least 16 characters. Using your password manager's generator is the easiest way. Save both values somewhere safe.
4. *(Optional)* Add **`SITE_URL`** only if you later attach a custom domain. By default it uses `https://nuvio-plugin-library.vercel.app`.
5. Go to **Deployments**, open the menu on the latest deployment, and click **Redeploy**.

### 3. Log In

1. Open `https://nuvio-plugin-library.vercel.app/<your-ADMIN_PATH>` in your browser.
2. Enter your `ADMIN_TOKEN` and click **Sign In**.
3. Confirm that your entries show up on **Overview** and **Entries**.

## Running the Site Day-to-Day

### Adding or Editing a Listing

1. Open **Entries** in the left menu (or the menu button on mobile).
2. Click **Add Entry**, or click **Edit** on an existing row.
3. Fill in the slug (lowercase letters, numbers, and hyphens only, such as `example-addon`), kind (`JS Plugin` or `HTTP Add-on`), name, author, and at least one language.
4. For standard listings, paste an `https://` manifest URL (for example `https://example.com/manifest.json`) and click **Probe** to verify it and pull in details automatically.
5. Turn **Configuration Required** on when a site asks users to build their own personal manifest URL on the creator's page (for example `https://config.example.com`). That shows a **Configure** button on public cards instead of a copy button.
6. Click **Save Entry**.

### Pause, Hold, Pin, and Remove

- **Pause:** Click the pause icon on a row to hide it temporarily from the public site. Click the play icon to bring it back.
- **Hold:** Click the lock icon to hide a listing while keeping a private **Internal note** that only admins can see.
- **Pin (sort order):** Edit an entry and lower its **Sort Order** number (default is `100`). Setting `1` or `10` keeps it near the top of Featured sorting, while healthy entries still stay ahead of offline ones.
- **Remove:** Click the trash icon and confirm **Delete**. This permanently removes the row and writes an entry to the audit log.

### Reviewing Community Submissions

1. Open **Submissions**. New requests from `/submit` wait under **Pending** with a request ID such as `NUV-0001`.
2. Click **Test Manifest** to check whether the submitted `https://` link responds.
3. Choose one action:
   - **Approve & Publish:** Creates or updates the listing and puts it live right away.
   - **Approve on Hold:** Saves the listing in the database but keeps it hidden until you finish checking it.
   - **Reject:** Marks the request rejected with an optional review note.

### Posting or Removing an Announcement Banner

1. Open **Announcements**.
2. Type a short message, pick a tone (**Info**, **Update**, or **Warning**), and optionally add a link label and `https://` URL.
3. Turn **Show on public site** on (and choose whether visitors can close it with **Allow dismiss**).
4. Click **Save Banner**.
5. To hide a banner later, click **Deactivate**, or click the trash icon to delete it.

### Analytics, Sync, Backups, and Settings

- **Analytics:** Open **Analytics** and switch between **7 Days** and **30 Days** to see views, copies, configure clicks, country totals, and top entries. No personal data or tracking cookies are collected.
- **Sync All:** On **System**, click **Sync All Manifests** to re-check every entry's health (`Verified`, `Stale`, or `Offline`). Failed checks keep the last working details instead of wiping them.
- **JSON Backup:** On **System**, click **Export Backup** to download `nuvio-catalog-backup.json` to your computer.
- **Official links & `/submit` toggle:** On **System**, under **Site Controls**, edit the Discord, website, Play Store, or GitHub release links, or turn off **Accept new public `/submit` entries** to pause submissions. Click **Save Settings**.

### Optional: Discord `#submissions` Notifications

You can get Discord alerts when someone submits a listing or when an admin approves, holds, or rejects it. Because notifications include the submitter's contact handle, send them to a **staff or developer-only** channel.

1. In Discord, open **Channel Settings → Integrations → Webhooks**, create a webhook, and copy its URL.
   - **Forum Channel (recommended):** The site automatically detects forum channels, opens a separate review thread for each new submission, and posts the Approve, Hold, or Reject update back into that same thread.
   - **Regular Text Channel:** Works out of the box with no extra setup. To send alerts to one existing thread instead, append `?thread_id=<thread-id>` to the URL.
2. In Vercel, go to **Settings → Environment Variables**, add `DISCORD_WEBHOOK_URL` with that webhook URL, and redeploy.
3. Open **System** in the Admin Console. It will show **Discord Webhook: Configured**. Click **Test Webhook** to send a test message (or create a test forum thread) and confirm it arrives.

The webhook URL itself is never shown inside the Admin Console or included in backups.

## Security and Password Rotation

- Click **Sign Out** in the sidebar when finished on a shared computer.
- On **System**, click **Revoke All Sessions** to log out every browser right away.
- If `ADMIN_TOKEN` is ever leaked or shared by mistake, replace `ADMIN_TOKEN` (and optionally `ADMIN_PATH`) in Vercel under **Settings** then **Environment Variables**, then click **Redeploy**. Changing `ADMIN_TOKEN` invalidates all older sessions immediately.

## Quick Troubleshooting

| Problem | What to do |
| --- | --- |
| Forgot the secret admin URL | Open Vercel, go to **Settings** then **Environment Variables**, and check `ADMIN_PATH`. |
| Locked out after 5 wrong tries | Wait up to 15 minutes for the lockout timer to expire, then try again with `ADMIN_TOKEN`. |
| A working plugin shows Offline | Open **Entries** and click the probe icon on that row. If it uses a personal setup page, edit it and turn **Configuration Required** on. |
| Edits do not show up on the public site right away | Public pages are cached for about 60 seconds for speed. Wait a minute and refresh. |
| Moving to a custom domain | Add `SITE_URL` (for example `https://yourdomain.com`) in Vercel **Environment Variables** and click **Redeploy**. Canonical links, `sitemap.xml`, and `robots.txt` update automatically. |
| Spam or need to pause submissions | Open **System**, turn off **Accept new public `/submit` entries**, and click **Save Settings**. |
