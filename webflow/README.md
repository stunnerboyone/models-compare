# Webflow page code

`leaderboard-page.html` is pasted into the /leaderboard page settings, "Before </body> tag".
It is the minified build of `leaderboard-page.src.html` (Webflow caps page code at 10,000 characters).

Rebuild after editing the source:

    npx terser@5 --compress --mangle --comments '/Leaderboard page/' \
      <(sed '/<\/\?script>/d' webflow/leaderboard-page.src.html) \
      | { echo '<script>'; cat; echo '</script>'; } > webflow/leaderboard-page.html

## compare-widget.html
Source of the `vidget-models` Code Embed on the Compares Template. It reads the
hidden `.mv` divs (Code Embed inside the Model Versions Collection List:
data-name, data-provider, …, data-board = "Arena board" option). Edit it in the
Designer and keep this copy in sync.
