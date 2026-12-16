# Code Garden Adventure

Code Garden Adventure is a children’s coding practice game. You upload a PDF, TXT, or code file (Java, C, C++, Python, JS) or paste any program, then walk a character around a garden collecting the lines of that code. All game modes, mini-games, questions, and challenges are built directly from your uploaded code, preserving exact lines, order, indentation, and comments.

## Requirements

- [Node.js](https://nodejs.org/) (v22.5+ or v24/v26 LTS, includes built-in `node:sqlite`)

## How to Start Frontend and Backend

### Option 1: Single Command (Serves both Backend API and Frontend)

1. Open a terminal in the `Code_Garden_Adventure` folder.
2. Install dependencies (first time only):
   ```bat
   npm install
   ```
3. Start the server:
   ```bat
   npm start
   ```
   (Or run `node backend/server.js` directly, or double-click `Start_Code_Garden.bat`.)
4. Open your browser to `http://localhost:8080/`.

### Option 2: Separate Frontend Server + Express Backend

1. Start the Express + SQLite backend on port `8080`:
   ```bat
   node backend/server.js 8080
   ```
2. Serve the frontend folder on any static dev server (for example `npx serve .` or VS Code Live Server). The frontend automatically detects and connects to the Express backend at `http://localhost:8080`.

Confirm the backend is running by visiting `http://localhost:8080/api/health`.

## Deploying on Render

The root `render.yaml` configures a free Node web service on Render. To publish it:

1. Push this project to a GitHub repository.
2. In Render, choose **New → Blueprint**, connect the repository, and deploy the Blueprint.
3. When deployment finishes, open the `onrender.com` URL shown in the Render dashboard.

The Blueprint uses Render's free web service, which may sleep after 15 minutes without traffic and take about a minute to wake. It has no persistent disk, so SQLite data (including saved programs, game state, and leaderboard scores) can be lost when the service sleeps, restarts, or redeploys. Choose a paid service with a persistent disk if saved data must survive.

The app is public and has no sign-in. Anyone with the URL can use it, and the public API currently allows changes to shared game data, saved programs, and the leaderboard (including clearing the leaderboard). Do not store private information in it.

## Features & API

- **Database**: SQLite (`data/code_garden.db`) storing:
  - `leaderboard`: player names, scores, accuracy percentage, completed levels, total levels, boss completion flag, language, and dates.
  - `codes`: sample programs and saved uploaded/pasted programs (preserving exact indentation and comments).
  - `game_state`: hero choice, settings, mini-game levels, coins, stickers, program outputs, and active session.
- **API Routes**:
  - `GET /api/health`
  - `GET /api/leaderboard`, `POST /api/leaderboard`, `DELETE /api/leaderboard`
  - `GET /api/state`, `POST /api/state`, `PUT /api/state`
  - `GET /api/codes`, `POST /api/codes`, `DELETE /api/codes/:id`
  - `POST /api/output`, `POST /api/analyze`, `POST /api/parse-pdf`

## Running Tests

```bat
npm test
```
