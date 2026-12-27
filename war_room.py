"""The case board and image storing. No AI in this file."""
import base64
import hashlib
import io

import chainlit as cl
from PIL import Image, ImageOps


def new_case():
    """Start an empty case and remember it for this user."""
    board = {"title": "Untitled case", "started": False, "evidence": [],
             "events": [], "suspects": [], "facts": [], "notes": []}
    cl.user_session.set("case", board)
    return board


def case():
    """The current user's case (made on first use)."""
    return cl.user_session.get("case") or new_case()


async def show():
    """Send the whole board to the screen."""
    await cl.send_window_message({"type":"warroom_state","case":case()})


def add_evidence(path):
    """Store a photo on the board. Returns its card, or None if already read."""
    with open(path, "rb") as f:
        file_id = hashlib.md5(f.read()).hexdigest()
    board = case()
    card = next((c for c in board["evidence"] if c["id"] == file_id), None)
    if card and card["status"] == "Reconstructed":
        return None

    # Phones store rotation as a tag, so apply it before shrinking
    picture = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    picture.thumbnail((500, 500))
    buffer = io.BytesIO()
    picture.save(buffer, "JPEG", quality=75)
    url = "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()

    if card is None:  # a failed photo that is retried keeps its old card
        card = {"id": file_id}
        board["evidence"].append(card)
    card.update(img=url, status="Processing", text="")
    board["started"] = True
    return card


def clean_time(text):
    """'9:05' becomes '09:05'. Anything that is not a time becomes ''."""
    hour, _, minute = str(text).strip().partition(":")
    if hour.isdigit() and minute.isdigit() and int(hour) < 24 and int(minute) < 60:
        return f"{int(hour):02d}:{int(minute):02d}"
    return ""


def add_lines(old, new):
    """Add facts or notes, skipping repeats (capital letters do not matter)."""
    seen = {line.casefold() for line in old}
    for line in new:
        line = line.strip()
        if line and line.casefold() not in seen:
            old.append(line)
            seen.add(line.casefold())


def apply(update):
    """Merge an update (from the AI or the form) into the board. Returns warnings."""
    board = case()
    warnings = []

    # Keep a title the user (or an earlier update) already chose
    title = (update.get("title") or "").strip()
    if title and board["title"] == "Untitled case":
        board["title"] = title[:80]

    # Events
    def key(e):
        return (e["time"], e["label"].casefold(), e["place"].casefold(), e["death"])

    seen = {key(e) for e in board["events"]}
    new_death = False
    for e in update.get("events", []):
        event = {"time": clean_time(e.get("time", "")),
                 "label": str(e.get("label", "")).strip(),
                 "place": str(e.get("place", "")).strip(),
                 "death": bool(e.get("death"))}
        if event["label"] and key(event) not in seen:
            board["events"].append(event)
            seen.add(key(event))
            new_death = new_death or event["death"]
    board["events"].sort(key=lambda e: e["time"] or "99:99")  # unknown times last

    deaths = sorted({e["time"] for e in board["events"] if e["death"] and e["time"]})
    if new_death and len(deaths) > 1:
        warnings.append("Two different times of death: " + " and ".join(deaths))

    # Suspects
    for s in update.get("suspects", []):
        name = s.get("name", "").strip()
        status = s.get("status", "ACTIVE")
        reason = s.get("reason", "").strip()
        if not name:
            continue
        old = next((x for x in board["suspects"]
                    if x["name"].casefold() == name.casefold()), None)
        if old is None:  # everyone starts ACTIVE
            count = len(board["suspects"])
            board["suspects"].append({"name": name, "status": "ACTIVE",
                                      "reason": reason, "avatar": (count % 4) + 1})
            if status != "ACTIVE":
                warnings.append(f"{name} joins the board as ACTIVE "
                                f"(suggested {status}: {reason or 'no reason given'}).")
        elif status != "ACTIVE" and not reason:
            warnings.append(f"{name} was not marked {status}: no reason given.")
        else:
            old["status"] = status
            old["reason"] = reason or old["reason"]

    add_lines(board["facts"], update.get("facts", []))
    add_lines(board["notes"], update.get("notes", []))

    if any(board[k] for k in ("evidence", "events", "suspects", "facts", "notes")):
        board["started"] = True
    return warnings
