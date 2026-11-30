# ports

Where the document comes from, and the page's query: its `plugin` loads the JSON at `?map=<url>`, or else the document a
script set as `globalThis.architectureMap`, as the `map.js` beside a built viewer does; then shows the view the query
names and writes the view to the query as it changes, a new entry in the history as the folder shown alone changes,
and shows the view of the entry going back or forward reaches. Where the dev server's `map.js` sets
`globalThis.architectureLive`, the url of its events, the page reloads when the document changes, its view kept.
