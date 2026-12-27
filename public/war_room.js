/* Detective War Room: the screen.
   Python owns the case. This file only draws it and reports what the user does.
   All case text goes in through textContent, so it is never read as HTML. */
(function () {
  "use strict";
  if (window.__warRoomLoaded) return;
  window.__warRoomLoaded = true;

  // Folder this script was loaded from (usually /public/)
  var BASE = new URL(".", document.currentScript.src).href;

  var state = null;          // last case received from Python
  var openTexts = new Set(); // evidence cards whose text is unfolded
  var renaming = false;
  var ui = {};

  // ---------- helpers ----------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function list(x) { return Array.isArray(x) ? x : []; }
  function empty(icon, message) {
    var box = el("div", "wr-empty");
    box.append(el("div", "wr-empty-icon", icon), el("p", "", message));
    return box;
  }
  function send(data) { window.postMessage(data, "*"); }

  // ---------- page skeleton (built once) ----------
  function panel(cls, title) {
    var p = el("section", "wr-panel " + cls);
    p.append(el("h2", "", title));
    var body = el("div", "wr-scroll");
    p.append(body);
    return { root: p, body: body };
  }

  function input(type, name, placeholder, label) {
    var i = el("input");
    i.type = type;
    i.name = name;
    if (placeholder) i.placeholder = placeholder;
    i.setAttribute("aria-label", label);
    return i;
  }

  function build() {
    var app = el("div");
    app.id = "wr-app";

    // top bar
    var top = el("header", "wr-topbar");
    ui.title = el("button", "wr-title");
    ui.title.type = "button";
    ui.title.title = "Click to rename the case";
    ui.title.addEventListener("click", startRename);
    var reset = el("button", "wr-btn wr-danger", "Reset case");
    reset.type = "button";
    reset.addEventListener("click", function () {
      if (window.confirm("Reset the case? All evidence, suspects and notes will be cleared.")) {
        openTexts.clear();
        send({ type: "warroom_reset" });
      }
    });
    top.append(ui.title, reset);

    // left and right columns
    var locker = panel("wr-left", "Evidence Locker");
    ui.evidence = locker.body;

    var right = el("aside", "wr-right");
    var board = panel("wr-board", "Suspect Board");
    var memory = panel("wr-memory", "Case Memory");
    ui.suspects = board.body;
    ui.facts = memory.body;
    right.append(board.root, memory.root);

    // middle top
    var mid = el("div", "wr-mid");
    var banner = el("div", "wr-banner");
    ui.stamp = el("div", "wr-stamp");
    banner.append(ui.stamp);

    ui.timeline = el("div", "wr-timeline");

    var form = el("form", "wr-form");
    var time = input("time", "time", "", "Time");
    var label = input("text", "label", "What happened?", "What happened");
    label.required = true;
    var place = input("text", "place", "Where?", "Place");
    var deathLabel = el("label", "wr-check");
    var death = input("checkbox", "death", "", "Time of death");
    deathLabel.append(death, el("span", "", "Death"));
    var add = el("button", "wr-btn", "Add timeline event");
    add.type = "submit";
    form.append(time, label, place, deathLabel, add);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!label.value.trim()) return;
      send({
        type: "warroom_event",
        event: {
          time: time.value.slice(0, 5),
          place: place.value.trim(),
          label: label.value.trim(),
          death: death.checked
        }
      });
      form.reset();
    });

    var tabs = el("div", "wr-tabs");
    tabs.setAttribute("role", "tablist");
    ui.tabChat = el("button", "wr-tab", "Interrogation Chat");
    ui.tabNotes = el("button", "wr-tab", "Interview Notes");
    [ui.tabChat, ui.tabNotes].forEach(function (b) {
      b.type = "button";
      b.setAttribute("role", "tab");
      tabs.append(b);
    });
    ui.tabChat.addEventListener("click", function () { showTab(false); });
    ui.tabNotes.addEventListener("click", function () { showTab(true); });
    mid.append(banner, ui.timeline, form, tabs);

    ui.notes = el("div", "wr-notes wr-scroll");

    app.append(top, locker.root, mid, ui.notes, right);
    document.body.append(app);
    document.body.classList.add("wr-on");

    // The chat starts exactly where the tabs end, whatever the window size
    function placeChat() {
      var y = Math.ceil(tabs.getBoundingClientRect().bottom);
      document.documentElement.style.setProperty("--wr-chat-top", y + "px");
    }
    new ResizeObserver(placeChat).observe(mid);
    window.addEventListener("resize", placeChat);
    placeChat();
    showTab(false);
  }

  function showTab(notes) {
    document.body.classList.toggle("wr-show-notes", notes);
    ui.tabChat.setAttribute("aria-selected", String(!notes));
    ui.tabNotes.setAttribute("aria-selected", String(notes));
  }

  function startRename() {
    if (renaming) return;
    renaming = true;
    var box = input("text", "title", "Case title", "Case title");
    box.className = "wr-title-input";
    box.maxLength = 80;
    var old = (state && state.title) || "";
    box.value = old;
    ui.title.replaceWith(box);
    box.focus();
    box.select();

    function finish(save) {
      if (!renaming) return;
      renaming = false;
      var value = box.value.trim();
      box.replaceWith(ui.title);
      // Python sends the new state back; the screen does not change it itself
      if (save && value && value !== old) send({ type: "warroom_rename", title: value });
    }
    box.addEventListener("keydown", function (e) {
      if (e.key === "Enter") finish(true);
      if (e.key === "Escape") finish(false);
    });
    box.addEventListener("blur", function () { finish(true); });
  }

  // ---------- drawing ----------
  function renderEvidence(items) {
    if (!items.length) {
      ui.evidence.replaceChildren(empty("📂", "The locker is empty. Drop a photo into the chat to log your first clue."));
      return;
    }
    ui.evidence.replaceChildren.apply(ui.evidence, items.map(function (ev, i) {
      var card = el("article", "wr-polaroid");
      card.append(el("span", "wr-pin"));
      var tag = "EVIDENCE #" + String(i + 1).padStart(2, "0");

      if (/^data:image\/(jpeg|png);base64,/.test(ev.img || "")) {
        var img = el("img");
        img.src = ev.img;
        img.alt = tag;
        card.append(img);
      } else {
        card.append(el("div", "wr-noimg", "No image"));
      }

      var line = el("div", "wr-tagline");
      var status = String(ev.status || "Processing");
      var dot = el("span", "wr-dot wr-dot-" + status.toLowerCase());
      dot.title = status;
      line.append(el("span", "wr-tag", tag), dot);
      card.append(line, el("div", "wr-status", status));

      if (ev.text) {
        var key = String(ev.id);
        var fold = el("details");
        fold.open = openTexts.has(key);
        fold.append(el("summary", "", "Reconstructed text"), el("p", "", ev.text));
        fold.addEventListener("toggle", function () {
          if (fold.open) openTexts.add(key); else openTexts.delete(key);
        });
        card.append(fold);
      }
      return card;
    }));
  }

  function renderTimeline(events) {
    if (!events.length) {
      ui.timeline.replaceChildren(empty("🕰️", "No events yet. Add the first one below."));
      return;
    }
    // Timed events in clock order, events without a time at the end
    var sorted = events.slice().sort(function (a, b) {
      return String(a.time || "99:99").localeCompare(String(b.time || "99:99"));
    });
    var track = el("ol", "wr-track");
    sorted.forEach(function (ev) {
      var item = el("li", ev.death ? "wr-death" : "");
      item.append(el("span", "wr-time", ev.time || "--:--"), el("span", "wr-node"),
                  el("strong", "", ev.label), el("small", "", ev.place));
      item.title = [ev.time, ev.label, ev.place].filter(Boolean).join(" · ");
      track.append(item);
    });
    ui.timeline.replaceChildren(track);
  }

  function renderSuspects(suspects) {
    if (!suspects.length) {
      ui.suspects.replaceChildren(empty("🕵️", "No suspects yet. Everyone is innocent... for now."));
      return;
    }
    ui.suspects.replaceChildren.apply(ui.suspects, suspects.map(function (s) {
      var status = ["ACTIVE", "CLEARED", "PRIME"].indexOf(s.status) >= 0 ? s.status : "ACTIVE";
      var card = el("article", "wr-suspect wr-" + status.toLowerCase());
      var n = [1, 2, 3, 4].indexOf(Number(s.avatar)) >= 0 ? Number(s.avatar) : 1;
      var face = el("img");
      face.src = BASE + "avatars/avatar" + n + ".png";
      face.alt = "";
      var info = el("div");
      info.append(el("strong", "", s.name), el("span", "wr-pill", status), el("p", "", s.reason));
      card.append(face, info);
      if (status === "CLEARED") card.append(el("span", "wr-eliminated", "ELIMINATED"));
      return card;
    }));
  }

  function renderLines(target, items, icon, message) {
    if (!items.length) {
      target.replaceChildren(empty(icon, message));
      return;
    }
    var ul = el("ul", "wr-lines");
    items.forEach(function (t) { ul.append(el("li", "", t)); });
    target.replaceChildren(ul);
  }

  function render() {
    var c = state || {};
    ui.title.textContent = c.title || "Untitled case";
    ui.stamp.textContent = "CASE STATUS: " + (c.started ? "OPEN" : "NEW");
    ui.stamp.classList.toggle("wr-open", !!c.started);
    renderEvidence(list(c.evidence));
    renderTimeline(list(c.events));
    renderSuspects(list(c.suspects));
    renderLines(ui.facts, list(c.facts), "🧠", "Nothing on file. Facts you uncover will be pinned here.");
    renderLines(ui.notes, list(c.notes), "📝", "No interview notes yet. Question a suspect to start the file.");
  }

  // ---------- talking to Python ----------
  function onMessage(e) {
    var data = e.data;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch (err) { return; }
    }
    // Our own messages also arrive here, so react only to the state
    if (!data || data.type !== "warroom_state" || !data.case) return;
    // Stop Chainlit from sending the whole board (with photos) back to Python
    e.stopImmediatePropagation();
    state = data.case;
    if (ui.title) render(); // otherwise start() draws it
  }

  // Listen as early as possible, ahead of Chainlit's own listener
  window.addEventListener("message", onMessage, true);

  function start() {
    build();
    render();

    // Say "ready" every 1.5 s until the first state arrives, 20 tries at most
    var tries = 0;
    var timer = null;
    function ready() {
      if (state || tries >= 20) { clearInterval(timer); return; }
      tries += 1;
      send({ type: "warroom_ready" });
    }
    timer = setInterval(ready, 1500);
    ready();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
