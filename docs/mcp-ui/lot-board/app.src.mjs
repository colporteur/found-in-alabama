// FIA Lot Builder board: the script that runs inside the board's sandboxed
// frame. Built into lib/mcp/ui/lot-board-html.ts by build.mjs.
//
// It shows one Lot Builder or Preview session: each proposed lot, and each
// pile, is a box of numbered thumbnails. Todd moves pieces by dragging a
// thumbnail onto a box, or by clicking pieces to select them and choosing a
// destination. Double-click a piece to see it large. Every change calls a
// lot_board_* tool, which answers with the whole session, and the board is
// redrawn from that. Server text is always set with textContent, never as HTML.

import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const btn = (text, cls, onclick) => {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = onclick;
  return b;
};

const app = new App({ name: "FIA Lot Builder board", version: "1.0.0" });
let site = "https://www.foundinalabama.com";
let build = null; // the session on screen
let sessions = [];
const selected = new Set(); // piece numbers
const editing = new Set(); // lot numbers whose name/price boxes are open
let dragging = null; // piece numbers being dragged

const money = (n) => "$" + Number(n).toFixed(2);
const errText = (e) => String((e && e.message) || e).replace(/^Error:\s*/, "");
function setStatus(text, isError) {
  const s = $("status");
  s.textContent = text || "";
  s.className = (isError ? "err" : "muted") + " small";
}
async function open(url) {
  try {
    const r = await app.openLink({ url });
    if (r && r.isError) setStatus("Claude wouldn't open that link. Address: " + url, true);
  } catch (e) {
    setStatus("Couldn't open the link. Address: " + url, true);
  }
}

// What each pile is called. In a Preview, "pull" means it earns its own listing.
function pileLabel(v) {
  const preview = build && build.mode === "preview";
  return { pull: preview ? "Own listing" : "Pull: sell alone", need_photo: "Needs another photo", pool: "Lot pool", discard: "Discard" }[v] || v;
}

async function call(name, args, done) {
  $("board").classList.add("busy");
  try {
    const r = await app.callServerTool({ name, arguments: args });
    if (r.isError) throw new Error((r.content && r.content[0] && r.content[0].text) || "That didn't work.");
    render(r.structuredContent || {});
    if (done) setStatus(done);
    return true;
  } catch (e) {
    setStatus(errText(e), true);
    return false;
  } finally {
    $("board").classList.remove("busy");
  }
}

/** Move pieces. dest: {lot_no} | {new_lot} | {verdict} | {} (out of their lot). */
async function place(ns, dest, label) {
  if (!build || !ns.length) return;
  const note = $("movenote").value.trim();
  const ok = await call(
    "lot_board_place",
    { build_id: build.id, pieces: ns, ...dest, ...(note && dest.verdict ? { note } : {}) },
    ns.length + (ns.length === 1 ? " piece" : " pieces") + " moved to " + label + "."
  );
  if (ok) {
    selected.clear();
    $("movenote").value = "";
    draw(); // redraw so no thumbnail still looks selected
  }
}

// ── one thumbnail ────────────────────────────────────────────────────────────

function tile(p) {
  const t = el("div", "tile" + (selected.has(p.n) ? " sel" : ""));
  t.draggable = true;
  t.title = "#" + p.n + (p.what ? ": " + p.what : "") + (p.reason ? "\n" + p.reason : "") + (p.photoRequest ? "\nPhoto wanted: " + p.photoRequest : "") + (p.locked ? "\nYou placed this one." : "");
  if (p.front) {
    const img = el("img");
    img.loading = "lazy";
    img.alt = "Piece " + p.n;
    img.src = p.front;
    img.draggable = false;
    t.append(img);
  } else {
    t.append(el("div", "noimg muted small", "no photo"));
  }
  t.append(el("span", "n", String(p.n)));
  if (p.locked) t.append(el("span", "mark", "yours"));
  else if (p.needsLook) t.append(el("span", "mark", "new"));
  const cap = el("div", "cap");
  if (p.est != null) cap.append(el("span", "est", money(p.est) + " "));
  cap.append(document.createTextNode(p.what || "not identified yet"));
  t.append(cap);
  t.onclick = () => {
    if (selected.has(p.n)) selected.delete(p.n);
    else selected.add(p.n);
    t.classList.toggle("sel");
    updateMoveBar();
  };
  t.ondblclick = () => zoom(p);
  t.ondragstart = (e) => {
    dragging = selected.has(p.n) ? Array.from(selected) : [p.n];
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragging.join(","));
  };
  t.ondragend = () => {
    dragging = null;
  };
  return t;
}

