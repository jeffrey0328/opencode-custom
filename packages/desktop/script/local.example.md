# Machine-local publish endpoints for script/publish-site.ts.
# Copy to local.md (git-ignored) and fill in this machine's values.
UPDATE_SITE_HOST=<ssh user@server address>
UPDATE_SITE_KEY=<absolute path to the dedicated ssh private key>
UPDATE_SITE_DIR=<absolute path of the app's web root on the server>
UPDATE_SITE_FEED=<https feed base URL, e.g. https://app.example.com/opencode/>
# Relay nginx static fallback (the offline copy of the phone web UI). Optional; defaults to the
# update-site host/key. RELAY_WWW_DIR is the directory nginx serves, replaced in place on publish.
RELAY_SSH_HOST=<ssh user@relay host, defaults to UPDATE_SITE_HOST>
RELAY_SSH_KEY=<absolute path to the relay ssh key, defaults to UPDATE_SITE_KEY>
RELAY_WWW_DIR=<absolute path of the directory nginx serves for the phone web UI, e.g. /opt/oc-relay/www/blackbean>
# RELAY_SSH_HOST's user needs passwordless sudo: the upload lands in its home, and a root-side swap replaces RELAY_WWW_DIR.
