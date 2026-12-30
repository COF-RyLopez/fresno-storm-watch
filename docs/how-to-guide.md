# How-to guide

Ryan (2026-12-30) asked for a how-to for EOC staff, a printed copy for the desk, and a button that prints the current one as features are added.

`site/how-to.html` is the whole guide. **Views, Help** in Command opens it or prints it. The printed copy is the same page on two letter pages, so there is no separate file to keep up to date.

## When Command changes

1. Add or change the words in `site/how-to.html`, and change the "Guide updated" date.
2. Put `<b>` around a name only when it is written that way in Command. `tests/how-to.test.mjs` fails when a name is gone, or when a weather layer or Explore button is missing from the guide. It cannot notice other new features, so add those yourself. On main it only warns, so a wording mismatch between two merged pull requests never holds up the storm data.
3. Print it to check that it still fits two pages.
4. Before sharing a PDF, list the links inside it and open each one. The first copy sent out was printed from a local preview, and its link pointed to 127.0.0.1 (2026-12-30). Links in the printed part must be full `https://` addresses.

If the opening screen changes, replace `site/assets/how-to-screen.jpg` (1280 by 800 window, 1.5 pixel density) and move the numbers at the top of `.shot i` in `site/how-to.css`.

This site is public: no staff names or contacts. The printed copy has a blank line for who to call.