function zoom(p) {
  const imgs = $("zoom").firstElementChild;
  imgs.replaceChildren();
  [p.front, p.back].filter(Boolean).forEach((u) => {
    const i = el("img");
    i.src = u;
    i.alt = "";
    imgs.append(i);
  });
  $("zoomtext").textContent = "#" + p.n + (p.what ? "  " + p.what : "") + (p.est != null ? "  (" + money(p.est) + " alone)" : "") + (p.reason ? "\n" + p.reason : "");
  $("zoom").classList.add("on");
}

// ── a box that takes drops ───────────────────────────────────────────────────

function zone(cls, dest, label) {
  const z = el("div", "zone" + (cls ? " " + cls : ""));
  z.ondragover = (e) => {
    if (!dragging) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    z.classList.add("over");
  };
  z.ondragleave = () => z.classList.remove("over");
  z.ondrop = (e) => {
    e.preventDefault();
    z.classList.remove("over");
    const ns = dragging || [];
    dragging = null;
    place(ns, dest, label);
  };
  return z;
}

function tiles(list, emptyText) {
  const wrap = el("div", "tiles");
  if (!list.length) wrap.append(el("span", "empty muted small", emptyText));
  list.forEach((p) => wrap.append(tile(p)));
  return wrap;
}

function lotBox(l, mine) {
  const label = "lot " + l.no;
  const z = zone("", { lot_no: l.no }, label);
  const head = el("div", "zhead");
  head.append(el("h2", null, "Lot " + l.no + ": " + l.name));
  const facts = [mine.length + (mine.length === 1 ? " piece" : " pieces"), "worth " + money(l.estTotal) + " alone"];
  if (l.suggestedPrice != null) facts.push("suggested " + money(l.suggestedPrice));
  head.append(el("span", "muted small grow", facts.join(" · ")));
  head.append(
    btn(editing.has(l.no) ? "Close" : "Rename or price", null, () => {
      if (editing.has(l.no)) editing.delete(l.no);
      else editing.add(l.no);
      draw();
    })
  );
  let armed = false;
  const dis = btn("Break up", null, () => {
    if (!armed) {
      armed = true;
      dis.textContent = "Click again to break up";
      setTimeout(() => {
        armed = false;
        dis.textContent = "Break up";
      }, 4000);
      return;
    }
    call("lot_board_lot", { build_id: build.id, no: l.no, dissolve: true }, "Lot " + l.no + " broken up. Its pieces are waiting below.");
  });
  head.append(dis);
  z.append(head);
  if (editing.has(l.no)) {
    const row = el("div", "lotedit");
    const name = el("input", "name");
    name.value = l.name;
    name.maxLength = 120;
    name.setAttribute("aria-label", "Lot name");
    const price = el("input", "price");
    price.type = "number";
    price.step = "0.01";
    price.min = "0";
    price.placeholder = "Price";
    price.value = l.suggestedPrice == null ? "" : Number(l.suggestedPrice).toFixed(2);
    price.setAttribute("aria-label", "Suggested lot price");
    row.append(
      name,
      price,
      btn("Save", "primary", async () => {
        if (!name.value.trim()) return setStatus("A lot needs a name.", true);
        const ok = await call("lot_board_lot", { build_id: build.id, no: l.no, name: name.value.trim(), suggested_price: price.value === "" ? null : Number(price.value) }, "Lot " + l.no + " saved.");
        if (ok) editing.delete(l.no);
      })
    );
    z.append(row);
  }
  if (l.reason) z.append(el("div", "muted small", l.reason));
  z.append(tiles(mine, "Drop pieces here."));
  if (mine.length > build.maxPerLot) z.append(el("div", "err small", "A lot holds at most " + build.maxPerLot + " pieces."));
  return z;
}

// ── the whole board ──────────────────────────────────────────────────────────

