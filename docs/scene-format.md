# The scene file (`walkthrough.json`)

One plain JSON file drives the interactive page and the video. Edit it by hand, then run `walkthrough verify` to check it against the code.

```jsonc
{
  "version": 1,
  "title": "My App",
  "subtitle": "One line on what it does",
  "repo": { "name": "my-app", "commit": "abc123" },

  // The architecture diagram: boxes and arrows. col/row place a box on a grid
  // (decimals allowed). Leave them out to lay boxes out along the arrows.
  "nodes": [
    {
      "id": "api",              // unique, referenced by scenes and edges
      "label": "API",
      "sub": "FastAPI",         // small second line
      "kind": "service",        // service | job | store | client | external
      "col": 1, "row": 0,
      "files": ["api/main.py"], // shown when the box is clicked
      "summary": "One or two plain sentences on what this part does."
    }
  ],
  "edges": [
    { "id": "web-api", "from": "web", "to": "api", "label": "/api" }
  ],

  // Tracks are separate ways into the same code: a tour of the parts, one item
  // followed end to end, a list of common changes. Each is a playlist of scenes.
  "tracks": [
    {
      "id": "tour",
      "title": "The parts",
      "summary": "Spoken before the first scene in the video.",
      "scenes": [
        {
          "id": "api",
          "title": "The API",
          "narration": "Plain words, about 20 to 45 of them. This is what the voice says.",
          "nodes": ["api"],          // boxes lit in this scene
          "edges": ["web-api"],      // arrows lit in this scene
          "code": [
            {
              "file": "api/main.py",
              "lines": [12, 30],     // the lines to highlight, 1-based, inclusive
              "anchor": "app = FastAPI(", // text that must appear in those lines
              "label": "Where the app is created"
            }
          ],
          "duration": 8             // optional seconds; the video uses the voice length
        }
      ]
    }
  ]
}
```

## Rules `verify` enforces

- Every file exists, every line range fits the file.
- Every `anchor` appears inside its line range. `verify --fix` moves a range to where its anchor now is, so a walkthrough survives small code edits.
- Every node and edge a scene lights exists, and every edge connects existing nodes.

Narration claims beyond the highlighted lines are not checked mechanically: read them against the code before you share a walkthrough.
