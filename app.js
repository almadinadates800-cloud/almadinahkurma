(function () {
  "use strict";
  var cfg = window.APP_CONFIG;
  var sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  var $ = function (id) { return document.getElementById(id); };
  var state = { settings: {}, categories: [], products: [], cat: null, cart: [] };

  // ---------- util ----------
  function rp(n) { return "Rp" + Math.round(Number(n) || 0).toLocaleString("id-ID"); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function waDigits(n) {
    var d = String(n || "").replace(/\D/g, "");
    if (d.indexOf("0") === 0) d = "62" + d.slice(1);
    return d;
  }
  function saveCart() { try { localStorage.setItem("cart", JSON.stringify(state.cart)); } catch (e) {} }
  function loadCart() { try { state.cart = JSON.parse(localStorage.getItem("cart") || "[]"); } catch (e) { state.cart = []; } }

  // ---------- load data ----------
  function init() {
    loadCart();
    Promise.all([
      sb.from("settings").select("*").eq("id", 1).single(),
      sb.from("categories").select("*").order("sort_order"),
      sb.from("products")
        .select("id,name,description,image_url,is_featured,category_id,product_variants(id,size_label,size_ml,price,stock,is_active)")
        .eq("is_active", true).order("sort_order"),
    ]).then(function (r) {
      if (r[0].error || r[2].error) throw (r[0].error || r[2].error);
      state.settings = r[0].data || {};
      state.categories = r[1].data || [];
      state.products = (r[2].data || []).map(function (p) {
        p.product_variants = (p.product_variants || []).filter(function (v) { return v.is_active; })
          .sort(function (a, b) { return (a.size_ml || 0) - (b.size_ml || 0); });
        return p;
      }).filter(function (p) { return p.product_variants.length; });
      renderShell(); renderChips(); renderProducts(); renderCart();
    }).catch(function (e) {
      $("grid").innerHTML = '<p class="err">Gagal memuat data. Periksa config.js (URL dan anon key Supabase). ' + esc(e.message || e) + "</p>";
    });
  }

  function renderShell() {
    var s = state.settings, name = s.business_name || "Toko";
    document.title = name;
    $("brandName").textContent = name;
    if (s.logo_url) { $("logo").src = s.logo_url; $("logo").hidden = false; }
    $("heroTitle").textContent = name;
    $("heroDesc").textContent = s.description || "Minuman sehat segar, dibuat dengan bahan pilihan.";
    if (s.banner_url) { $("hero").style.backgroundImage = "url('" + s.banner_url.replace(/'/g, "%27") + "')"; $("hero").classList.add("has-img"); }
    $("waBtn").href = "https://wa.me/" + waDigits(s.whatsapp_owner) + "?text=" + encodeURIComponent("Halo, saya ingin bertanya tentang produk " + name);
    var f = [];
    if (s.address) f.push(esc(s.address));
    if (s.contact_info) f.push(esc(s.contact_info));
    if (s.instagram) f.push("Instagram: " + esc(s.instagram));
    if (s.tiktok) f.push("TikTok: " + esc(s.tiktok));
    $("foot").innerHTML = f.join("<br>") + "<br>© " + new Date().getFullYear() + " " + esc(name);
  }

  function renderChips() {
    var h = '<button class="chip' + (state.cat == null ? " on" : "") + '" data-c="">Semua</button>';
    state.categories.forEach(function (c) {
      h += '<button class="chip' + (state.cat === c.id ? " on" : "") + '" data-c="' + c.id + '">' + esc(c.name) + "</button>";
    });
    $("chips").innerHTML = h;
  }
  $("chips").addEventListener("click", function (e) {
    var b = e.target.closest(".chip"); if (!b) return;
    state.cat = b.dataset.c ? Number(b.dataset.c) : null;
    renderChips(); renderProducts();
  });

  // ---------- katalog ----------
  function stockText(v) {
    if (v.stock <= 0) return '<span class="stock out">Stok habis</span>';
    if (v.stock <= 5) return '<span class="stock low">Sisa ' + v.stock + "</span>";
    return '<span class="stock">Tersedia (' + v.stock + ")</span>";
  }
  function card(p) {
    var opts = p.product_variants.map(function (v) {
      return '<option value="' + v.id + '"' + (v.stock <= 0 ? " disabled" : "") + ">" + esc(v.size_label) + " - " + rp(v.price) + (v.stock <= 0 ? " (habis)" : "") + "</option>";
    }).join("");
    var first = p.product_variants.filter(function (v) { return v.stock > 0; })[0] || p.product_variants[0];
    var img = p.image_url ? '<img loading="lazy" src="' + esc(p.image_url) + '" alt="' + esc(p.name) + '">' : "🥛";
    return '<div class="card" data-p="' + p.id + '"><div class="ph">' + img + '</div><div class="card-b">' +
      "<h3>" + esc(p.name) + "</h3>" + (p.description ? '<p class="desc">' + esc(p.description) + "</p>" : "") +
      '<select class="vsel">' + opts + "</select>" +
      '<div class="row"><span class="price">' + rp(first.price) + "</span>" + '<span class="sinfo">' + stockText(first) + "</span></div>" +
      '<div class="row"><div class="qty"><button type="button" data-a="-">−</button><span class="q">1</span><button type="button" data-a="+">+</button></div></div>' +
      '<button class="btn add" type="button"' + (first.stock <= 0 ? " disabled" : "") + ">Tambah ke Keranjang</button></div></div>";
  }
  function renderProducts() {
    var list = state.products.filter(function (p) { return state.cat == null || p.category_id === state.cat; });
    var feat = state.products.filter(function (p) { return p.is_featured; });
    $("featuredWrap").hidden = !(state.cat == null && feat.length);
    $("featured").innerHTML = feat.map(card).join("");
    $("allTitle").hidden = $("featuredWrap").hidden;
    $("grid").innerHTML = list.length ? list.map(card).join("") : '<p class="muted">Belum ada produk di kategori ini.</p>';
    // pilih varian pertama yang tersedia
    document.querySelectorAll(".card").forEach(function (c) {
      var p = findP(c.dataset.p), first = p.product_variants.filter(function (v) { return v.stock > 0; })[0];
      if (first) c.querySelector(".vsel").value = first.id;
    });
  }
  function findP(id) { return state.products.filter(function (p) { return String(p.id) === String(id); })[0]; }
  function findV(p, vid) { return p.product_variants.filter(function (v) { return String(v.id) === String(vid); })[0]; }

  function cardClick(e) {
    var c = e.target.closest(".card"); if (!c) return;
    var p = findP(c.dataset.p), v = findV(p, c.querySelector(".vsel").value), q = c.querySelector(".q");
    var a = e.target.dataset.a;
    if (a) {
      var n = Number(q.textContent) + (a === "+" ? 1 : -1);
      q.textContent = Math.max(1, Math.min(n, Math.max(v.stock, 1)));
    } else if (e.target.classList.contains("add")) {
      addToCart(p, v, Number(q.textContent)); q.textContent = "1";
    }
  }
  function cardChange(e) {
    if (!e.target.classList.contains("vsel")) return;
    var c = e.target.closest(".card"), p = findP(c.dataset.p), v = findV(p, e.target.value);
    c.querySelector(".price").textContent = rp(v.price);
    c.querySelector(".sinfo").innerHTML = stockText(v);
    c.querySelector(".add").disabled = v.stock <= 0;
    c.querySelector(".q").textContent = "1";
  }
  ["grid", "featured"].forEach(function (id) { $(id).addEventListener("click", cardClick); $(id).addEventListener("change", cardChange); });

  // ---------- keranjang ----------
  function addToCart(p, v, qty) {
    var line = state.cart.filter(function (l) { return l.variant_id === v.id; })[0];
    var next = (line ? line.qty : 0) + qty;
    if (next > v.stock) { alert("Stok " + p.name + " " + v.size_label + " hanya tersisa " + v.stock + "."); next = v.stock; }
    if (line) line.qty = next;
    else state.cart.push({ variant_id: v.id, name: p.name, size: v.size_label, price: Number(v.price), qty: next, stock: v.stock });
    saveCart(); renderCart(); openCart();
  }
  function subtotal() { return state.cart.reduce(function (s, l) { return s + l.price * l.qty; }, 0); }
  function renderCart() {
    var n = state.cart.reduce(function (s, l) { return s + l.qty; }, 0);
    $("cartCount").textContent = n;
    if (!state.cart.length) {
      $("cartBody").innerHTML = '<p class="muted">Keranjang masih kosong.</p>'; $("cartFoot").innerHTML = ""; return;
    }
    $("cartBody").innerHTML = state.cart.map(function (l, i) {
      return '<div class="item"><div><strong>' + esc(l.name) + "</strong><br><small>" + esc(l.size) + " · " + rp(l.price) + "</small><br>" +
        '<button class="link" data-del="' + i + '">Hapus</button></div>' +
        '<div style="text-align:right"><div class="qty"><button data-m="' + i + '">−</button><span>' + l.qty + '</span><button data-p="' + i + '">+</button></div>' +
        "<div><strong>" + rp(l.price * l.qty) + "</strong></div></div></div>";
    }).join("");
    $("cartFoot").innerHTML = '<div class="tot"><span>Subtotal</span><span>' + rp(subtotal()) + "</span></div>" +
      '<p class="muted small">Ongkos kirim dihitung setelah pesanan dikonfirmasi.</p><button class="btn block" id="toCheckout">Checkout</button>';
  }
  $("cartBody").addEventListener("click", function (e) {
    var t = e.target, i;
    if (t.dataset.del != null) { state.cart.splice(Number(t.dataset.del), 1); }
    else if (t.dataset.m != null) { i = Number(t.dataset.m); state.cart[i].qty--; if (state.cart[i].qty < 1) state.cart.splice(i, 1); }
    else if (t.dataset.p != null) { i = Number(t.dataset.p); if (state.cart[i].qty < state.cart[i].stock) state.cart[i].qty++; else alert("Stok tidak mencukupi."); }
    else return;
    saveCart(); renderCart();
  });
  function openCart() { $("drawer").hidden = false; $("backdrop").hidden = false; }
  function closeCart() { $("drawer").hidden = true; $("backdrop").hidden = true; }
  $("openCart").onclick = openCart; $("closeCart").onclick = closeCart; $("backdrop").onclick = closeCart;
  $("cartFoot").addEventListener("click", function (e) {
    if (e.target.id === "toCheckout") { closeCart(); $("modal").hidden = false; }
  });
  $("closeForm").onclick = function () { $("modal").hidden = true; };

  // ---------- checkout ----------
  function buildWaMessage(no, f, items, sub) {
    var lines = items.map(function (l, i) { return (i + 1) + ". " + l.name + " " + l.size + " x " + l.qty; }).join("\n");
    return "Halo, saya ingin melakukan pemesanan.\n\nNomor Pesanan: " + no + "\n\nNama: " + f.name +
      "\n\nDaftar Pesanan:\n" + lines + "\n\nSubtotal: " + rp(sub) +
      "\n\nAlamat Pengiriman:\n" + f.address + ", " + f.district + ", " + f.city + ", " + f.province + " " + f.postal +
      (f.note ? "\n\nCatatan: " + f.note : "") +
      "\n\nMohon konfirmasi pesanan dan ongkos kirimnya. Terima kasih.";
  }
  $("form").addEventListener("submit", function (e) {
    e.preventDefault();
    var fd = new FormData(e.target), f = {};
    ["name", "phone", "address", "district", "city", "province", "postal", "note"].forEach(function (k) { f[k] = (fd.get(k) || "").trim(); });
    var phoneDigits = f.phone.replace(/\D/g, "");
    var err = $("formErr"); err.hidden = true;
    if (phoneDigits.length < 9) { err.textContent = "Nomor WhatsApp tidak valid."; err.hidden = false; return; }
    if (!/^\d{5}$/.test(f.postal)) { err.textContent = "Kode pos harus 5 angka."; err.hidden = false; return; }
    var items = state.cart.slice();
    $("submitBtn").disabled = true; $("submitBtn").textContent = "Memproses…";
    sb.rpc("place_order", {
      p_name: f.name, p_phone: f.phone, p_address: f.address, p_district: f.district, p_city: f.city,
      p_province: f.province, p_postal: f.postal, p_note: f.note || null,
      p_items: items.map(function (l) { return { variant_id: l.variant_id, qty: l.qty }; }),
    }).then(function (r) {
      if (r.error) throw r.error;
      var o = r.data;
      var msg = buildWaMessage(o.order_no, f, items, o.subtotal);
      var url = "https://wa.me/" + waDigits(state.settings.whatsapp_owner) + "?text=" + encodeURIComponent(msg);
      state.cart = []; saveCart(); renderCart();
      $("modal").hidden = true; $("shop").hidden = true;
      $("doneNo").textContent = o.order_no; $("doneWa").href = url; $("done").hidden = false;
      window.scrollTo(0, 0);
      window.open(url, "_blank");   // jika diblokir browser, tombol di halaman konfirmasi tetap bisa dipakai
    }).catch(function (ex) {
      var m = ex.message || "Terjadi kesalahan.";
      err.textContent = /stok|tersedia/i.test(m) ? m + " Silakan perbarui keranjang." : "Gagal membuat pesanan: " + m;
      err.hidden = false;
    }).then(function () { $("submitBtn").disabled = false; $("submitBtn").textContent = "PESAN SEKARANG"; });
  });
  $("doneBack").onclick = function () { $("done").hidden = true; $("shop").hidden = false; init(); };

  init();
})();
