"use strict";
document.documentElement.classList.add("js");
document.querySelector("#guide-errors")?.focus();

function enhanceGallery(gallery) {
  const viewport = gallery.querySelector("[data-gallery-viewport]");
  const figures = [...gallery.querySelectorAll("[data-slide]")];
  if (figures.length < 2) return;
  const controls = gallery.querySelector("[data-gallery-controls]");
  const playback = gallery.querySelector("[data-playback]");
  const status = gallery.querySelector("[data-gallery-status]");
  const playbackStatus = gallery.querySelector("[data-playback-status]");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const interval = Math.max(250, Number(gallery.dataset.interval) || 5000);
  let userPaused = reduced.matches;
  let hovered = false;
  let focused = false;
  let timer;
  let index = 0;
  let pendingIndex = null;
  gallery.classList.add("is-enhanced");
  controls.hidden = false;
  function update() {
    gallery.dataset.index = String(index);
    gallery.dataset.paused = String(userPaused);
    playback.textContent = userPaused ? "Play" : "Pause";
    playback.setAttribute("aria-pressed", String(userPaused));
    status.textContent = String(index + 1).padStart(2, "0") + " / " + String(figures.length).padStart(2, "0");
    status.setAttribute("aria-label", "Slide " + (index + 1) + " of " + figures.length);
    playbackStatus.textContent = userPaused ? "Autoplay paused" : hovered || focused ? "Paused while browsing" : "Autoplay on";
    for (let position = 0; position < figures.length; position++) {
      figures[position].setAttribute("aria-label", "Slide " + (position + 1) + " of " + figures.length);
    }
  }
  function schedule() {
    clearTimeout(timer);
    if (!userPaused && !hovered && !focused && !document.hidden) timer = setTimeout(() => { move(1); }, interval);
    update();
  }
  function move(delta) {
    index = (index + delta + figures.length) % figures.length;
    pendingIndex = index;
    viewport.scrollTo({ left: index * viewport.clientWidth, behavior: reduced.matches ? "instant" : "smooth" });
    schedule();
  }
  gallery.querySelector("[data-next]").addEventListener("click", () => move(1));
  gallery.querySelector("[data-previous]").addEventListener("click", () => move(-1));
  playback.addEventListener("click", () => { userPaused = !userPaused; schedule(); });
  gallery.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") { hovered = true; schedule(); } });
  gallery.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") { hovered = false; schedule(); } });
  gallery.addEventListener("focusin", () => { focused = true; schedule(); });
  gallery.addEventListener("focusout", event => { focused = gallery.contains(event.relatedTarget); schedule(); });
  viewport.addEventListener("keydown", event => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault(); move(event.key === "ArrowRight" ? 1 : -1);
    }
  });
  viewport.addEventListener("scrollend", () => {
    if (pendingIndex !== null) {
      // An earlier smooth scroll may finish after a newer button command.
      // Complete the latest selection before accepting manual scroll positions.
      viewport.scrollTo({ left: pendingIndex * viewport.clientWidth, behavior: "instant" });
      pendingIndex = null;
      update();
      return;
    }
    index = Math.max(0, Math.min(figures.length - 1, Math.round(viewport.scrollLeft / viewport.clientWidth)));
    update();
  });
  viewport.addEventListener("pointerdown", () => { pendingIndex = null; });
  viewport.addEventListener("wheel", () => { pendingIndex = null; }, { passive: true });
  window.addEventListener("resize", () => viewport.scrollTo({ left: index * viewport.clientWidth, behavior: "instant" }));
  document.addEventListener("visibilitychange", schedule);
  reduced.addEventListener("change", event => { if (event.matches) userPaused = true; schedule(); });
  schedule();
}
for (const gallery of document.querySelectorAll("[data-gallery]")) enhanceGallery(gallery);