function draw() {
  const board = $("board");
  board.replaceChildren();
  $("foot").hidden = !build;
  if (!build) {
    $("heading").textContent = "Lot Builder";
    if (!sessions.length) board.append(el("p", "empty muted", "No Lot Builder or Preview sessions are open."));
    else board.append(el("p", "empty muted", "Choose a session above."));
    updateMoveBar();
    return;
  }
  $("heading").textContent = (build.mode === "preview" ? "Preview: " : "Lot Builder: ") + build.name;
  for (const n of Array.from(selected)) if (!build.pieces.some((p) => p.n === n)) selected.delete(n);
  if (build.planNote) board.append(el("div", "note small", "Claude's note: " + build.planNote));

  const proposed = build.lots.filter((l) => l.status === "proposed");
  const inLot = new Set(proposed.map((l) => l.no));
  proposed.forEach((l) => board.append(lotBox(l, build.pieces.filter((p) => p.lotNo === l.no && (p.verdict || "lot") === "lot"))));

  const fresh = zone("pile", { new_lot: "New lot" }, "a new lot");
  fresh.append(el("div", "muted small", "Drop pieces here to start a new lot (rename it afterwards)."));
  board.append(fresh);

  const loose = build.pieces.filter((p) => (p.verdict || "lot") === "lot" && (p.lotNo == null || !inLot.has(p.lotNo)));
  const lz = zone("pile", {}, "not in a lot");
  const lh = el("div", "zhead");
  lh.append(el("h2", null, "Not in a lot yet"), el("span", "muted small", String(loose.length)));
  lz.append(lh, tiles(loose, "Nothing waiting."));
  board.append(lz);

  build.verdicts
    .filter((v) => v !== "lot")
    .forEach((v) => {
      const list = build.pieces.filter((p) => p.verdict === v);
      const z = zone("pile", { verdict: v }, pileLabel(v).toLowerCase());
      const h = el("div", "zhead");
      h.append(el("h2", null, pileLabel(v)), el("span", "muted small", String(list.length)));
      z.append(h, tiles(list, "Drop pieces here."));
      board.append(z);
    });

  const built = build.lots.filter((l) => l.status === "built");
  if (built.length) {
    const z = el("div", "zone pile");
    const h = el("div", "zhead");
    h.append(el("h2", null, "Built lots"), el("span", "muted small", String(built.length)));
    z.append(h);
    built.forEach((l) => {
      const row = el("div", "small");
      row.append(document.createTextNode("Lot " + l.no + ": " + l.name + " (" + l.pieces.length + " pieces) "));
      if (l.lotDraftId) row.append(btn("open draft", "link small", () => open(site + "/admin/listings/" + l.lotDraftId)));
      z.append(row);
    });
    board.append(z);
  }

  const d = build.done;
  const bits = [];
  if (d.inLots) bits.push(d.inLots + " built into lots");
  if (d.pulled) bits.push(d.pulled + " sent as singles");
  if (d.pooled) bits.push(d.pooled + " pooled");
  if (d.discarded) bits.push(d.discarded + " discarded");
  $("done").textContent = build.pieces.length + " pieces still sorting" + (bits.length ? "; already " + bits.join(", ") : "") + ". Building happens in FIA.";
  updateMoveBar();
}

function updateMoveBar() {
  // The bar stays on screen whenever a session is open, so selecting a piece
  // doesn't shift the board under the pointer (which broke double-click).
  $("movebar").hidden = !build;
  if (!build) return;
  const none = selected.size === 0;
  $("selcount").textContent = none ? "Click pieces to select them, or drag one. Double-click to enlarge." : selected.size + (selected.size === 1 ? " piece selected" : " pieces selected");
  for (const id of ["dest", "movenote", "move", "clear"]) $(id).hidden = none;
  $("unlock").hidden = none;
  const dest = $("dest");
  const keep = dest.value;
  dest.replaceChildren();
  const opt = (value, text) => {
    const o = el("option", null, text);
    o.value = value;
    dest.append(o);
  };
  build.lots.filter((l) => l.status === "proposed").forEach((l) => opt("lot:" + l.no, "Lot " + l.no + ": " + l.name));
  opt("new", "A new lot");
  opt("none", "Not in a lot");
  build.verdicts.filter((v) => v !== "lot").forEach((v) => opt("pile:" + v, pileLabel(v)));
  if (Array.from(dest.options).some((o) => o.value === keep)) dest.value = keep;
  $("unlock").disabled = !build.pieces.some((p) => selected.has(p.n) && p.locked);
}

