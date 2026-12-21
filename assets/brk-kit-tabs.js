/**
 * BRK — Abas "Compre uma" × "Monte seu kit" (snippets/brk-kit-tabs.liquid).
 * - Aba "single": mostra o bloco de compra normal do produto (.product-detail__buy-buttons).
 * - Aba "kit": esconde o bloco normal e mostra os cards. Cada card tem a vitrine da coleção
 *   e um preview à direita; ao escolher, o card fecha e o próximo vazio abre.
 * - Adiciona tudo de uma vez via /cart/add.js (property _kit) e abre o minicart.
 */
(() => {
  if (customElements.get("brk-kit-tabs")) return;

  const formatMoney = (cents, format) => {
    const value = (cents / 100).toFixed(2);
    const [int, dec] = value.split(".");
    const withDots = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    const commaFormat = `${withDots},${dec}`;
    const fmt = format || "R$ {{amount_with_comma_separator}}";
    return fmt.replace(/\{\{\s*(\w+)\s*\}\}/, (_, key) => {
      if (key === "amount") return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${dec}`;
      if (key === "amount_no_decimals") return withDots;
      return commaFormat;
    });
  };

  class BrkKitTabs extends HTMLElement {
    connectedCallback() {
      if (this._ready) return;
      this._ready = true;
      const d = this.dataset;
      try {
        this.products = JSON.parse(this.querySelector("[data-kit-products]").textContent);
      } catch (e) {
        this.products = [];
      }
      if (!this.products.length) return;

      this.byId = new Map(this.products.map((p) => [String(p.id), p]));
      this.defaultSlots = Number(d.defaultSlots) || 3;
      this.maxSlots = Number(d.maxSlots) || 10;
      this.slotsEl = this.querySelector("[data-slots]");
      this.template = this.querySelector("[data-slot-template]");
      this.moreBtn = this.querySelector("[data-more]");
      this.addBtn = this.querySelector("[data-add]");
      this.addText = this.querySelector("[data-add-text]");
      this.errorEl = this.querySelector("[data-error]");
      this.panel = this.querySelector('[data-panel="kit"]');
      this.buyButtons = this.closest(".product-detail__information")?.querySelector(".product-detail__buy-buttons");
      this.slots = [];

      for (let i = 0; i < this.defaultSlots; i++) this.addSlot(false);
      if (d.preselect === "true" && this.byId.has(d.currentId)) this.choose(this.slots[0], d.currentId, false);
      this.openNextEmpty();

      this.querySelectorAll("[data-tab]").forEach((tab) =>
        tab.addEventListener("click", () => this.setTab(tab.dataset.tab))
      );
      this.moreBtn.addEventListener("click", () => {
        const slot = this.addSlot(true);
        this.slots.forEach((s) => s !== slot && this.setOpen(s, false));
        this.setOpen(slot, true);
        slot.el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      this.addBtn.addEventListener("click", () => this.addToCart());

      this.setTab(d.startTab === "kit" ? "kit" : "single");
      this._animate = true;
    }

    setTab(name) {
      this.querySelectorAll("[data-tab]").forEach((t) => {
        const active = t.dataset.tab === name;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", active ? "true" : "false");
      });
      const kit = name === "kit";
      this.panel.hidden = !kit;
      const single = this.querySelector('[data-panel="single"]');
      if (single) single.hidden = kit;
      if (this.buyButtons) this.buyButtons.classList.toggle("brk-kit-hidden", kit);
      this.classList.toggle("is-kit", kit);
    }

    addSlot(removable) {
      const el = this.template.content.firstElementChild.cloneNode(true);
      const slot = { el, productId: null, removable };
      const grid = el.querySelector("[data-grid]");

      this.products.forEach((p) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "brk-kit__item";
        b.dataset.id = p.id;
        b.title = p.title;
        b.setAttribute("aria-label", p.title);
        b.innerHTML = `<img src="${p.thumb}" alt="" loading="lazy" width="80" height="80">`;
        b.addEventListener("click", () => {
          this.choose(slot, String(p.id), true);
        });
        b.addEventListener("mouseenter", () => this.showPreview(slot, p));
        b.addEventListener("mouseleave", () => this.showPreview(slot, this.byId.get(slot.productId)));
        grid.appendChild(b);
      });

      el.querySelector("[data-toggle]").addEventListener("click", () => {
        const open = !el.classList.contains("is-open");
        if (open) this.slots.forEach((s) => s !== slot && this.setOpen(s, false));
        this.setOpen(slot, open);
      });
      const remove = el.querySelector("[data-remove]");
      if (removable) {
        const doRemove = (e) => {
          e.stopPropagation();
          this.removeSlot(slot);
        };
        remove.addEventListener("click", doRemove);
        remove.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && doRemove(e));
      } else {
        remove.remove();
      }

      this.slots.push(slot);
      this.slotsEl.appendChild(el);
      this.renderSlot(slot);
      this.refresh();
      return slot;
    }

    removeSlot(slot) {
      this.slots = this.slots.filter((s) => s !== slot);
      slot.el.remove();
      this.slots.forEach((s) => this.renderSlot(s));
      this.refresh();
    }

    choose(slot, productId, advance) {
      slot.productId = productId;
      this.renderSlot(slot);
      this.refresh();
      clearTimeout(slot.closeTimer);
      if (!advance) {
        this.setOpen(slot, false);
        return;
      }
      // segura o card aberto um instante para a pessoa ver o preview da estampa escolhida
      slot.el.classList.add("is-picked");
      slot.closeTimer = setTimeout(() => {
        slot.el.classList.remove("is-picked");
        this.setOpen(slot, false);
        this.openNextEmpty();
      }, Number(this.dataset.closeDelay) || 900);
    }

    openNextEmpty() {
      const next = this.slots.find((s) => !s.productId);
      if (next) {
        this.slots.forEach((s) => s !== next && this.setOpen(s, false));
        this.setOpen(next, true);
      }
    }

    // Abre/fecha o card animando a altura nos dois sentidos.
    setOpen(slot, open, animate = this._animate) {
      const el = slot.el;
      el.querySelector("[data-toggle]").setAttribute("aria-expanded", open ? "true" : "false");
      if (el.classList.contains("is-open") === open) return; // já está indo (ou foi) para esse estado
      const body = el.querySelector("[data-body]");
      const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (slot.anim) slot.anim.cancel();
      if (!animate || reduce || !body.animate) {
        el.classList.toggle("is-open", open);
        return;
      }
      el.classList.add("is-animating");
      const from = el.classList.contains("is-open") ? body.offsetHeight : 0;
      el.classList.toggle("is-open", open);
      const to = open ? body.scrollHeight : 0;
      const anim = body.animate(
        [
          { height: `${from}px`, opacity: open ? 0 : 1 },
          { height: `${to}px`, opacity: open ? 1 : 0 },
        ],
        { duration: 380, easing: "cubic-bezier(.4, 0, .2, 1)" }
      );
      slot.anim = anim;
      const done = () => {
        if (slot.anim !== anim) return;
        slot.anim = null;
        el.classList.remove("is-animating");
      };
      anim.onfinish = done;
      anim.oncancel = done;
    }

    showPreview(slot, product) {
      const img = slot.el.querySelector("[data-preview-img]");
      const box = slot.el.querySelector("[data-preview]");
      if (product) {
        img.src = product.image;
        img.alt = product.title;
        box.classList.remove("is-empty");
      } else {
        img.removeAttribute("src");
        box.classList.add("is-empty");
      }
    }

    renderSlot(slot) {
      const d = this.dataset;
      const index = this.slots.indexOf(slot) + 1;
      const product = this.byId.get(slot.productId);
      slot.el.querySelectorAll("[data-label]").forEach((l) => (l.textContent = `${d.slotLabel} ${index}`));
      slot.el.querySelector("[data-name]").textContent = product ? product.title : d.chooseLabel;
      slot.el.querySelector("[data-action]").textContent = product ? d.changeLabel : "";
      slot.el.querySelector("[data-head-thumb]").innerHTML = product ? `<img src="${product.thumb}" alt="">` : "";
      slot.el.classList.toggle("is-filled", !!product);
      slot.el.querySelectorAll(".brk-kit__item").forEach((b) =>
        b.classList.toggle("is-selected", b.dataset.id === slot.productId)
      );
      this.showPreview(slot, product);
    }

    refresh() {
      const d = this.dataset;
      const filled = this.slots.filter((s) => s.productId);
      const full = filled.reduce((sum, s) => sum + this.byId.get(s.productId).price, 0);
      const off = Number(d.kitDiscount) || 0;
      const cap = Number(d.kitCap) || 0;
      const kitMin = Number(d.kitMin) || 1;
      // com preço do kit (cap): só os itens acima dele têm desconto e só eles contam para o mínimo
      const eligible = (p) => !cap || p.price > cap;
      const eligibleCount = cap ? filled.filter((s) => eligible(this.byId.get(s.productId))).length : this.slots.length;
      const hasDiscount = off > 0 && eligibleCount >= kitMin;
      const unitOff = hasDiscount ? off : 0;
      const total = filled.reduce((sum, s) => {
        const p = this.byId.get(s.productId);
        return sum + Math.max(0, p.price - (eligible(p) ? unitOff : 0));
      }, 0);
      const basePrice = cap ? cap + unitOff : this.products[0].price;
      this.querySelector("[data-count]").textContent = `${filled.length} de ${this.slots.length} escolhidas`;
      this.querySelector("[data-unit]").textContent = (d.unitLabel || "[preco] cada").replace(
        "[preco]",
        formatMoney(Math.max(0, basePrice - unitOff), d.moneyFormat)
      );
      this.querySelector("[data-total]").textContent = formatMoney(total, d.moneyFormat);
      const compare = this.querySelector("[data-compare]");
      compare.textContent = hasDiscount && full > total ? formatMoney(full, d.moneyFormat) : "";
      const save = this.querySelector("[data-save]");
      save.hidden = !(hasDiscount && full > total);
      if (!save.hidden) save.textContent = (d.saveLabel || "").replace("[valor]", formatMoney(full - total, d.moneyFormat));
      const missing = this.slots.length - filled.length;
      this.addBtn.disabled = missing > 0 || this.addBtn.classList.contains("is-loading");
      this.addText.textContent = missing > 0 ? d.pendingLabel.replace("[n]", missing) : d.addLabel;
      this.moreBtn.hidden = this.slots.length >= this.maxSlots;
    }

    async addToCart() {
      const d = this.dataset;
      const filled = this.slots.filter((s) => s.productId);
      if (filled.length !== this.slots.length) return;
      const counts = new Map();
      filled.forEach((s) => {
        const v = this.byId.get(s.productId).variant;
        counts.set(v, (counts.get(v) || 0) + 1);
      });
      const kitId = `${d.kitProperty || "Kit"} ${Date.now().toString(36).slice(-5).toUpperCase()}`;
      const items = [...counts].map(([id, quantity]) => ({ id, quantity, properties: { _kit: kitId } }));

      this.errorEl.hidden = true;
      this.addBtn.classList.add("is-loading");
      this.addBtn.disabled = true;
      try {
        const base = (window.routes && window.routes.cart_add_url) || "/cart/add";
        const res = await fetch(base.endsWith(".js") ? base : `${base}.js`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ items }),
        });
        const data = await res.json();
        if (!res.ok || data.status || data.errors) {
          throw new Error(data.description || data.message || "Não foi possível adicionar o kit.");
        }
        document.dispatchEvent(new CustomEvent("brk-kit:added", { detail: { items } }));
        this.addText.textContent = d.addedLabel;
        const notification = document.querySelector("cart-notification");
        if (notification && typeof notification.brkRefreshMinicart === "function") {
          await notification.brkRefreshMinicart();
          if (typeof notification.open === "function") notification.open();
        } else {
          window.location.href = "/cart";
        }
      } catch (err) {
        console.error("[brk-kit]", err);
        this.errorEl.textContent = err && err.message ? err.message : "Não foi possível adicionar o kit.";
        this.errorEl.hidden = false;
      } finally {
        this.addBtn.classList.remove("is-loading");
        setTimeout(() => this.refresh(), 1800);
      }
    }
  }

  customElements.define("brk-kit-tabs", BrkKitTabs);
})();
