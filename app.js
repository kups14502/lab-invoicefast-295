(function () {
  "use strict";

  var STORAGE_KEY = "invoicefast_draft";
  var CLIENTS_KEY = "invoicefast_clients";
  var PRO_KEY = "invoicefast_pro";
  // Pro unlocks only through the buyer's link (?key=...): the SHA-256 of that key must equal PRO_HASH.
  // The key itself is never in the site. Do not add any other unlock.
  var PRO_HASH = "64cf863f71f350407d20d70b43805da59beabb40fd04a5c60dab5ec78d09afdc";

  function todayStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function defaultState() {
    return {
      businessName: "",
      businessEmail: "",
      businessPhone: "",
      businessAddress: "",
      clientName: "",
      clientEmail: "",
      clientAddress: "",
      invoiceNumber: "INV-0001",
      currency: "$",
      issueDate: todayStr(),
      dueDate: "",
      taxPercent: 0,
      notes: "Thank you for your business.",
      items: [{ desc: "", qty: 1, rate: 0 }],
      logoDataUrl: "",
      theme: "slate"
    };
  }

  var state = loadDraft();
  var unlockKey = takeUnlockKey();
  var isPro = hasStoredPro();

  function loadDraft() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      var parsed = JSON.parse(raw);
      var base = defaultState();
      for (var k in base) {
        if (parsed[k] !== undefined) base[k] = parsed[k];
      }
      return base;
    } catch (e) {
      return defaultState();
    }
  }

  function saveDraft() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      /* storage unavailable, ignore */
    }
  }

  function takeUnlockKey() {
    try {
      var params = new URLSearchParams(window.location.search);
      var key = params.get("key");
      if (key === null) return "";
      params.delete("key");
      params.delete("session_id");
      var newQuery = params.toString();
      var newUrl = window.location.pathname + (newQuery ? "?" + newQuery : "") + window.location.hash;
      window.history.replaceState({}, "", newUrl);
      return key;
    } catch (e) {
      return "";
    }
  }

  function hasStoredPro() {
    try {
      return localStorage.getItem(PRO_KEY) === PRO_HASH;
    } catch (e) {
      return false;
    }
  }

  function sha256Hex(text) {
    if (!window.crypto || !window.crypto.subtle || !window.TextEncoder) {
      return Promise.reject(new Error("SubtleCrypto unavailable"));
    }
    return window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ("0" + b.toString(16)).slice(-2);
      }).join("");
    });
  }

  function unlockFromKey(key) {
    if (!key || isPro) return;
    sha256Hex(key).then(function (hex) {
      if (hex !== PRO_HASH) return;
      try {
        localStorage.setItem(PRO_KEY, PRO_HASH);
      } catch (e) {
        /* storage unavailable: Pro for this visit only */
      }
      isPro = true;
      wireProFeatures();
      el("buy-btn").hidden = true;
      renderPreview();
    }, function () {
      /* no SubtleCrypto (old browser or a page not on https): stay Free */
    });
  }

  function loadClients() {
    try {
      var raw = localStorage.getItem(CLIENTS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function saveClients(list) {
    try {
      localStorage.setItem(CLIENTS_KEY, JSON.stringify(list));
    } catch (e) {
      /* storage unavailable, ignore */
    }
  }

  function money(n) {
    if (isNaN(n)) n = 0;
    return n.toFixed(2);
  }

  function el(id) {
    return document.getElementById(id);
  }

  function bindField(id, key, kind) {
    var node = el(id);
    if (!node) return;
    node.value = state[key] || (kind === "number" ? 0 : "");
    node.addEventListener("input", function () {
      state[key] = kind === "number" ? parseFloat(node.value) || 0 : node.value;
      saveDraft();
      renderPreview();
    });
  }

  function renderItemsEditor() {
    var wrap = el("items-editor");
    wrap.innerHTML = "";
    state.items.forEach(function (item, idx) {
      var row = document.createElement("div");
      row.className = "item-row";

      var desc = document.createElement("input");
      desc.type = "text";
      desc.placeholder = "Description";
      desc.value = item.desc;
      desc.addEventListener("input", function () {
        item.desc = desc.value;
        saveDraft();
        renderPreview();
      });

      var qty = document.createElement("input");
      qty.type = "number";
      qty.min = "0";
      qty.step = "1";
      qty.value = item.qty;
      qty.addEventListener("input", function () {
        item.qty = parseFloat(qty.value) || 0;
        saveDraft();
        renderPreview();
      });

      var rate = document.createElement("input");
      rate.type = "number";
      rate.min = "0";
      rate.step = "0.01";
      rate.value = item.rate;
      rate.addEventListener("input", function () {
        item.rate = parseFloat(rate.value) || 0;
        saveDraft();
        renderPreview();
      });

      var remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-item-btn";
      remove.textContent = "x";
      remove.setAttribute("aria-label", "Remove line item");
      remove.addEventListener("click", function () {
        state.items.splice(idx, 1);
        if (state.items.length === 0) state.items.push({ desc: "", qty: 1, rate: 0 });
        saveDraft();
        renderItemsEditor();
        renderPreview();
      });

      row.appendChild(desc);
      row.appendChild(qty);
      row.appendChild(rate);
      row.appendChild(remove);
      wrap.appendChild(row);
    });
  }

  function computeTotals() {
    var subtotal = state.items.reduce(function (sum, it) {
      return sum + (it.qty || 0) * (it.rate || 0);
    }, 0);
    var tax = subtotal * ((state.taxPercent || 0) / 100);
    return { subtotal: subtotal, tax: tax, total: subtotal + tax };
  }

  function renderPreview() {
    el("prev-businessName").textContent = state.businessName || "Your business name";
    el("prev-businessAddress").textContent = state.businessAddress || "";
    var contactBits = [state.businessEmail, state.businessPhone].filter(Boolean);
    el("prev-businessContact").textContent = contactBits.join(" - ");

    el("prev-invoiceNumber").textContent = state.invoiceNumber || "";
    el("prev-issueDate").textContent = state.issueDate || "-";
    el("prev-dueDate").textContent = state.dueDate || "-";

    el("prev-clientName").textContent = state.clientName || "Client name";
    el("prev-clientAddress").textContent = state.clientAddress || "";
    el("prev-clientEmail").textContent = state.clientEmail || "";

    var itemsBody = el("prev-items");
    itemsBody.innerHTML = "";
    state.items.forEach(function (it) {
      var tr = document.createElement("tr");
      var amount = (it.qty || 0) * (it.rate || 0);
      tr.innerHTML =
        "<td>" + escapeHtml(it.desc || "") + "</td>" +
        "<td>" + (it.qty || 0) + "</td>" +
        "<td>" + state.currency + money(it.rate || 0) + "</td>" +
        "<td>" + state.currency + money(amount) + "</td>";
      itemsBody.appendChild(tr);
    });

    var totals = computeTotals();
    el("prev-subtotal").textContent = state.currency + money(totals.subtotal);
    el("prev-tax-label").textContent = "Tax (" + (state.taxPercent || 0) + "%)";
    el("prev-tax").textContent = state.currency + money(totals.tax);
    el("prev-total").textContent = state.currency + money(totals.total);

    el("prev-notes").textContent = state.notes || "";

    var preview = el("invoice-preview");
    preview.className = "invoice theme-" + state.theme;

    var logoImg = el("logo-preview");
    if (isPro && state.logoDataUrl) {
      logoImg.src = state.logoDataUrl;
      logoImg.hidden = false;
    } else {
      logoImg.hidden = true;
    }

    el("invoice-watermark").hidden = isPro;
  }

  function escapeHtml(str) {
    var div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function wireClientFields() {
    bindField("businessName", "businessName");
    bindField("businessEmail", "businessEmail");
    bindField("businessPhone", "businessPhone");
    bindField("businessAddress", "businessAddress");
    bindField("clientName", "clientName");
    bindField("clientEmail", "clientEmail");
    bindField("clientAddress", "clientAddress");
    bindField("invoiceNumber", "invoiceNumber");
    bindField("currency", "currency");
    bindField("issueDate", "issueDate");
    bindField("dueDate", "dueDate");
    bindField("taxPercent", "taxPercent", "number");
    bindField("notes", "notes");
  }

  function wireItems() {
    renderItemsEditor();
    el("addItemBtn").addEventListener("click", function () {
      state.items.push({ desc: "", qty: 1, rate: 0 });
      saveDraft();
      renderItemsEditor();
      renderPreview();
    });
  }

  function wirePrintAndClear() {
    el("print-btn").addEventListener("click", function () {
      window.print();
    });
    el("clearBtn").addEventListener("click", function () {
      if (!window.confirm("Clear all fields and start a new invoice?")) return;
      state = defaultState();
      saveDraft();
      populateFormFromState();
      renderItemsEditor();
      renderPreview();
    });
  }

  function populateFormFromState() {
    el("businessName").value = state.businessName;
    el("businessEmail").value = state.businessEmail;
    el("businessPhone").value = state.businessPhone;
    el("businessAddress").value = state.businessAddress;
    el("clientName").value = state.clientName;
    el("clientEmail").value = state.clientEmail;
    el("clientAddress").value = state.clientAddress;
    el("invoiceNumber").value = state.invoiceNumber;
    el("currency").value = state.currency;
    el("issueDate").value = state.issueDate;
    el("dueDate").value = state.dueDate;
    el("taxPercent").value = state.taxPercent;
    el("notes").value = state.notes;
  }

  function wireProFeatures() {
    if (!isPro) return;

    el("saved-clients-locked").hidden = true;
    el("saved-clients-unlocked").hidden = false;
    el("template-locked").hidden = true;
    el("template-unlocked").hidden = false;

    var select = el("clientSelect");
    function refreshClientSelect() {
      var clients = loadClients();
      select.innerHTML = '<option value="">Choose a saved client...</option>';
      clients.forEach(function (c, idx) {
        var opt = document.createElement("option");
        opt.value = String(idx);
        opt.textContent = c.name || "Unnamed client";
        select.appendChild(opt);
      });
    }
    refreshClientSelect();

    select.addEventListener("change", function () {
      var clients = loadClients();
      var c = clients[parseInt(select.value, 10)];
      if (!c) return;
      state.clientName = c.name || "";
      state.clientEmail = c.email || "";
      state.clientAddress = c.address || "";
      el("clientName").value = state.clientName;
      el("clientEmail").value = state.clientEmail;
      el("clientAddress").value = state.clientAddress;
      saveDraft();
      renderPreview();
    });

    el("saveClientBtn").addEventListener("click", function () {
      if (!state.clientName) {
        window.alert("Enter a client name before saving.");
        return;
      }
      var clients = loadClients();
      clients.push({
        name: state.clientName,
        email: state.clientEmail,
        address: state.clientAddress
      });
      saveClients(clients);
      refreshClientSelect();
    });

    el("deleteClientBtn").addEventListener("click", function () {
      var idx = parseInt(select.value, 10);
      if (isNaN(idx)) return;
      var clients = loadClients();
      clients.splice(idx, 1);
      saveClients(clients);
      refreshClientSelect();
    });

    el("logoInput").addEventListener("change", function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        state.logoDataUrl = reader.result;
        saveDraft();
        renderPreview();
      };
      reader.readAsDataURL(file);
    });

    el("removeLogoBtn").addEventListener("click", function () {
      state.logoDataUrl = "";
      el("logoInput").value = "";
      saveDraft();
      renderPreview();
    });

    var swatches = document.querySelectorAll(".theme-swatch");
    function markActiveSwatch() {
      swatches.forEach(function (s) {
        s.classList.toggle("active", s.getAttribute("data-theme") === state.theme);
      });
    }
    markActiveSwatch();
    swatches.forEach(function (s) {
      s.addEventListener("click", function () {
        state.theme = s.getAttribute("data-theme");
        saveDraft();
        markActiveSwatch();
        renderPreview();
      });
    });
  }

  function wireBuyButton() {
    var btn = el("buy-btn");
    if (window.VL && window.VL.payUrl) {
      btn.hidden = isPro;
      btn.addEventListener("click", function () {
        window.location.href = window.VL.payUrl;
      });
    } else {
      btn.hidden = true;
    }
  }

  function wireAnalytics() {
    if (window.VL && window.VL.analyticsCode) {
      var s = document.createElement("script");
      s.async = true;
      s.setAttribute("data-goatcounter", "https://" + window.VL.analyticsCode + ".goatcounter.com/count");
      s.src = "https://gc.zgo.at/count.js";
      document.body.appendChild(s);
    }
  }

  function wireAds() {
    if (window.VL && window.VL.adsenseClient) {
      var slot = el("ad-slot");
      slot.hidden = false;
      var s = document.createElement("script");
      s.async = true;
      s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + window.VL.adsenseClient;
      s.crossOrigin = "anonymous";
      document.head.appendChild(s);
      var ins = document.createElement("ins");
      ins.className = "adsbygoogle";
      ins.style.display = "block";
      ins.setAttribute("data-ad-client", window.VL.adsenseClient);
      ins.setAttribute("data-ad-format", "auto");
      slot.appendChild(ins);
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    }
  }

  function init() {
    el("year").textContent = new Date().getFullYear();
    populateFormFromState();
    wireClientFields();
    wireItems();
    wirePrintAndClear();
    wireProFeatures();
    wireBuyButton();
    wireAnalytics();
    wireAds();
    renderPreview();
    unlockFromKey(unlockKey);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