function render(data) {
  if (!data) return;
  if (typeof data.site === "string" && /^https?:\/\//.test(data.site)) site = data.site;
  if (Array.isArray(data.sessions)) sessions = data.sessions;
  if ("build" in data) build = data.build || null;
  const pick = $("sessions");
  pick.hidden = sessions.length < 2 && !!build;
  pick.replaceChildren();
  if (!build) {
    const o = el("option", null, "Choose a session…");
    o.value = "";
    pick.append(o);
  }
  sessions.forEach((s) => {
    const o = el("option", null, s.name + (s.mode === "preview" ? " (Preview)" : "") + ", " + s.sorting + " sorting");
    o.value = s.id;
    pick.append(o);
  });
  pick.value = build ? build.id : "";
  draw();
}

function applyContext(ctx) {
  if (!ctx) return;
  try {
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles && ctx.styles.variables) applyHostStyleVariables(ctx.styles.variables);
    if (ctx.styles && ctx.styles.css && ctx.styles.css.fonts) applyHostFonts(ctx.styles.css.fonts);
  } catch (e) {
    /* styling is optional */
  }
  const modes = Array.isArray(ctx.availableDisplayModes) ? ctx.availableDisplayModes : null;
  if (modes) $("expand").hidden = !modes.includes("fullscreen");
  if (ctx.displayMode) $("expand").textContent = ctx.displayMode === "fullscreen" ? "Shrink" : "Expand";
}

const load = (id, done) => call("lot_build_panel", id ? { build_id: id } : {}, done);

$("zoom").onclick = () => $("zoom").classList.remove("on");
$("refresh").onclick = () => load(build && build.id, "Updated " + new Date().toLocaleTimeString() + ".");
$("sessions").onchange = () => {
  selected.clear();
  editing.clear();
  if ($("sessions").value) load($("sessions").value);
};
$("openfia").onclick = () => open(site + "/admin/listings/lot-builder" + (build ? "/" + build.id : ""));
$("clear").onclick = () => {
  selected.clear();
  draw();
};
$("move").onclick = () => {
  const v = $("dest").value;
  const ns = Array.from(selected);
  const text = $("dest").selectedOptions[0] ? $("dest").selectedOptions[0].textContent : "there";
  if (v.startsWith("lot:")) place(ns, { lot_no: Number(v.slice(4)) }, "lot " + v.slice(4));
  else if (v === "new") place(ns, { new_lot: "New lot" }, "a new lot");
  else if (v === "none") place(ns, {}, "not in a lot");
  else if (v.startsWith("pile:")) place(ns, { verdict: v.slice(5) }, text.toLowerCase());
};
$("unlock").onclick = async () => {
  const ns = build.pieces.filter((p) => selected.has(p.n) && p.locked).map((p) => p.n);
  const ok = await call("lot_board_unlock", { build_id: build.id, pieces: ns }, "Claude may move those again.");
  if (ok) {
    selected.clear();
    draw();
  }
};
$("tell").onclick = async () => {
  if (!build) return;
  try {
    const m = await app.sendMessage({
      role: "user",
      content: [{ type: "text", text: 'I moved pieces on the Lot Builder board for "' + build.name + '". Please read the session again with lot_build_get and place the pieces that still aren\'t in a lot. Leave the ones I placed where they are, then show me the board again.' }],
    });
    setStatus(m && m.isError ? "Claude didn't take the message. Ask it in the chat." : "Asked Claude to look again.", !!(m && m.isError));
  } catch (e) {
    setStatus("Couldn't message Claude. Ask it in the chat.", true);
  }
};
$("expand").onclick = async () => {
  const now = (app.getHostContext() || {}).displayMode;
  try {
    const r = await app.requestDisplayMode({ mode: now === "fullscreen" ? "inline" : "fullscreen" });
    if (r && r.mode) $("expand").textContent = r.mode === "fullscreen" ? "Shrink" : "Expand";
  } catch (e) {
    /* the host keeps the current size */
  }
};

// Handlers go on before connect() so the first result isn't missed.
app.ontoolresult = (res) => {
  if (res && res.isError) {
    setStatus((res.content && res.content[0] && res.content[0].text) || "The tool reported an error.", true);
    $("board").replaceChildren();
    return;
  }
  if (res && res.structuredContent) render(res.structuredContent);
};
app.onhostcontextchanged = (ctx) => applyContext({ ...(app.getHostContext() || {}), ...ctx });

app
  .connect()
  .then(() => applyContext(app.getHostContext()))
  .catch((e) => setStatus("Couldn't connect to Claude: " + errText(e), true));
