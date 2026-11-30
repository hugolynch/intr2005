/* =========================================================================
   Asado — Import from photo prototype
   Flow (from the flow chart):
     Dashboard → Add menu → Add recipe (import options)
       ├─ From the web / socials / text → paste → Import → Recipe
       ├─ From a photo → Photo source
       │    ├─ From library → Select photo → Import → Recipe
       │    └─ Take a photo → Camera → Happy with photo? (Retake ↺ / Use photo) → Recipe
       └─ From scratch → blank Recipe
     Recipe → Save → Dashboard (onboarding task 1 checked, 1/4)

   Dev helpers (URL params):
     ?scale=1            render at Figma's 1:1 size (280 × 520)
     ?state=library      open straight into a step:
                         add | import | web | socials | text | source | library | camera
                         | review (loading) | recipe (loaded) | scratch | done (dashboard at 1/4)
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
  const TASK_COUNT = 4;
  const LOAD_MS = 1600;      // simulated "reading your recipe" time

  /* Dummy recipe every import resolves to */
  const RECIPE = {
    title: "Charred Flank Steak with Chimichurri",
    meta: ["Serves 4", "Prep 20 min", "Cook 15 min"],
    ingredients: [
      ["1½ lb", "flank steak"],
      ["2 tsp", "kosher salt"],
      ["1 tsp", "black pepper, coarsely ground"],
      ["1 cup", "flat-leaf parsley, finely chopped"],
      ["¼ cup", "fresh oregano, chopped"],
      ["4", "garlic cloves, minced"],
      ["1 tsp", "red pepper flakes"],
      ["½ cup", "olive oil"],
      ["3 tbsp", "red wine vinegar"],
    ],
    steps: [
      "Season the steak all over with salt and pepper and let it sit at room temperature for 30 minutes.",
      "Stir together the parsley, oregano, garlic, pepper flakes, olive oil and vinegar. Season with salt and set aside.",
      "Heat a grill or cast-iron pan over high heat until it just starts to smoke.",
      "Grill the steak 5–6 minutes per side for medium-rare, then rest it for 10 minutes.",
      "Slice thinly against the grain and spoon the chimichurri over the top.",
    ],
  };

  /* Per-source copy for the loading state and the source chip on the result */
  const SOURCES = {
    library: { status: "Reading your photo…",        icon: "landscape",  chip: () => "From your photos" },
    camera:  { status: "Reading your photo…",        icon: "camera",     chip: () => "From camera" },
    web:     { status: "Fetching recipe from link…", icon: "link",       chip: (v) => hostOf(v) || "From the web" },
    socials: { status: "Pulling recipe from post…",  icon: "like",       chip: (v) => `@lafamiliagrill · ${platformOf(v)}` },
    text:    { status: "Organizing your text…",      icon: "text-style", chip: () => "From pasted text" },
  };

  function hostOf(value) {
    try { return new URL(value.trim()).hostname.replace(/^www\./, ""); }
    catch { return ""; }
  }

  function platformOf(value) {
    const v = (value || "").toLowerCase();
    if (v.includes("tiktok")) return "TikTok";
    if (v.includes("youtu")) return "YouTube";
    if (v.includes("pinterest") || v.includes("pin.it")) return "Pinterest";
    return "Instagram";
  }

  const esc = (str) => str.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const state = {
    sheetStack: [],          // e.g. ["add", "import", "source", "library"]
    screenStack: [],         // e.g. ["camera", "review"]
    selectedTile: null,      // no photo selected until the user picks one
    lastTrigger: null,
    zoom: 1,
    reviewTimer: null,
    completed: new Set(),    // onboarding tasks done, by data-task id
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

    if (name === "review") setupReview(el, data);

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
    if (el.dataset.screen === "review") clearTimeout(state.reviewTimer);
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
    clearTimeout(state.reviewTimer);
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
     Imported recipe screen: simulated loading, then the dummy recipe.
     "From scratch" uses the same screen with blank editable fields.
     --------------------------------------------------------------------- */
  function setupReview(el, data) {
    const scroll = $("#reviewScroll", el);
    const save = $("#saveBtn", el);
    clearTimeout(state.reviewTimer);

    if (data.source === "scratch") {
      $("#reviewTitle", el).textContent = "New recipe";
      el.setAttribute("aria-label", "New recipe");
      $("#editBtn", el).hidden = true;
      $(".import-bar", el).classList.add("import-bar--end");
      scroll.replaceChildren(scratchForm());
      return;
    }

    const src = SOURCES[data.source] || SOURCES.library;
    $("#reviewStatus", el).textContent = src.status;

    const show = () => {
      scroll.replaceChildren(recipeView(src, data.value));
      scroll.scrollTop = 0;
      save.disabled = false;
    };
    if (data.instant) show();
    else state.reviewTimer = setTimeout(show, reduceMotion ? 300 : LOAD_MS);
  }

  function recipeView(src, value) {
    const article = document.createElement("article");
    article.className = "recipe";
    article.innerHTML = `
      <div class="recipe__hero">
        <img src="assets/icons/landscape.svg" width="12" height="12" alt="">
        <span class="recipe__source"><img src="assets/icons/${src.icon}.svg" width="10" height="10" alt="">${esc(src.chip(value || ""))}</span>
      </div>
      <div class="recipe__head">
        <h3 class="recipe__title">${esc(RECIPE.title)}</h3>
        <div class="chips">${RECIPE.meta.map((m) => `<span class="chip">${esc(m)}</span>`).join("")}</div>
      </div>
      <section class="recipe__section">
        <h4 class="recipe__label">Ingredients <span class="recipe__count">${RECIPE.ingredients.length}</span></h4>
        <ul class="recipe__ingredients">
          ${RECIPE.ingredients.map(([q, i]) => `<li><span class="recipe__qty">${esc(q)}</span><span>${esc(i)}</span></li>`).join("")}
        </ul>
      </section>
      <section class="recipe__section">
        <h4 class="recipe__label">Steps <span class="recipe__count">${RECIPE.steps.length}</span></h4>
        <ol class="recipe__steps">
          ${RECIPE.steps.map((s) => `<li>${esc(s)}</li>`).join("")}
        </ol>
      </section>`;
    return article;
  }

  function scratchForm() {
    const form = document.createElement("div");
    form.className = "recipe recipe--form";
    form.innerHTML = `
      <div class="recipe__hero recipe__hero--add">
        <img src="assets/icons/camera.svg" width="12" height="12" alt="">
        <span>Add a cover photo</span>
      </div>
      <input class="field field--title" type="text" placeholder="Recipe title" aria-label="Recipe title" autocomplete="off" data-required>
      <section class="recipe__section">
        <h4 class="recipe__label">Ingredients</h4>
        <textarea class="field field--area" placeholder="One ingredient per line" aria-label="Ingredients"></textarea>
      </section>
      <section class="recipe__section">
        <h4 class="recipe__label">Steps</h4>
        <textarea class="field field--area" placeholder="One step per line" aria-label="Steps"></textarea>
      </section>`;
    return form;
  }

  /* ---------------------------------------------------------------------
     Paste-to-import fields: Import is enabled once there's something in it
     --------------------------------------------------------------------- */
  function syncRequired(input) {
    const scope = input.closest(".sheet-body, .screen");
    const btn = scope && scope.querySelector("[data-needs-value]");
    if (btn) btn.disabled = !input.value.trim();
  }

  function paste(el) {
    const input = sheetView.querySelector("[data-required]");
    if (!input) return;
    input.value = el.dataset.paste;
    syncRequired(input);
    input.focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------------------
     Onboarding checklist on the dashboard
     --------------------------------------------------------------------- */
  const CHECK_SVG =
    '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">' +
    '<circle cx="6" cy="6" r="6" fill="currentColor"/>' +
    '<path d="M3.4 6.2 5.2 8l3.4-3.6" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function syncChecklist() {
    const n = state.completed.size;
    $(".progress__fill").style.width = `${(n / TASK_COUNT) * 100}%`;
    $(".progress__label").textContent = `${n}/${TASK_COUNT}`;
    $(".progress").setAttribute("aria-valuenow", String(n));

    document.querySelectorAll(".task[data-task]").forEach((task) => {
      const done = state.completed.has(task.dataset.task);
      task.classList.toggle("is-done", done);
      let check = $(".task__check", task);
      if (done && !check) {
        check = document.createElement("span");
        check.className = "task__check";
        check.innerHTML = `${CHECK_SVG}<span class="visually-hidden">Completed</span>`;
        task.prepend(check);
      } else if (!done && check) {
        check.remove();
      }
    });
  }

  function saveRecipe() {
    state.completed.add("recipe");
    resetToDashboard();
    syncChecklist();
    toast("Recipe saved");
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
      case "screen": return pushScreen(target, { source: el.dataset.source });
      case "shoot":  return shoot();
      case "retake": return retake();
      case "save":   return saveRecipe();
      case "paste":  return paste(el);
      case "import": {
        if (el.dataset.source) {
          const input = sheetView.querySelector("[data-required]");
          return pushScreen("review", { source: el.dataset.source, value: input ? input.value : "" });
        }
        const fromCamera = state.screenStack.at(-1) === "camera";
        return pushScreen("review", fromCamera
          ? { source: "camera" }
          : { source: "library", index: state.selectedTile });
      }
      case "stub":   return toast(`${el.dataset.stub} isn't part of this prototype`);
    }
  });

  device.addEventListener("keydown", onGridKeydown);

  device.addEventListener("input", (e) => {
    if (e.target.matches("[data-required]")) syncRequired(e.target);
  });

  // Enter in a single-line link field imports straight away
  device.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !e.target.matches("input[data-required]")) return;
    const btn = e.target.closest(".sheet-body")?.querySelector("[data-action='import']");
    if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
  });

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
    web: ["add", "import", "web"],
    socials: ["add", "import", "socials"],
    text: ["add", "import", "text"],
    camera: ["add", "import", "source"],
    review: ["add", "import", "source", "library"],
    recipe: ["add", "import", "source", "library"],
    scratch: ["add", "import"],
  };
  if (deep === "done") {
    state.completed.add("recipe");
    document.documentElement.classList.add("no-anim");
    syncChecklist();
    requestAnimationFrame(() => requestAnimationFrame(() =>
      document.documentElement.classList.remove("no-anim")));
  } else if (deep && paths[deep]) {
    document.documentElement.classList.add("no-anim");
    state.quiet = true;
    const path = paths[deep];
    openSheet(path[0], $(".fab"), { animate: false });
    path.slice(1).forEach((p) => {
      state.sheetStack.push(p);
    });
    renderSheetView(path.at(-1), null);
    if (deep === "camera") pushScreen("camera", { instant: true });
    if (deep === "review") pushScreen("review", { source: "library", index: state.selectedTile ?? 5 });
    if (deep === "recipe") pushScreen("review", { source: "library", index: 5, instant: true });
    if (deep === "scratch") pushScreen("review", { source: "scratch", instant: true });
    state.quiet = false;
    requestAnimationFrame(() => requestAnimationFrame(() =>
      document.documentElement.classList.remove("no-anim")));
  }
})();
