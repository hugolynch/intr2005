/* =========================================================================
   Asado — Import from photo prototype
   Flow (from the flow chart):
     Dashboard → Add menu → Add recipe (import options) → Photo source
       ├─ From library → Select photo → Import → Review
       └─ Take a photo → Camera → Happy with photo? (Retake ↺ / Use photo) → Review

   Dev helpers (URL params):
     ?scale=1            render at Figma's 1:1 size (280 × 520)
     ?state=library      open straight into a step: add | import | source | library | camera | review
   ========================================================================= */

(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);

  const device = $("#device");
  const dashboard = $("#dashboard");
  const sheetLayer = $("#sheetLayer");
  const sheet = $("#sheet");
  const sheetView = $("#sheetView");
  const sheetGrab = $("#sheetGrab");
  const screenLayer = $("#screenLayer");
  const toastEl = $("#toast");

  const params = new URLSearchParams(location.search);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const PHONE_WIDTH = 390;   // real phone width the 280px Figma frame is scaled to
  const FRAME_W = 280;
  const FRAME_H = 520;
  const TILE_COUNT = 24;

  const state = {
    sheetStack: [],          // e.g. ["add", "import", "source", "library"]
    screenStack: [],         // e.g. ["camera", "review"]
    selectedTile: null,      // no photo selected until the user picks one
    lastTrigger: null,
    zoom: 1,
  };

  /* ---------------------------------------------------------------------
     Scaling: author in Figma px, zoom the device to real phone size
     --------------------------------------------------------------------- */
  function fit() {
    const forced = parseFloat(params.get("scale"));
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let fullscreen = false;
    let zoom;

    if (forced > 0) {
      zoom = forced;
    } else if (vw < 500) {
      // On an actual phone: fill the screen edge to edge
      fullscreen = true;
      zoom = vw / FRAME_W;
    } else {
      zoom = Math.min(PHONE_WIDTH / FRAME_W, (vh - 32) / FRAME_H);
    }

    state.zoom = zoom;
    document.documentElement.classList.toggle("is-fullscreen", fullscreen);
    device.style.setProperty("--zoom", zoom.toFixed(4));
    device.style.setProperty("--device-h", fullscreen ? `${vh / zoom}px` : `${FRAME_H}px`);
  }

  /* ---------------------------------------------------------------------
     Templates
     --------------------------------------------------------------------- */
  function cloneTemplate(name) {
    return $(`#tpl-${name}`).content.firstElementChild.cloneNode(true);
  }

  function focusFirst(root) {
    if (state.quiet) return;   // deep links open without moving focus
    const el = root.querySelector("button:not([disabled]):not([aria-hidden='true'])");
    if (el) el.focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------------------
     Bottom sheet
     --------------------------------------------------------------------- */
  function renderSheetView(name, direction) {
    const view = cloneTemplate(name);
    if (name === "library") buildGrid(view);

    const fromHeight = sheet.offsetHeight;
    sheetView.replaceChildren(view);

    const title = view.querySelector("#sheetTitle");
    sheet.setAttribute("aria-label", title ? title.textContent : "Add");

    if (direction && !reduceMotion) {
      view.classList.add(direction === "back" ? "view-enter-back" : "view-enter-forward");
      const toHeight = sheet.offsetHeight;
      if (fromHeight && fromHeight !== toHeight) {
        sheet.animate(
          [{ height: `${fromHeight}px` }, { height: `${toHeight}px` }],
          { duration: 300, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
      }
    }
    focusFirst(view);
  }

  function openSheet(name, trigger, { animate = true } = {}) {
    state.lastTrigger = trigger || state.lastTrigger;
    state.sheetStack = [name];
    renderSheetView(name, null);

    sheetLayer.hidden = false;
    sheetLayer.classList.remove("is-closing");
    dashboard.inert = true;

    if (animate && !reduceMotion) {
      sheet.offsetHeight; // commit the closed position before transitioning
    }
    sheetLayer.classList.add("is-open");
  }

  function pushSheet(name) {
    if (name === "library") state.selectedTile = null;   // fresh visit starts empty
    state.sheetStack.push(name);
    renderSheetView(name, "forward");
  }

  function popSheet() {
    if (state.sheetStack.length <= 1) return closeSheet();
    state.sheetStack.pop();
    renderSheetView(state.sheetStack.at(-1), "back");
  }

  function closeSheet() {
    if (sheetLayer.hidden) return;
    state.sheetStack = [];
    sheet.style.setProperty("--drag", "0px");
    sheetLayer.classList.add("is-closing");
    sheetLayer.classList.remove("is-open");
    dashboard.inert = false;

    const done = () => {
      sheetLayer.hidden = true;
      sheetLayer.classList.remove("is-closing");
      sheetView.replaceChildren();
    };
    if (reduceMotion) done();
    else sheet.addEventListener("transitionend", done, { once: true });

    if (state.lastTrigger && document.contains(state.lastTrigger)) {
      state.lastTrigger.focus({ preventScroll: true });
    }
  }

  /* ---------------------------------------------------------------------
     Full-screen placeholder screens (camera, review)
     --------------------------------------------------------------------- */
  function pushScreen(name, data = {}) {
    const el = cloneTemplate(name);
    el.dataset.screen = name;

    if (name === "review") {
      $("#reviewSource", el).textContent =
        data.source === "camera" ? "Photo from camera" : `Photo ${data.index + 1} from library`;
    }

    // Everything underneath becomes inert while a full screen is on top
    screenLayer.querySelectorAll(".screen").forEach((s) => (s.inert = true));
    sheetLayer.inert = true;
    dashboard.inert = true;

    if (reduceMotion || data.instant) el.style.animation = "none";
    screenLayer.hidden = false;
    screenLayer.append(el);
    state.screenStack.push(name);
    focusFirst(el);
  }

  function popScreen() {
    const el = screenLayer.lastElementChild;
    if (!el) return;
    state.screenStack.pop();

    const finish = () => {
      el.remove();
      const below = screenLayer.lastElementChild;
      if (below) {
        below.inert = false;
        focusFirst(below);
      } else {
        screenLayer.hidden = true;
        sheetLayer.inert = false;
        dashboard.inert = !sheetLayer.hidden;
        if (!sheetLayer.hidden) focusFirst(sheetView);
      }
    };

    if (reduceMotion) return finish();
    el.classList.add("is-leaving");
    el.addEventListener("animationend", finish, { once: true });
  }

  function resetToDashboard() {
    screenLayer.replaceChildren();
    screenLayer.hidden = true;
    state.screenStack = [];
    sheetLayer.inert = false;
    closeSheet();
    dashboard.inert = false;
  }

  function back() {
    if (state.screenStack.length) popScreen();
    else popSheet();
  }

  /* ---------------------------------------------------------------------
     Select photo grid
     --------------------------------------------------------------------- */
  function buildGrid(view) {
    const grid = $("#photoGrid", view);
    const frag = document.createDocumentFragment();

    for (let i = 0; i < TILE_COUNT; i++) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "tile";
      tile.setAttribute("role", "option");
      tile.setAttribute("aria-label", `Photo ${i + 1}`);
      tile.dataset.index = i;
      tile.tabIndex = -1;

      const check = document.createElement("img");
      check.className = "tile__check";
      check.src = "assets/icons/check-square.svg";
      check.width = 12;
      check.height = 12;
      check.alt = "";
      tile.append(check);
      frag.append(tile);
    }
    grid.append(frag);
    syncSelection(view);
  }

  function syncSelection(root = sheetView) {
    const tiles = root.querySelectorAll(".tile");
    const sel = state.selectedTile;
    tiles.forEach((t, i) => {
      t.setAttribute("aria-selected", String(i === sel));
      t.tabIndex = i === (sel ?? 0) ? 0 : -1;   // roving tabindex
    });
    const count = $("#selCount", root);
    const btn = $("#importBtn", root);
    if (count) count.textContent = sel === null ? "0" : "1";
    if (btn) btn.disabled = sel === null;
  }

  function selectTile(index) {
    // Single select. Tapping another photo is the "Correct photo? → No" loop;
    // tapping the selected photo again clears the selection.
    state.selectedTile = state.selectedTile === index ? null : index;
    syncSelection();
  }

  function onGridKeydown(e) {
    const tile = e.target.closest(".tile");
    if (!tile) return;
    const i = Number(tile.dataset.index);
    const moves = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 };
    if (!(e.key in moves)) return;
    e.preventDefault();
    const next = Math.min(TILE_COUNT - 1, Math.max(0, i + moves[e.key]));
    const tiles = sheetView.querySelectorAll(".tile");
    tiles.forEach((t) => (t.tabIndex = -1));
    tiles[next].tabIndex = 0;
    tiles[next].focus();
  }

  /* ---------------------------------------------------------------------
     Camera placeholder
     --------------------------------------------------------------------- */
  function cameraEl() {
    return screenLayer.querySelector('[data-screen="camera"]');
  }

  function shoot() {
    const cam = cameraEl();
    if (!cam) return;
    const frame = $("#camFrame", cam);
    frame.classList.add("is-captured");
    frame.classList.remove("is-flash");
    void frame.offsetWidth;
    frame.classList.add("is-flash");
    $("#camHint", cam).textContent = "Captured photo";
    $("#camShoot", cam).hidden = true;
    $("#camConfirm", cam).hidden = false;
    focusFirst($("#camConfirm", cam));
  }

  function retake() {
    const cam = cameraEl();
    if (!cam) return;
    const frame = $("#camFrame", cam);
    frame.classList.remove("is-captured", "is-flash");
    $("#camHint", cam).textContent = "Line up the recipe inside the frame";
    $("#camConfirm", cam).hidden = true;
    $("#camShoot", cam).hidden = false;
    focusFirst($("#camShoot", cam));
  }

  /* ---------------------------------------------------------------------
     Toast for flows outside this prototype
     --------------------------------------------------------------------- */
  let toastTimer;
  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 2200);
  }

  /* ---------------------------------------------------------------------
     Event delegation
     --------------------------------------------------------------------- */
  device.addEventListener("click", (e) => {
    const tile = e.target.closest(".tile");
    if (tile) return selectTile(Number(tile.dataset.index));

    const el = e.target.closest("[data-action]");
    if (!el || el.disabled) return;
    const { action, target } = el.dataset;

    switch (action) {
      case "open":   return openSheet(target, el);
      case "go":     return pushSheet(target);
      case "back":   return back();
      case "close":  return closeSheet();
      case "screen": return pushScreen(target);
      case "shoot":  return shoot();
      case "retake": return retake();
      case "done":   return resetToDashboard();
      case "import": {
        const fromCamera = state.screenStack.at(-1) === "camera";
        return pushScreen("review", fromCamera
          ? { source: "camera" }
          : { source: "library", index: state.selectedTile });
      }
      case "stub":   return toast(`${el.dataset.stub} isn't part of this prototype`);
    }
  });

  device.addEventListener("keydown", onGridKeydown);

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (state.screenStack.length) popScreen();
    else if (state.sheetStack.length) closeSheet();
  });

  /* Drag the handle down to dismiss the sheet */
  (() => {
    let startY = 0;
    let dy = 0;
    let startT = 0;
    let dragging = false;

    sheetGrab.addEventListener("pointerdown", (e) => {
      dragging = true;
      startY = e.clientY;
      startT = performance.now();
      dy = 0;
      sheetGrab.setPointerCapture(e.pointerId);
      sheet.classList.add("is-dragging");
    });
    sheetGrab.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      dy = Math.max(0, (e.clientY - startY) / state.zoom);   // screen px → Figma px
      sheet.style.setProperty("--drag", `${dy}px`);
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      sheet.classList.remove("is-dragging");
      const velocity = dy / Math.max(1, performance.now() - startT);
      if (dy > 70 || velocity > 0.5) closeSheet();
      else sheet.style.setProperty("--drag", "0px");
    };
    sheetGrab.addEventListener("pointerup", end);
    sheetGrab.addEventListener("pointercancel", end);
  })();

  /* ---------------------------------------------------------------------
     Init
     --------------------------------------------------------------------- */
  fit();
  window.addEventListener("resize", fit);

  // Deep link straight into a step, without animation (handy for reviews + testing)
  const deep = params.get("state");
  const paths = {
    add: ["add"],
    import: ["add", "import"],
    source: ["add", "import", "source"],
    library: ["add", "import", "source", "library"],
    camera: ["add", "import", "source"],
    review: ["add", "import", "source", "library"],
  };
  if (deep && paths[deep]) {
    document.documentElement.classList.add("no-anim");
    state.quiet = true;
    const path = paths[deep];
    openSheet(path[0], $(".fab"), { animate: false });
    path.slice(1).forEach((p) => {
      state.sheetStack.push(p);
    });
    renderSheetView(path.at(-1), null);
    if (deep === "camera") pushScreen("camera", { instant: true });
    if (deep === "review") pushScreen("review", { source: "library", index: state.selectedTile ?? 5, instant: true });
    state.quiet = false;
    requestAnimationFrame(() => requestAnimationFrame(() =>
      document.documentElement.classList.remove("no-anim")));
  }
})();
