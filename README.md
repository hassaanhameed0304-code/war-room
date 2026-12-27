# war-room

AI bhaitak Session 9

A detective "War Room" app. Add receipt photos, type details or record voice notes, and an AI assistant organises them into a case board with evidence, a timeline, suspects and facts.

Built with **Chainlit 2.12.0**, **LangChain** (`langchain-google-genai`), **Pydantic** and **Gemini**.

## Features

- **Evidence Locker:** receipt photos become polaroid cards with the reconstructed text
- **Timeline:** events in time order, with the time of death in red
- **Suspect Board:** each suspect is Active, Cleared or Prime, with a reason
- **Case Memory and Interview Notes:** confirmed facts, leads and open questions
- **Voice notes:** record with the microphone and the AI transcribes them

## Setup

You need Python 3.10 or newer and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
git clone https://github.com/hassaanhameed0304-code/war-room
cd war-room

python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate

pip install chainlit==2.12.0 langchain-google-genai pydantic pillow
```

Create a file named `.env` in the project folder:

```
GOOGLE_API_KEY=your-key-here
```

Never commit this file or share your key. `.env` is already listed in `.gitignore`.

## Run

```bash
chainlit run app.py
```

Open http://localhost:8000 in your browser. The layout is designed for laptop and projector screens.

The model is `gemini-3.6-flash` by default. To use another one, add `GEMINI_MODEL=model-name` to `.env`.

## How to use it

1. Attach one or more receipt photos in the chat. They are read one at a time.
2. Type any detail you learn, or press the microphone to record it.
3. Add your own events with the **Add timeline event** form.
4. Ask the detective who did it.
5. Click the case title to rename it, or **Reset case** to start again.

The case is kept only for the current session. It is not saved to a database.

## Project structure

| Path | What it does |
| --- | --- |
| `app.py` | Chainlit events: chat, uploads, voice and messages from the screen |
| `backend.py` | The Gemini calls, the Pydantic models and the system prompt |
| `war_room.py` | The case board and image storing (no AI) |
| `public/war_room.js`, `public/war_room.css` | The War Room screen |
| `public/theme.json`, `public/banner.png`, `public/avatars/` | Colours and artwork |
| `.chainlit/config.toml` | Upload, audio and interface settings |

## How it fits together

The screen and Python talk through window messages:

| Direction | Message |
| --- | --- |
| Python to screen | `warroom_state` (the whole case) |
| Screen to Python | `warroom_ready`, `warroom_event`, `warroom_rename`, `warroom_reset` |

The AI returns only what should be added or changed, as a structured `Update` object. `war_room.py` then merges it into the case, skipping repeats and warning about conflicts.

## Troubleshooting

- **"GOOGLE_API_KEY is missing":** check that `.env` is in the same folder as `app.py`, then restart the app.
- **Old design or broken scrolling after an update:** hard-refresh with Ctrl+Shift+R (Cmd+Shift+R on a Mac).
- **Microphone not working:** allow microphone access, and open the app on `localhost` or over HTTPS.
- **AI call failed:** check your internet connection, API key and model name. Upload an unreadable photo again to retry it.
