# Simple Browser

A minimal desktop web browser in Python, built on PyQt6 + QtWebEngine (Chromium).

- Type a URL (`example.com`, `localhost:3000`) to open it.
- Type anything else to search Google.

## Run

```bash
pip install -r requirements.txt
python browser.py
```

## Shortcuts

| Key | Action |
|---|---|
| Ctrl+L | Focus address bar |
| Alt+Left / Alt+Right | Back / Forward |
| F5 / Ctrl+R | Reload |

To change the search engine, edit `SEARCH_TEMPLATE` in `browser.py`.
