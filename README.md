# Kanban Task Manager

A responsive Kanban board built with TypeScript. Tasks are saved in the browser's LocalStorage.

## Run locally

1. Install Node.js and run `npm install`.
2. Run `npm run build` to compile `js/index.ts` into `js/index.js`.
3. Open `index.html` in a browser, or serve the project using a local static server.

Use the + button to create a task. Edit or delete tasks using the buttons on each card. Move tasks between columns by dragging them or using the buttons on each card. The footer offers restoration of the most recently deleted task. Changes persist across reloads in the same browser.

For continuous compilation, run `npm run watch`.
