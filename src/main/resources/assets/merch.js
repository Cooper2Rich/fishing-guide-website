"use strict";

document.querySelector("#shop-errors")?.focus();

document.querySelectorAll("[data-product-gallery]").forEach(gallery => {
  const photos = [...gallery.querySelectorAll("[data-product-photo]")];
  const buttons = [...gallery.querySelectorAll("[data-photo-index]")];
  const show = index => {
    photos.forEach((photo, i) => { photo.hidden = i !== index; });
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
  };
  buttons.forEach((button, index) => {
    button.addEventListener("click", () => show(index));
    button.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
      show(next);
      buttons[next].focus();
    });
  });
  show(0);
});

const uploads = document.querySelector("#merch-photos");
if (uploads) {
  const count = document.querySelector("[data-upload-count]");
  const validatePhotos = () => {
    const files = [...uploads.files];
    const kept = document.querySelectorAll(".guide-photo-option input:not(:checked)").length;
    const size = files.reduce((total, file) => total + file.size, 0);
    const error = files.length + kept > 6 ? "Keep up to six photos, including the existing photos you keep."
      : files.some(file => file.size > 8 * 1024 * 1024) ? "Each photo must be 8 MB or smaller."
      : size > 24 * 1024 * 1024 ? "Choose up to 24 MB of new photos at a time." : "";
    uploads.setCustomValidity(error);
    if (count) count.textContent = error || (files.length ? `${files.length} new photo${files.length === 1 ? "" : "s"} selected. ${kept} existing kept.` : "");
  };
  uploads.addEventListener("change", validatePhotos);
  document.querySelectorAll(".guide-photo-option input").forEach(input => input.addEventListener("change", validatePhotos));
}
