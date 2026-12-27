"""Chainlit app. Start with:  chainlit run app.py"""
import copy
import io
import json
import os
import tempfile
import wave

import chainlit as cl

from backend import analyze_audio, analyze_image, analyze_text
from war_room import add_evidence, apply, case, new_case, show

WELCOME = "Case file open. Add a receipt photo, type a detail, or press the microphone."
RATE = 24000  # must match sample_rate in .chainlit/config.toml


async def run(analyze, value, card=None):
    """Ask the AI about one input, update the board and reply."""
    board = case()
    history = cl.user_session.get("chat") or []
    snapshot = copy.deepcopy(board)  # the AI works on a copy
    snapshot["chat"] = history[-12:]
    try:
        # make_async runs the slow call in a thread so the app stays responsive
        update = await cl.make_async(analyze)(value, snapshot)
    except Exception as error:
        if board is not case():
            return
        if card:
            card["status"] = "Unreadable"  # uploading it again retries
        await cl.Message(content=f"⚠️ The AI call failed: {error}").send()
        await show()
        return

    if board is not case():  # the case was reset while we were waiting
        return
    if card:
        card["text"] = update["extracted_text"]
        readable = update["evidence_ok"] and card["text"].strip()
        card["status"] = "Reconstructed" if readable else "Unreadable"

    warnings = apply(update)
    reply = "\n\n".join([update["answer"]] + [f"⚠️ {w}" for w in warnings])

    if analyze is analyze_text:
        said = value
    elif analyze is analyze_audio:
        said = update["heard"]
    else:
        said = "(uploaded a receipt photo)"
    cl.user_session.set("chat", (history + [f"User: {said}", f"Detective: {reply}"])[-12:])

    await cl.Message(content=reply).send()
    await show()


@cl.on_chat_start
async def on_chat_start():
    new_case()
    cl.user_session.set("chat", [])
    await cl.Message(content=WELCOME).send()
    await show()


@cl.on_message
async def on_message(message: cl.Message):
    images = [f for f in message.elements if (f.mime or "").startswith("image/")]
    for image in images:  # one by one, so each sees what the last one found
        try:
            card = add_evidence(image.path)
        except Exception as error:
            await cl.Message(content=f"⚠️ Could not open {image.name}: {error}").send()
            continue
        if card is None:
            await cl.Message(content=f"{image.name} is already in the locker.").send()
            continue
        await show()  # the card appears as "Processing"
        await run(analyze_image, image.path, card)

    if message.content.strip():
        await run(analyze_text, message.content.strip())


@cl.on_window_message
async def on_window_message(data):
    """Messages from the screen (war_room.js)."""
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except ValueError:
            return
    if not isinstance(data, dict):
        return

    kind = data.get("type")
    if kind == "warroom_ready":
        await show()
    elif kind == "warroom_event":
        for warning in apply({"events": [data.get("event") or {}]}):
            await cl.Message(content=f"⚠️ {warning}").send()
        await show()
    elif kind == "warroom_rename":
        title = str(data.get("title", "")).strip()
        if title:
            case()["title"] = title[:80]
        await show()
    elif kind == "warroom_reset":
        new_case()
        cl.user_session.set("chat", [])
        await show()
        await cl.Message(content=WELCOME).send()


# ---------- voice ----------
@cl.on_audio_start
async def on_audio_start():
    cl.user_session.set("audio", bytearray())
    return True  # True = allow recording


@cl.on_audio_chunk
async def on_audio_chunk(chunk: cl.InputAudioChunk):
    audio = cl.user_session.get("audio")
    if audio is not None:
        audio.extend(chunk.data)


@cl.on_audio_end
async def on_audio_end():
    audio = cl.user_session.get("audio")
    cl.user_session.set("audio", None)
    if not audio or len(audio) < RATE:  # under half a second
        await cl.Message(content="I didn't catch that. Please record again.").send()
        return

    # The chunks are raw sound, so wrap them in a WAV file
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)    # mono
        wav.setsampwidth(2)    # 16-bit
        wav.setframerate(RATE)
        wav.writeframes(bytes(audio))

    player = cl.Audio(name="voice-note.wav", content=buffer.getvalue(), mime="audio/wav")
    await cl.Message(content="🎙️ Voice note", author="You", type="user_message",
                     elements=[player]).send()

    handle, path = tempfile.mkstemp(suffix=".wav")
    with os.fdopen(handle, "wb") as f:
        f.write(buffer.getvalue())
    try:
        await run(analyze_audio, path)
    finally:
        os.remove(path)
