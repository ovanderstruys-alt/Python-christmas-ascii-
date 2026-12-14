"""A simple web browser built on PyQt6 + QtWebEngine (Chromium).

Anything typed in the address bar that doesn't look like a URL is sent
to Google as a search query.

Run:  python browser.py
"""

import re
import sys
from urllib.parse import quote_plus

from PyQt6.QtCore import QUrl
from PyQt6.QtGui import QAction, QKeySequence
from PyQt6.QtWebEngineWidgets import QWebEngineView
from PyQt6.QtWidgets import QApplication, QLineEdit, QMainWindow, QToolBar

HOME_PAGE = "https://www.google.com"
SEARCH_TEMPLATE = "https://www.google.com/search?q={}"

# host.tld, localhost or an IPv4 address, with optional :port and /path
_URL_LIKE = re.compile(
    r"^(localhost|(\d{1,3}\.){3}\d{1,3}|([\w-]+\.)+[a-z]{2,})(:\d+)?(/.*)?$",
    re.IGNORECASE,
)


def to_url(text: str) -> str:
    """Turn address-bar input into a URL: a website or a Google search."""
    text = text.strip()
    if not text:
        return HOME_PAGE
    if re.match(r"^[a-z][a-z0-9+.-]*://", text, re.IGNORECASE):
        return text  # already has a scheme, e.g. https:// or file://
    if " " not in text and _URL_LIKE.match(text):
        scheme = "http" if text.startswith(("localhost", "127.")) else "https"
        return f"{scheme}://{text}"
    return SEARCH_TEMPLATE.format(quote_plus(text))


class Browser(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("Browser")
        self.resize(1200, 800)

        self.view = QWebEngineView()
        self.setCentralWidget(self.view)

        toolbar = QToolBar("Navigation")
        toolbar.setMovable(False)
        self.addToolBar(toolbar)

        self._add_action(toolbar, "◀", self.view.back, QKeySequence.StandardKey.Back)
        self._add_action(toolbar, "▶", self.view.forward, QKeySequence.StandardKey.Forward)
        self._add_action(toolbar, "⟳", self.view.reload, QKeySequence.StandardKey.Refresh)
        self._add_action(toolbar, "⌂", lambda: self.view.setUrl(QUrl(HOME_PAGE)))

        self.url_bar = QLineEdit()
        self.url_bar.setPlaceholderText("Search Google or type a URL")
        self.url_bar.returnPressed.connect(self.navigate)
        toolbar.addWidget(self.url_bar)

        focus_bar = QAction(self)
        focus_bar.setShortcut(QKeySequence("Ctrl+L"))
        focus_bar.triggered.connect(lambda: (self.url_bar.setFocus(), self.url_bar.selectAll()))
        self.addAction(focus_bar)

        self.view.urlChanged.connect(lambda url: self.url_bar.setText(url.toString()))
        self.view.titleChanged.connect(lambda title: self.setWindowTitle(title or "Browser"))

        self.view.setUrl(QUrl(HOME_PAGE))

    def _add_action(self, toolbar, text, slot, shortcut=None):
        action = QAction(text, self)
        action.triggered.connect(slot)
        if shortcut is not None:
            action.setShortcut(shortcut)
        toolbar.addAction(action)

    def navigate(self):
        self.view.setUrl(QUrl(to_url(self.url_bar.text())))
        self.view.setFocus()


def main():
    app = QApplication(sys.argv)
    app.setApplicationName("Browser")
    window = Browser()
    window.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