const form = document.querySelector("#inquiry-form");
if (form) {
  const fishing = form.dataset.service === "fishing";
  const fishingType = form.querySelector("#type");
  const lakeSelect = form.querySelector("#lake");
  const partyInput = form.querySelector("#partySize");
  const choices = [...document.querySelectorAll("[data-package-choice]")];
  const duration = form.elements.duration.value;
  const extraOne = Number(form.dataset.extraOne || 0);
  const extraTwo = Number(form.dataset.extraTwo || 0);
  function updateSelection(updateAddress = false) {
    const selected = fishing ? fishingType.selectedOptions[0] : null;
    const label = fishing ? selected.textContent.split(" — ")[0] : "Electronics Set-up";
    const base = Number(fishing ? selected.dataset.price : form.dataset.basePrice);
    const supplied = Number(partyInput.value);
    const party = Number.isInteger(supplied) && supplied >= 1 && supplied <= 4 ? supplied : 2;
    const extra = fishing ? party === 3 ? extraOne : party === 4 ? extraTwo : 0 : 0;
    const total = base + extra;
    document.querySelector("#package-summary").textContent = label + " · $" + total + " USD · I’ll confirm the details with you.";
    document.querySelector("#summary-title").textContent = label;
    document.querySelector("#summary-price").textContent = "$" + total;
    if (fishing) {
      document.querySelector("#experience-details").textContent = selected.dataset.note;
      document.querySelector("#experience-equipment").textContent = selected.dataset.equipment;
      const summaryImage = document.querySelector(".summary-photo img");
      summaryImage.src = selected.dataset.photo;
      summaryImage.alt = selected.dataset.photoAlt;
      summaryImage.width = Number(selected.dataset.photoWidth);
      summaryImage.height = Number(selected.dataset.photoHeight);
      document.querySelector(".summary-photo-place").textContent = selected.dataset.photoLabel;
      const lakeHelp = document.querySelector("#lake-experience-help");
      const help = document.createElement("p");
      help.className = "field-help";
      if (fishingType.value === "crappie") help.textContent = "Crappie trips are offered only on Cedar Creek and Lake Athens.";
      else if (fishingType.value === "white-bass-hybrids") help.textContent = "White Bass / Hybrids trips are offered only on Cedar Creek.";
      else {
        help.append("For another bass destination, ");
        const recommendation = document.createElement("a");
        recommendation.href = "/lakes/other-texas";
        recommendation.textContent = "send a lake recommendation";
        help.append(recommendation, " for me to review first.");
      }
      lakeHelp.replaceChildren(help);
      document.querySelector("#summary-base-price").textContent = "$" + base;
      document.querySelector("#summary-extra-price").textContent = "$" + extra;
      document.querySelector("#summary-party-count").textContent = party;
      document.querySelector("#summary-capacity").textContent = selected.dataset.capacity;
      partyInput.max = selected.dataset.capacity;
      document.querySelector("#party-pricing").textContent = "1–2 anglers: $" + base + " · 3 anglers: $" + (base + extraOne) + " · 4 anglers: $" + (base + extraTwo);
    }
    if (fishing) {
      const previousLake = lakeSelect.value;
      lakeSelect.replaceChildren(document.querySelector("#all-lake-options").content.cloneNode(true));
      for (const option of [...lakeSelect.options]) {
        if (option.value && !option.dataset.types.split(",").includes(fishingType.value)) option.remove();
      }
      lakeSelect.value = [...lakeSelect.options].some(option => option.value === previousLake) ? previousLake : "";
      if (lakeSelect.options.length === 2) lakeSelect.value = lakeSelect.options[1].value;
    }
    for (const panel of document.querySelectorAll("[data-lake-requirements]")) {
      panel.hidden = (fishing && !panel.dataset.types.split(",").includes(fishingType.value)) || (Boolean(lakeSelect.value) && panel.dataset.lakeRequirements !== lakeSelect.value);
      panel.open = panel.dataset.lakeRequirements === lakeSelect.value;
    }
    for (const panel of document.querySelectorAll("[data-general-requirements]")) {
      const seasonal = fishing && fishingType.value !== "bass";
      panel.hidden = (panel.dataset.generalRequirements === "seasonal") !== seasonal;
    }
    for (const choice of choices) {
      const selectedChoice = choice.dataset.packageChoice === fishingType.value;
      choice.closest("[data-package]").classList.toggle("is-selected", selectedChoice);
      choice.setAttribute("role", "button");
      choice.setAttribute("aria-pressed", String(selectedChoice));
    }
    const compare = document.querySelector("[data-duration-link]");
    if (compare) {
      const url = new URL(compare.href);
      compare.hidden = !selected.dataset.durations.split(",").includes(url.pathname.split("/").pop());
      url.searchParams.set("type", fishingType.value);
      if (lakeSelect.value) url.searchParams.set("lake", lakeSelect.value);
      else url.searchParams.delete("lake");
      url.searchParams.set("partySize", String(party));
      compare.href = url.pathname + url.search;
    }
    if (updateAddress) {
      const selectedUrl = new URL("/book-a-trip/" + duration, window.location.origin);
      if (fishing) { selectedUrl.searchParams.set("type", fishingType.value); selectedUrl.searchParams.set("partySize", String(party)); }
      if (lakeSelect.value) selectedUrl.searchParams.set("lake", lakeSelect.value);
      history.replaceState(null, "", selectedUrl.pathname + selectedUrl.search);
    }
  }
  for (const choice of choices) {
    choice.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      fishingType.value = choice.dataset.packageChoice;
      updateSelection(true);
      const heading = document.querySelector("#inquiry-title");
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
    });
    choice.addEventListener("keydown", event => { if (event.key === " ") { event.preventDefault(); choice.click(); } });
  }
  if (fishing) { fishingType.addEventListener("change", () => updateSelection(true)); partyInput.addEventListener("input", () => updateSelection(true)); }
  lakeSelect.addEventListener("change", () => updateSelection(true));
  updateSelection();
  const submit = form.querySelector("[type=submit]");
  form.addEventListener("submit", () => {
    if (form.checkValidity()) { submit.disabled = true; submit.firstChild.textContent = "Sending inquiry… "; }
  });
  window.addEventListener("pageshow", () => { submit.disabled = false; submit.firstChild.textContent = "Send demo inquiry "; });
  document.querySelector("#inquiry-errors")?.focus();
}

// Keep conditional fields usable without JavaScript; show only relevant fields when enhanced.
const equipment = document.querySelector("#equipment");
if (equipment) {
  const equipmentPanel = document.querySelector("[data-personal-equipment]");
  const updateEquipment = () => { equipmentPanel.hidden = equipment.value !== "personal"; };
  equipment.addEventListener("change", updateEquipment);
  updateEquipment();
}

const lakeRequestForm = document.querySelector("#lake-request-form");
if (lakeRequestForm) {
  const water = lakeRequestForm.querySelector("#water");
  const otherPanel = lakeRequestForm.querySelector("[data-other-water]");
  const otherWater = lakeRequestForm.querySelector("#otherWater");
  const updateWater = () => {
    otherPanel.hidden = water.value !== "other";
    otherWater.required = water.value === "other";
  };
  water.addEventListener("change", updateWater);
  updateWater();
  const submit = lakeRequestForm.querySelector("[type=submit]");
  lakeRequestForm.addEventListener("submit", () => {
    if (lakeRequestForm.checkValidity()) { submit.disabled = true; submit.firstChild.textContent = "Sending recommendation… "; }
  });
  window.addEventListener("pageshow", () => { submit.disabled = false; submit.firstChild.textContent = "Send lake recommendation "; });
  document.querySelector("#inquiry-errors")?.focus();
}
