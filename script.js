/* ============================================================
   JKFM website: one shared script. Vanilla JS only.
   1. Question toggles (accessible accordion)
   2. Enquiry form: posts to /api/enquiry (src/worker.js)
   3. Phone menu
   4. The building on the home and cleaning pages
   ============================================================ */

(function () {
  "use strict";

  /* ---------- 1. Question toggles ---------- */
  /* Answers ship visible in the markup so the content survives
     without JavaScript; collapsing is progressive enhancement. */

  var faqButtons = document.querySelectorAll(".faq-q");
  faqButtons.forEach(function (btn) {
    var target = document.getElementById(btn.getAttribute("aria-controls"));
    if (target) {
      target.hidden = true;
    }
    btn.setAttribute("aria-expanded", "false");
  });
  faqButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var expanded = btn.getAttribute("aria-expanded") === "true";
      var answer = document.getElementById(btn.getAttribute("aria-controls"));
      btn.setAttribute("aria-expanded", expanded ? "false" : "true");
      if (answer) {
        answer.hidden = expanded;
      }
    });
  });

  /* ---------- 2. Enquiry form ---------- */

  var form = document.querySelector('form[name="contact"]');
  var formStatus = document.getElementById("formStatus");

  if (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();

      var btn = form.querySelector('button[type="submit"]');
      var originalText = btn.textContent;
      btn.textContent = "Sending...";
      btn.disabled = true;

      var formData = new FormData(form);

      fetch("/api/enquiry", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(formData).toString()
      })
        .then(function (response) {
          if (response.ok) {
            formStatus.textContent =
              "Thank you. Your request has been sent and we will be in touch shortly.";
            formStatus.className = "form-status form-status--success";
            form.reset();
          } else {
            throw new Error("Form submission failed");
          }
        })
        .catch(function () {
          formStatus.textContent =
            "Something went wrong. Please call 0459 361 650 or email enquiries@jkfacilitiesmanagement.com.au.";
          formStatus.className = "form-status form-status--error";
        })
        .finally(function () {
          btn.textContent = originalText;
          btn.disabled = false;
        });
    });
  }

  /* ---------- 3. Phone menu ---------- */

  var menu = document.querySelector(".menu");
  var nav = document.getElementById("site-nav");

  function setMenu(open) {
    nav.classList.toggle("open", open);
    menu.setAttribute("aria-expanded", String(open));
  }

  if (menu && nav) {
    menu.addEventListener("click", function () {
      setMenu(!nav.classList.contains("open"));
    });
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) {
        setMenu(false);
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("open")) {
        setMenu(false);
        menu.focus();
      }
    });
  }

  /* ---------- 4. The building ---------- */
  /* Each button shows one area in the panel. A zone laid over the drawing
     does the same for a mouse or finger, and is outlined when chosen. */

  var rail = document.querySelector(".rail");

  if (rail) {
    var panel = document.querySelector(".panel");
    var header = document.querySelector(".site-head");
    var areaButtons = rail.querySelectorAll("button");

    areaButtons.forEach(function (btn) {
      var zone = document.createElement("div");
      zone.className = "zone";
      zone.style.cssText = btn.style.cssText;
      zone.dataset.area = btn.dataset.area;
      zone.classList.toggle("on", btn.getAttribute("aria-pressed") === "true");
      rail.appendChild(zone);

      function choose() {
        areaButtons.forEach(function (other) {
          other.setAttribute("aria-pressed", String(other === btn));
        });
        document.querySelectorAll(".area, .zone").forEach(function (el) {
          el.classList.toggle("on", el.dataset.area === btn.dataset.area);
        });
        /* On a phone, bring the answer into view and keep the chosen button
           in sight too. If both do not fit, the answer wins. */
        var box = panel.getBoundingClientRect();
        var hiddenBelow = box.bottom + 16 - window.innerHeight;
        var roomAbove = btn.getBoundingClientRect().top - header.offsetHeight - 16;
        var distance = Math.min(hiddenBelow, roomAbove);
        if (box.top - distance > window.innerHeight - 160) {
          distance = Math.min(hiddenBelow, box.top - header.offsetHeight - 16);
        }
        if (distance > 0) {
          window.scrollBy(0, distance);
        }
      }
      btn.addEventListener("click", choose);
      zone.addEventListener("click", choose);
    });
  }
})();
