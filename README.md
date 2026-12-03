# LinkedIn Connection Alerts

Get a Slack message within minutes of someone accepting your LinkedIn connection request, so you can message them while you're still fresh in their mind.

Each alert shows their name (click it to go straight to their profile), how long ago you connected, their current job title and company, and their headline.

## How it works

- It's a small Chrome extension that runs in your own browser, using the LinkedIn login you already have.
- Every 5 to 11 minutes (at random, during the working hours you choose), it looks at your LinkedIn connections list, newest first.
- Anyone new since the last check gets posted to a Slack channel of your choice.
- You don't need a LinkedIn tab open. Chrome just needs to be open and you need to be logged in to LinkedIn.

## Before you install: the honest bit

LinkedIn's terms don't allow automated tools to read the site. This extension is built to be gentle: it reads one small page of your own connections, from your own browser, a handful of times an hour, only during working hours. That keeps the risk low, but not zero. Use it at your own discretion.

## Setup (about 10 minutes)

### 1. Create a Slack webhook

1. Create the Slack channel you want alerts in (for example `#linkedin-activity`).
2. Go to [api.slack.com/apps](https://api.slack.com/apps) and click **Create New App**.
3. Choose **From scratch** (or **Pick features**), name it anything you like, and pick your workspace.
4. When asked for scopes, add `incoming-webhook`. Skip events.
5. Click **Create and Install**.
6. Go to **Incoming Webhooks** in the left sidebar, click **Add New Webhook**, pick your channel and click **Allow**.
7. Copy the webhook URL. Keep it private: anyone with it can post into that channel.

Optional: upload your own photo under **Basic Information > Display Information > App icon** (square, 512 to 2000px).

### 2. Download the extension

Click the green **Code** button on this page, then **Download ZIP**, and unzip it somewhere you won't delete it (for example your Documents folder).

### 3. Load it into Chrome

1. Go to `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder.
4. Click the puzzle-piece icon in Chrome's toolbar and pin **LinkedIn Connection Alerts** so it's easy to find.

### 4. Connect it to Slack

1. Click the extension's icon to open its settings.
2. Paste your Slack webhook URL.
3. Set your working hours and days.
4. Click **Save**, then **Send test message**. Check it lands in your channel.

### 5. Take a baseline

Make sure you're logged in to LinkedIn in Chrome, then click **Check now**. The first check records your current connections without posting them, so your channel isn't flooded. From then on, only new connections are posted.

To see what a real alert looks like, click **Re-post newest connection**.

That's it. It now runs on its own whenever Chrome is open.

## Good to know

- **Who gets posted:** everyone newly added to your connections, both people who accepted your invite and people whose invite you accepted.
- **Chrome closed or laptop asleep:** checks pause, then catch up on the next check, so nobody is missed.
- **If it stops working:** after three failed checks in a row it posts a warning to your channel. Logging back in to LinkedIn usually fixes it. LinkedIn occasionally changes its site, which can also break it; check this repo for updates.
- **Updating:** download the new version, replace the folder, then click the reload arrow on the extension at `chrome://extensions`. Your settings are kept.
- **Turning it off:** use the toggle at `chrome://extensions`.

## Privacy

- Your Slack webhook and settings are stored only in your own Chrome, never in these files and never sent anywhere except Slack.
- The extension only talks to `linkedin.com` (to read your connections) and `hooks.slack.com` (to post alerts). Nothing goes to any other server.
- The code is short and readable. Have a look at `background.js` before installing.

## Licence

MIT. Free to use, change and share.
