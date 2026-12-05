# Webflow page code

`leaderboard-page.html` is pasted into the /leaderboard page settings, "Before </body> tag".
It is the minified build of `leaderboard-page.src.html` (Webflow caps page code at 10,000 characters).

Rebuild after editing the source:

    npx terser@5 --compress --mangle --comments '/Leaderboard page/' \
      <(sed '/<\/\?script>/d' webflow/leaderboard-page.src.html) \
      | { echo '<script>'; cat; echo '</script>'; } > webflow/leaderboard-page.html
