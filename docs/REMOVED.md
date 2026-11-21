# Removed from the personal Lunax install

Lunax is one person's assistant on one PC. These upstream pieces are not part of how it runs.

- **Upstream announcements.** The server no longer downloads `ANNOUNCEMENTS.json` from the upstream author. The local file in the repo is still read, so a note shipped with the app can show, and nothing is fetched from GitHub for that feed.
- **Hostinger and multi-tenant deploy.** `docker-compose.hostinger.yml`, `docker-compose.multi.yml`, and `docker-compose.proxy.yml` are still in the tree because the imported test suite checks their exact shape. They are not the supported install. Start Lunax with `REI.bat` on Windows or `python main.py` in `server/`. Do not point a public VPS at this app.

The supported network is localhost plus the LAN, with the Lunax token. `REI_EXPOSE_PUBLIC=1` is the only switch that opens it further.
