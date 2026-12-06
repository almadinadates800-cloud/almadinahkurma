(function () {
  "use strict";
  const cfg = window.APP_CONFIG;
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const $ = (id) => document.getElementById(id);
  const S = { settings: {}, page: "dashboard", range: null, chart: "harian", group: "harian", orderFilter: "", matTab: "bahan", stockTab: "stok", stockLow: false };
  const A = {}; // aksi klik (data-act)
  const F = {}; // aksi form (data-form)

  // ---------- util ----------
  const num = (v) => Number(v) || 0;
  const rp = (n) => (num(n) < 0 ? "-Rp" : "Rp") + Math.abs(Math.round(num(n))).toLocaleString("id-ID");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const iso = (d) => { const x = new Date(d); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
  const fd = (d) => new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  const fdt = (d) => new Date(d).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const waDigits = (n) => { let d = String(n || "").replace(/\D/g, ""); if (d.indexOf("0") === 0) d = "62" + d.slice(1); return d; };
  const STATUS = { pesanan_baru: "Pesanan baru", menunggu_konfirmasi_ongkir: "Menunggu konfirmasi ongkir", menunggu_pembayaran: "Menunggu pembayaran", pembayaran_diterima: "Pembayaran diterima", sedang_diproses: "Sedang diproses", siap_dikirim: "Siap dikirim", dibatalkan: "Dibatalkan", dalam_pengiriman: "Dalam pengiriman", selesai: "Selesai" };
  const STATUS_ORDER = ["pesanan_baru", "menunggu_konfirmasi_ongkir", "menunggu_pembayaran", "pembayaran_diterima", "sedang_diproses", "siap_dikirim", "dalam_pengiriman", "selesai", "dibatalkan"];
  const ok = (res) => { if (res.error) throw res.error; return res.data; };
  const isPaid = (o) => o.payment_status === "lunas" && o.status !== "dibatalkan";
  const revenue = (o) => num(o.subtotal) - num(o.discount);
  const cogs = (o) => (o.order_items || []).reduce((s, i) => s + num(i.qty) * num(i.hpp_snapshot), 0);
  const minOf = (v) => (v.min_stock == null ? num(S.settings.default_min_stock) : num(v.min_stock));
  const invNo = (o) => String(o.order_no).replace("ORD", "INV");
  function statusBadge(s) { return '<span class="badge' + (s === "dibatalkan" ? " red" : s === "selesai" ? "" : " gray") + '">' + esc(STATUS[s] || s) + "</span>"; }
  function toast(msg, bad) { const t = $("toast"); t.textContent = msg; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, bad ? 5000 : 2500); }
  async function run(fn) { try { await fn(); } catch (e) { toast(e.message || String(e), true); console.error(e); } }
  function openModal(html, wide) { $("modalBox").className = "modal-box" + (wide ? " wide" : ""); $("modalBox").innerHTML = html; $("modal").hidden = false; }
  function closeModal() { $("modal").hidden = true; $("modalBox").innerHTML = ""; }
  const mhead = (t) => '<div class="mhead"><h2>' + t + '</h2><button class="x" data-act="close">✕</button></div>';
  function download(name, rows) {
    const csv = "﻿" + rows.map((r) => r.map((c) => '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"').join(";")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400000) return file;
    try {
      const bmp = await createImageBitmap(file), sc = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
      return blob || file;
    } catch (e) { return file; }
  }
  async function upload(file, folder) {
    const f = await shrink(file), ext = f === file ? ((file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg") : "jpg";
    const path = folder + "/" + Date.now() + "-" + Math.random().toString(36).slice(2, 7) + "." + ext;
    const r = await sb.storage.from("produk").upload(path, f, { cacheControl: "3600", contentType: f.type || undefined });
    if (r.error) throw r.error;
    return sb.storage.from("produk").getPublicUrl(path).data.publicUrl;
  }
  function defaultRange() { const n = new Date(); return { from: iso(new Date(n.getFullYear(), n.getMonth(), 1)), to: iso(n) }; }
  function rangeBar() {
    const r = S.range || (S.range = defaultRange());
    return '<div class="bar"><label>Dari<input type="date" name="rfrom" value="' + r.from + '"></label><label>Sampai<input type="date" name="rto" value="' + r.to + '"></label>' +
      '<button class="btn ghost sm" data-act="range" data-r="today">Hari ini</button><button class="btn ghost sm" data-act="range" data-r="7">7 hari</button>' +
      '<button class="btn ghost sm" data-act="range" data-r="month">Bulan ini</button><button class="btn ghost sm" data-act="range" data-r="year">Tahun ini</button></div>';
  }
  const rangeEnd = (to) => { const d = new Date(to + "T00:00:00"); d.setDate(d.getDate() + 1); return d.toISOString(); };
  const rangeStart = (from) => new Date(from + "T00:00:00").toISOString();

  // ---------- auth ----------
  async function start() {
    const { data } = await sb.auth.getSession();
    if (!data.session) return showLogin();
    const adm = await sb.rpc("is_admin");
    if (adm.error || !adm.data) { await sb.auth.signOut(); showLogin("Akun ini belum terdaftar sebagai owner. Lihat langkah terakhir di schema.sql."); return; }
    S.settings = ok(await sb.from("settings").select("*").eq("id", 1).single());
    $("login").hidden = true; $("app").hidden = false;
    $("sideBrand").textContent = S.settings.business_name || "Owner";
    go(location.hash.slice(1) || "dashboard");
  }
  function showLogin(msg) { $("app").hidden = true; $("login").hidden = false; if (msg) { $("loginErr").textContent = msg; $("loginErr").hidden = false; } }
  $("loginForm").addEventListener("submit", (e) => {
    e.preventDefault(); const f = new FormData(e.target); $("loginErr").hidden = true;
    sb.auth.signInWithPassword({ email: f.get("email"), password: f.get("password") }).then((r) => {
      if (r.error) { $("loginErr").textContent = "Email atau password salah."; $("loginErr").hidden = false; } else start();
    });
  });
  A.logout = () => run(async () => { await sb.auth.signOut(); location.reload(); });

  // ---------- navigasi ----------
  const PAGES = {
    dashboard: ["Dashboard", pDashboard], orders: ["Pesanan Masuk", pOrders], products: ["Produk", pProducts], stock: ["Manajemen Stok", pStock],
    materials: ["Bahan Baku & HPP", pMaterials], invoice: ["Invoice", pInvoice], sales: ["Laporan Penjualan", pSales],
    finance: ["Laporan Keuangan", pFinance], expenses: ["Pengeluaran", pExpenses], settings: ["Pengaturan", pSettings],
  };
  function go(p) {
    if (!PAGES[p]) p = "dashboard";
    S.page = p; location.hash = p;
    document.querySelectorAll("#side a[data-p]").forEach((a) => a.classList.toggle("on", a.dataset.p === p));
    $("pageTitle").textContent = PAGES[p][0]; $("side").classList.remove("open");
    $("content").innerHTML = '<p class="muted">Memuat…</p>';
    run(PAGES[p][1]);
  }
  const refresh = () => go(S.page);
  $("menuBtn").onclick = () => $("side").classList.toggle("open");
  window.addEventListener("hashchange", () => { if (!$("app").hidden && location.hash.slice(1) !== S.page) go(location.hash.slice(1)); });

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-act]");
    if (t && A[t.dataset.act]) { e.preventDefault(); run(() => A[t.dataset.act](t, e)); return; }
    if (e.target.id === "modal") closeModal();
  });
  document.addEventListener("submit", (e) => {
    const f = e.target.closest("form[data-form]");
    if (f && F[f.dataset.form]) { e.preventDefault(); const b = f.querySelector("[type=submit]"); if (b) b.disabled = true; run(() => F[f.dataset.form](f)).then(() => { if (b) b.disabled = false; }); }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.classList.contains("upl")) {
      run(async () => {
        const file = t.files[0]; if (!file) return;
        toast("Mengunggah foto…"); const url = await upload(file, t.dataset.folder || "umum");
        const form = t.closest("form"); form.elements[t.dataset.target].value = url;
        const img = form.querySelector('img[data-prev="' + t.dataset.target + '"]'); if (img) { img.src = url; img.hidden = false; }
        toast("Foto terunggah. Jangan lupa tekan Simpan.");
      }); return;
    }
    if (t.name === "rfrom" || t.name === "rto") { S.range = S.range || defaultRange(); S.range[t.name === "rfrom" ? "from" : "to"] = t.value; refresh(); return; }
    if (t.id === "ofilter") { S.orderFilter = t.value; refresh(); }
    if (t.id === "lowonly") { S.stockLow = t.checked; refresh(); }
    if (t.id === "grpsel") { S.group = t.value; refresh(); }
  });
  A.close = () => closeModal();
  A.range = (el) => {
    const n = new Date(), r = el.dataset.r;
    if (r === "today") S.range = { from: iso(n), to: iso(n) };
    else if (r === "7") S.range = { from: iso(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 6)), to: iso(n) };
    else if (r === "month") S.range = defaultRange();
    else S.range = { from: n.getFullYear() + "-01-01", to: iso(n) };
    refresh();
  };

  // =====================================================================
  // DASHBOARD
  // =====================================================================
  const weekStart = (d) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x); };
  function bars(data) {
    const max = Math.max(1, ...data.map((d) => d.v));
    return '<div class="bars">' + data.map((d) => '<div class="bar-col" title="' + esc(d.l) + ": " + rp(d.v) + '"><div class="bar-v" style="height:' + (d.v / max) * 100 + '%"></div><span>' + esc(d.s) + "</span></div>").join("") + "</div>";
  }
  async function pDashboard() {
    const since = new Date(); since.setDate(since.getDate() - 400);
    const [orders, exps, vars] = await Promise.all([
      sb.from("orders").select("id,order_no,status,payment_status,subtotal,discount,created_at,order_items(product_name,size_label,qty,hpp_snapshot)").gte("created_at", since.toISOString()).limit(5000),
      sb.from("expenses").select("expense_date,amount,counts_in_profit").gte("expense_date", iso(since)),
      sb.from("product_variants").select("id,size_label,stock,min_stock,products(name)").eq("is_active", true),
    ]).then((r) => r.map(ok));
    const now = new Date(), today = iso(now), ym = today.slice(0, 7);
    const live = orders.filter((o) => o.status !== "dibatalkan"), paid = orders.filter(isPaid);
    const sumRev = (list) => list.reduce((s, o) => s + revenue(o), 0);
    const todayRev = sumRev(paid.filter((o) => iso(o.created_at) === today)), monthPaid = paid.filter((o) => iso(o.created_at).slice(0, 7) === ym);
    const monthRev = sumRev(monthPaid), monthCogs = monthPaid.reduce((s, o) => s + cogs(o), 0);
    const monthExp = exps.filter((e) => e.counts_in_profit && e.expense_date.slice(0, 7) === ym).reduce((s, e) => s + num(e.amount), 0);
    const profit = monthRev - monthCogs - monthExp;
    const incoming = live.filter((o) => ["pesanan_baru", "menunggu_konfirmasi_ongkir"].includes(o.status)).length;
    const done = orders.filter((o) => o.status === "selesai").length, unpaid = live.filter((o) => o.payment_status === "belum_dibayar").length;
    const prod = {};
    paid.forEach((o) => o.order_items.forEach((i) => { prod[i.product_name] = (prod[i.product_name] || 0) + i.qty; }));
    const top = Object.entries(prod).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const low = vars.filter((v) => v.stock <= minOf(v)).sort((a, b) => a.stock - b.stock);
    // grafik
    const series = [];
    if (S.chart === "harian") for (let i = 13; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i), k = iso(d); series.push({ k, l: fd(d), s: d.getDate(), v: sumRev(paid.filter((o) => iso(o.created_at) === k)) }); }
    else if (S.chart === "mingguan") for (let i = 7; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 7), k = weekStart(d); series.push({ k, l: "Minggu " + fd(k), s: new Date(k).getDate() + "/" + (new Date(k).getMonth() + 1), v: sumRev(paid.filter((o) => weekStart(o.created_at) === k)) }); }
    else for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1), k = iso(d).slice(0, 7); series.push({ k, l: d.toLocaleDateString("id-ID", { month: "long", year: "numeric" }), s: d.toLocaleDateString("id-ID", { month: "short" }), v: sumRev(paid.filter((o) => iso(o.created_at).slice(0, 7) === k)) }); }
    const card = (l, v, c) => '<div class="stat ' + (c || "") + '"><small>' + l + "</small><b>" + v + "</b></div>";
    $("content").innerHTML =
      (low.length ? '<div class="alert">⚠️ ' + low.length + " varian stok menipis/habis. <a href=\"#stock\">Lihat stok</a></div>" : "") +
      '<div class="cards">' + card("Penjualan hari ini", rp(todayRev)) + card("Penjualan bulan ini", rp(monthRev)) + card("Pesanan masuk (perlu ditindak)", incoming) +
      card("Pesanan selesai", done) + card("Belum dibayar", unpaid) + card("Total pendapatan (12 bln)", rp(sumRev(paid))) +
      card("Pengeluaran bulan ini", rp(monthExp)) + card("Estimasi laba bersih bulan ini", rp(profit), profit >= 0 ? "pos" : "neg") + "</div>" +
      '<div class="panel"><div class="tabs">' + ["harian", "mingguan", "bulanan"].map((m) => '<button class="tab' + (S.chart === m ? " on" : "") + '" data-act="chart" data-m="' + m + '">' + m[0].toUpperCase() + m.slice(1) + "</button>").join("") + "</div>" +
      "<h3>Penjualan " + S.chart + "</h3>" + bars(series) + "</div>" +
      '<div class="two"><div class="panel"><h3>🏆 Produk terlaris</h3>' + (top.length ? '<ul class="item-list">' + top.map((t) => "<li><span>" + esc(t[0]) + "</span><b>" + t[1] + " terjual</b></li>").join("") + "</ul>" : '<p class="muted">Belum ada penjualan lunas.</p>') + "</div>" +
      '<div class="panel"><h3>📦 Stok hampir habis</h3>' + (low.length ? '<ul class="item-list">' + low.slice(0, 8).map((v) => "<li><span>" + esc(v.products.name) + " " + esc(v.size_label) + "</span><b>" + (v.stock <= 0 ? "Habis" : "Sisa " + v.stock) + "</b></li>").join("") + "</ul>" : '<p class="muted">Semua stok aman.</p>') + "</div></div>" +
      '<p class="muted small">Penjualan dihitung dari pesanan berstatus lunas (tanpa ongkir). Laba = penjualan − HPP − pengeluaran operasional.</p>';
  }
  A.chart = (el) => { S.chart = el.dataset.m; refresh(); };

  // =====================================================================
  // PESANAN
  // =====================================================================
  async function pOrders() {
    let q = sb.from("orders").select("id,order_no,customer_name,customer_phone,status,payment_status,total,created_at").order("created_at", { ascending: false }).limit(200);
    if (S.orderFilter) q = q.eq("status", S.orderFilter);
    const rows = ok(await q);
    $("content").innerHTML = '<div class="bar"><select id="ofilter"><option value="">Semua status</option>' + STATUS_ORDER.map((s) => '<option value="' + s + '"' + (S.orderFilter === s ? " selected" : "") + ">" + STATUS[s] + "</option>").join("") + "</select></div>" +
      '<div class="panel tw"><table><thead><tr><th>No. Pesanan</th><th>Tanggal</th><th>Customer</th><th class="right">Total</th><th>Status</th><th>Bayar</th><th></th></tr></thead><tbody>' +
      (rows.length ? rows.map((o) => '<tr><td><b>' + esc(o.order_no) + "</b></td><td>" + fdt(o.created_at) + "</td><td>" + esc(o.customer_name) + '</td><td class="right">' + rp(o.total) + "</td><td>" + statusBadge(o.status) + "</td><td>" + (o.payment_status === "lunas" ? '<span class="badge">Lunas</span>' : '<span class="badge warn">Belum</span>') + '</td><td><button class="btn sm" data-act="order" data-id="' + o.id + '">Detail</button></td></tr>').join("") : '<tr><td colspan="7" class="muted">Belum ada pesanan.</td></tr>') + "</tbody></table></div>";
  }
  A.order = async (el) => {
    const id = el.dataset.id;
    const o = ok(await sb.from("orders").select("*,order_items(*)").eq("id", id).single());
    const hist = ok(await sb.from("orders").select("id,order_no,total,status,payment_status,created_at").eq("customer_phone", o.customer_phone).neq("id", id).order("created_at", { ascending: false }).limit(10));
    const edit = !o.stock_deducted && o.status !== "dibatalkan";
    const items = (o.order_items || []).sort((a, b) => a.id - b.id);
    openModal(mhead("Pesanan " + esc(o.order_no)) +
      '<p class="muted small">' + fdt(o.created_at) + "</p>" +
      '<div class="panel"><b>' + esc(o.customer_name) + '</b><br>WhatsApp: <a target="_blank" rel="noopener" href="https://wa.me/' + waDigits(o.customer_phone) + '">' + esc(o.customer_phone) + "</a><br>" +
      esc(o.address) + ", " + esc(o.district) + ", " + esc(o.city) + ", " + esc(o.province) + " " + esc(o.postal_code) + (o.customer_note ? '<br><i>Catatan customer: ' + esc(o.customer_note) + "</i>" : "") + "</div>" +
      '<form data-form="order" data-id="' + o.id + '"><h3>Item pesanan</h3><ul class="item-list">' +
      items.map((i) => "<li><span>" + esc(i.product_name) + " " + esc(i.size_label) + "<br><small class='muted'>" + rp(i.unit_price) + " ×</small></span>" + (edit ? '<input name="q_' + i.id + '" type="number" min="0" value="' + i.qty + '" style="width:80px">' : "<b>" + i.qty + "</b>") + "</li>").join("") + "</ul>" +
      (edit ? '<p class="muted small">Ubah jumlah (0 = hapus item). Hanya bisa sebelum pembayaran dikonfirmasi.</p>' : "") +
      '<div class="two"><label>Ongkos kirim (Rp)<input name="shipping_cost" type="number" min="0" value="' + num(o.shipping_cost) + '"></label><label>Diskon (Rp)<input name="discount" type="number" min="0" value="' + num(o.discount) + '"></label></div>' +
      '<p><b>Subtotal:</b> ' + rp(o.subtotal) + " · <b>Total:</b> " + rp(o.total) + "</p>" +
      '<div class="two"><label>Status pesanan<select name="status">' + STATUS_ORDER.map((s) => '<option value="' + s + '"' + (o.status === s ? " selected" : "") + ">" + STATUS[s] + "</option>").join("") + '</select></label>' +
      '<label>Status pembayaran<select name="payment_status"><option value="belum_dibayar"' + (o.payment_status === "belum_dibayar" ? " selected" : "") + '>Belum dibayar</option><option value="lunas"' + (o.payment_status === "lunas" ? " selected" : "") + ">Lunas</option></select></label></div>" +
      '<label>Catatan owner<textarea name="owner_note" rows="2">' + esc(o.owner_note || "") + "</textarea></label>" +
      '<p class="muted small">Stok berkurang otomatis sekali saja saat status pembayaran menjadi Lunas. Status Dibatalkan mengembalikan stok.' + (o.stock_deducted ? " <b>(Stok pesanan ini sudah dikurangi.)</b>" : "") + "</p>" +
      '<div class="row"><button class="btn" type="submit">Simpan</button><button type="button" class="btn ghost" data-act="invoice" data-id="' + o.id + '">Invoice</button></div></form>' +
      (hist.length ? "<h3 style='margin-top:1rem'>Riwayat transaksi customer</h3><ul class='item-list'>" + hist.map((h) => "<li><span>" + esc(h.order_no) + " · " + fd(h.created_at) + "</span><span>" + rp(h.total) + " " + statusBadge(h.status) + "</span></li>").join("") + "</ul>" : ""), true);
  };
  F.order = async (form) => {
    const id = form.dataset.id, f = new FormData(form);
    const cur = ok(await sb.from("orders").select("*,order_items(*)").eq("id", id).single());
    const upd = { shipping_cost: num(f.get("shipping_cost")), discount: num(f.get("discount")), owner_note: f.get("owner_note") || null, status: f.get("status"), payment_status: f.get("payment_status") };
    if (!cur.stock_deducted && cur.status !== "dibatalkan") {
      let sub = 0;
      for (const it of cur.order_items) {
        const q = parseInt(f.get("q_" + it.id), 10);
        if (isNaN(q)) { sub += it.qty * it.unit_price; continue; }
        if (q !== it.qty) { if (q <= 0) ok(await sb.from("order_items").delete().eq("id", it.id)); else ok(await sb.from("order_items").update({ qty: q }).eq("id", it.id)); }
        if (q > 0) sub += q * it.unit_price;
      }
      upd.subtotal = sub;
    }
    if (upd.shipping_cost > 0 && cur.status === "menunggu_konfirmasi_ongkir" && upd.status === cur.status) upd.status = "menunggu_pembayaran";
    ok(await sb.from("orders").update(upd).eq("id", id));
    toast("Pesanan disimpan."); closeModal(); refresh();
  };

  // =====================================================================
  // INVOICE
  // =====================================================================
  async function pInvoice() {
    const rows = ok(await sb.from("orders").select("id,order_no,customer_name,total,status,payment_status,shipping_cost,created_at").neq("status", "dibatalkan").order("created_at", { ascending: false }).limit(200));
    $("content").innerHTML = '<p class="muted">Pilih pesanan untuk melihat, mencetak, atau mengirim invoice lewat WhatsApp. Isi ongkos kirim di halaman Pesanan sebelum mengirim.</p><div class="panel tw"><table><thead><tr><th>No. Invoice</th><th>Tanggal</th><th>Customer</th><th class="right">Total</th><th>Ongkir</th><th>Bayar</th><th></th></tr></thead><tbody>' +
      (rows.length ? rows.map((o) => "<tr><td><b>" + esc(invNo(o)) + "</b></td><td>" + fd(o.created_at) + "</td><td>" + esc(o.customer_name) + '</td><td class="right">' + rp(o.total) + "</td><td>" + (num(o.shipping_cost) > 0 ? rp(o.shipping_cost) : '<span class="badge warn">Belum diisi</span>') + "</td><td>" + (o.payment_status === "lunas" ? '<span class="badge">Lunas</span>' : '<span class="badge warn">Belum</span>') + '</td><td><button class="btn sm" data-act="invoice" data-id="' + o.id + '">Buka</button></td></tr>').join("") : '<tr><td colspan="7" class="muted">Belum ada pesanan.</td></tr>') + "</tbody></table></div>";
  }
  A.invoice = async (el) => {
    const o = ok(await sb.from("orders").select("*,order_items(*)").eq("id", el.dataset.id).single());
    const s = S.settings, items = (o.order_items || []).sort((a, b) => a.id - b.id), paidTxt = o.payment_status === "lunas";
    const html = '<div class="inv" id="invoiceArea"><div class="inv-head"><div><h1>INVOICE</h1><b>' + esc(s.business_name) + "</b><br>" + esc(s.address || "") + (s.whatsapp_owner ? "<br>WhatsApp: " + esc(s.whatsapp_owner) : "") + '</div><div class="right"><b>' + esc(invNo(o)) + "</b><br>Tanggal: " + fd(o.created_at) + '<br><span class="stamp ' + (paidTxt ? "" : "red") + '">' + (paidTxt ? "LUNAS" : "BELUM DIBAYAR") + "</span></div></div>" +
      "<p><b>Ditagihkan kepada:</b><br>" + esc(o.customer_name) + "<br>WhatsApp: " + esc(o.customer_phone) + "<br>" + esc(o.address) + ", " + esc(o.district) + ", " + esc(o.city) + ", " + esc(o.province) + " " + esc(o.postal_code) + "</p>" +
      '<table><thead><tr><th>Produk</th><th>Ukuran</th><th class="right">Jml</th><th class="right">Harga</th><th class="right">Total</th></tr></thead><tbody>' +
      items.map((i) => "<tr><td>" + esc(i.product_name) + "</td><td>" + esc(i.size_label) + '</td><td class="right">' + i.qty + '</td><td class="right">' + rp(i.unit_price) + '</td><td class="right">' + rp(i.line_total) + "</td></tr>").join("") + "</tbody></table>" +
      '<table class="tot" style="margin-top:.6rem"><tr><td></td><td class="right">Subtotal</td><td class="right" style="width:150px">' + rp(o.subtotal) + "</td></tr>" +
      '<tr><td></td><td class="right">Ongkos kirim</td><td class="right">' + rp(o.shipping_cost) + "</td></tr>" +
      (num(o.discount) ? '<tr><td></td><td class="right">Diskon</td><td class="right">-' + rp(o.discount) + "</td></tr>" : "") +
      '<tr class="grand"><td></td><td class="right">TOTAL PEMBAYARAN</td><td class="right">' + rp(o.total) + "</td></tr></table>" +
      '<p style="margin-top:1rem"><b>Pembayaran:</b> ' + esc(s.payment_methods || "") + (s.bank_info ? "<br>" + esc(s.bank_info).replace(/\n/g, "<br>") : "") + '</p><p class="muted small">Terima kasih telah berbelanja di ' + esc(s.business_name) + ".</p></div>";
    const msg = "*INVOICE " + invNo(o) + "*\n" + s.business_name + "\n\nHalo " + o.customer_name + ", berikut rincian pesanan Anda:\n\n" +
      items.map((i, n) => (n + 1) + ". " + i.product_name + " " + i.size_label + " x " + i.qty + " = " + rp(i.line_total)).join("\n") +
      "\n\nSubtotal: " + rp(o.subtotal) + "\nOngkos kirim: " + rp(o.shipping_cost) + (num(o.discount) ? "\nDiskon: -" + rp(o.discount) : "") + "\n*Total pembayaran: " + rp(o.total) + "*\nStatus: " + (paidTxt ? "LUNAS" : "Belum dibayar") +
      (paidTxt ? "" : "\n\nPembayaran ke:\n" + (s.payment_methods || "") + "\n" + (s.bank_info || "")) + "\n\nTerima kasih 🙏";
    const wa = "https://wa.me/" + waDigits(o.customer_phone) + "?text=" + encodeURIComponent(msg);
    openModal(mhead("Invoice " + esc(invNo(o))) + (num(o.shipping_cost) <= 0 ? '<div class="alert">Ongkos kirim masih Rp0. Isi dulu di halaman Pesanan jika perlu.</div>' : "") + html +
      '<div class="row" style="margin-top:.8rem"><a class="btn" target="_blank" rel="noopener" href="' + wa + '">Kirim via WhatsApp</a><button class="btn ghost" data-act="print">Cetak / Simpan PDF</button><button class="btn ghost" data-act="close">Tutup</button></div>' +
      '<p class="muted small">Untuk PDF: tekan Cetak, lalu pilih "Simpan sebagai PDF" sebagai printer.</p>', true);
  };
  A.print = () => window.print();

  // =====================================================================
  // PRODUK
  // =====================================================================
  async function pProducts() {
    const rows = ok(await sb.from("products").select("id,name,image_url,is_active,is_featured,categories(name),product_variants(id,price,is_active)").order("sort_order"));
    $("content").innerHTML = '<div class="bar"><button class="btn" data-act="product" data-id="">+ Tambah produk</button><button class="btn ghost" data-act="addcat">+ Kategori baru</button></div><div class="panel tw"><table><thead><tr><th></th><th>Produk</th><th>Kategori</th><th>Varian</th><th>Status</th><th></th></tr></thead><tbody>' +
      rows.map((p) => { const pr = p.product_variants.map((v) => num(v.price)); return '<tr><td>' + (p.image_url ? '<img class="thumb" style="width:44px;height:44px" src="' + esc(p.image_url) + '" alt="">' : "🥛") + "</td><td><b>" + esc(p.name) + "</b>" + (p.is_featured ? " ⭐" : "") + "</td><td>" + esc(p.categories ? p.categories.name : "-") + "</td><td>" + p.product_variants.length + " ukuran" + (pr.length ? " (" + rp(Math.min.apply(null, pr)) + " - " + rp(Math.max.apply(null, pr)) + ")" : "") + "</td><td>" + (p.is_active ? '<span class="badge">Aktif</span>' : '<span class="badge gray">Nonaktif</span>') + '</td><td><button class="btn sm" data-act="product" data-id="' + p.id + '">Edit</button></td></tr>'; }).join("") + "</tbody></table></div>";
  }
  A.addcat = async () => { const n = (prompt("Nama kategori baru:") || "").trim(); if (!n) return; ok(await sb.from("categories").insert({ name: n })); toast("Kategori ditambahkan."); };
  A.product = (el) => productModal(el.dataset.id);
  async function productModal(id) {
    const cats = ok(await sb.from("categories").select("*").order("sort_order"));
    let p = { name: "", description: "", image_url: "", is_active: true, is_featured: false, category_id: cats[0] && cats[0].id }, vars = [];
    if (id) { p = ok(await sb.from("products").select("*,product_variants(*)").eq("id", id).single()); vars = (p.product_variants || []).sort((a, b) => (a.size_ml || 0) - (b.size_ml || 0)); }
    openModal(mhead(id ? "Edit produk" : "Produk baru") +
      '<form data-form="product" data-id="' + (id || "") + '"><label>Nama produk<input name="name" required value="' + esc(p.name) + '"></label>' +
      '<label>Kategori<select name="category_id">' + cats.map((c) => '<option value="' + c.id + '"' + (c.id === p.category_id ? " selected" : "") + ">" + esc(c.name) + "</option>").join("") + "</select></label>" +
      '<label>Deskripsi<textarea name="description" rows="3">' + esc(p.description || "") + "</textarea></label>" +
      '<label>Foto produk<input type="file" class="upl" accept="image/*" data-target="image_url" data-folder="produk"></label><input type="hidden" name="image_url" value="' + esc(p.image_url || "") + '"><img class="thumb" data-prev="image_url" ' + (p.image_url ? 'src="' + esc(p.image_url) + '"' : "hidden") + ' alt="">' +
      '<div class="row"><label><input type="checkbox" name="is_active"' + (p.is_active ? " checked" : "") + "> Aktif (tampil di toko)</label><label><input type=\"checkbox\" name=\"is_featured\"" + (p.is_featured ? " checked" : "") + "> Produk unggulan</label></div>" +
      '<div class="row" style="margin-top:.6rem"><button class="btn" type="submit">Simpan</button>' + (id ? '<button type="button" class="btn red" data-act="delproduct" data-id="' + id + '">Hapus</button>' : "") + "</div></form>" +
      (id ? "<h3 style='margin-top:1.2rem'>Ukuran &amp; harga</h3><p class=\"muted small\">Ukuran | ml | harga | batas stok minimum. Tekan Simpan di tiap baris.</p>" +
        vars.map((v) => '<div class="vrow" data-vid="' + v.id + '"><input name="size_label" value="' + esc(v.size_label) + '"><input name="size_ml" type="number" placeholder="ml" value="' + (v.size_ml || "") + '"><input name="price" type="number" min="0" value="' + num(v.price) + '"><input name="min_stock" type="number" min="0" placeholder="min" value="' + (v.min_stock == null ? "" : v.min_stock) + '"><label style="margin:0"><input type="checkbox" name="is_active"' + (v.is_active ? " checked" : "") + '> aktif</label><button class="btn sm" data-act="savevar">Simpan</button><button class="btn red sm" data-act="delvar">Hapus</button></div>').join("") +
        '<div class="vrow" data-new="1" data-pid="' + id + '"><input name="size_label" placeholder="Ukuran baru, mis. 250 ml"><input name="size_ml" type="number" placeholder="ml"><input name="price" type="number" min="0" placeholder="Harga"><input name="min_stock" type="number" min="0" placeholder="min"><span></span><button class="btn ghost sm" data-act="addvar">+ Tambah</button><span></span></div>' : '<p class="muted small">Setelah disimpan, Anda bisa menambahkan ukuran dan harga.</p>'), true);
  }
  F.product = async (form) => {
    const f = new FormData(form), id = form.dataset.id;
    const row = { name: f.get("name").trim(), category_id: Number(f.get("category_id")) || null, description: f.get("description") || null, image_url: f.get("image_url") || null, is_active: f.has("is_active"), is_featured: f.has("is_featured") };
    if (id) { ok(await sb.from("products").update(row).eq("id", id)); toast("Produk disimpan."); closeModal(); refresh(); }
    else { const n = ok(await sb.from("products").insert(row).select().single()); toast("Produk dibuat. Tambahkan ukuran & harga."); refresh(); await productModal(n.id); }
  };
  A.delproduct = async (el) => {
    if (!confirm("Hapus produk ini? Jika sudah pernah dipesan, sebaiknya cukup dinonaktifkan.")) return;
    const r = await sb.from("products").delete().eq("id", el.dataset.id);
    if (r.error) throw new Error("Tidak bisa dihapus karena sudah ada riwayat pesanan. Nonaktifkan saja produknya.");
    closeModal(); toast("Produk dihapus."); refresh();
  };
  const readVar = (row) => { const g = (n) => row.querySelector('[name="' + n + '"]'); return { size_label: g("size_label").value.trim(), size_ml: g("size_ml").value === "" ? null : Number(g("size_ml").value), price: num(g("price").value), min_stock: g("min_stock").value === "" ? null : Number(g("min_stock").value), is_active: g("is_active") ? g("is_active").checked : true }; };
  A.savevar = async (el) => { const row = el.closest(".vrow"); const v = readVar(row); if (!v.size_label) throw new Error("Nama ukuran wajib diisi."); ok(await sb.from("product_variants").update(v).eq("id", row.dataset.vid)); toast("Ukuran disimpan."); };
  A.delvar = async (el) => {
    if (!confirm("Hapus ukuran ini?")) return; const row = el.closest(".vrow");
    const r = await sb.from("product_variants").delete().eq("id", row.dataset.vid);
    if (r.error) throw new Error("Tidak bisa dihapus karena sudah ada riwayat pesanan. Hilangkan centang aktif saja.");
    row.remove(); toast("Ukuran dihapus.");
  };
  A.addvar = async (el) => { const row = el.closest(".vrow"), v = readVar(row); if (!v.size_label) throw new Error("Isi nama ukuran."); v.product_id = Number(row.dataset.pid); ok(await sb.from("product_variants").insert(v)); toast("Ukuran ditambahkan."); await productModal(row.dataset.pid); };

  // =====================================================================
  // STOK
  // =====================================================================
  async function pStock() {
    const tabs = '<div class="tabs"><button class="tab' + (S.stockTab === "stok" ? " on" : "") + '" data-act="stocktab" data-t="stok">Stok saat ini</button><button class="tab' + (S.stockTab === "riwayat" ? " on" : "") + '" data-act="stocktab" data-t="riwayat">Riwayat stok</button></div>';
    if (S.stockTab === "riwayat") {
      const rows = ok(await sb.from("stock_movements").select("*,product_variants(size_label,products(name))").order("created_at", { ascending: false }).limit(150));
      $("content").innerHTML = tabs + '<div class="panel tw"><table><thead><tr><th>Waktu</th><th>Produk</th><th class="right">Perubahan</th><th class="right">Stok akhir</th><th>Jenis</th><th>Alasan</th></tr></thead><tbody>' +
        (rows.length ? rows.map((m) => "<tr><td>" + fdt(m.created_at) + "</td><td>" + esc(m.product_variants ? m.product_variants.products.name + " " + m.product_variants.size_label : "-") + '</td><td class="right"><b>' + (m.change > 0 ? "+" : "") + m.change + '</b></td><td class="right">' + m.balance_after + "</td><td>" + esc(m.type) + '</td><td class="w">' + esc(m.reason || "") + "</td></tr>").join("") : '<tr><td colspan="6" class="muted">Belum ada riwayat.</td></tr>') + "</tbody></table></div>";
      return;
    }
    const vars = ok(await sb.from("product_variants").select("id,size_label,size_ml,stock,min_stock,is_active,products(name,sort_order)"));
    vars.sort((a, b) => a.products.sort_order - b.products.sort_order || (a.size_ml || 0) - (b.size_ml || 0));
    const lowN = vars.filter((v) => v.stock <= minOf(v)).length;
    const list = S.stockLow ? vars.filter((v) => v.stock <= minOf(v)) : vars;
    $("content").innerHTML = tabs + (lowN ? '<div class="alert">⚠️ ' + lowN + " varian menipis atau habis.</div>" : "") + '<div class="bar"><label style="color:var(--ink)"><input type="checkbox" id="lowonly"' + (S.stockLow ? " checked" : "") + "> Hanya yang menipis/habis</label></div>" +
      '<div class="panel tw"><table><thead><tr><th>Produk</th><th>Ukuran</th><th class="right">Stok</th><th class="right">Min.</th><th>Status</th><th></th></tr></thead><tbody>' +
      list.map((v) => "<tr><td>" + esc(v.products.name) + (v.is_active ? "" : ' <span class="badge gray">nonaktif</span>') + "</td><td>" + esc(v.size_label) + '</td><td class="right"><b>' + v.stock + '</b></td><td class="right">' + minOf(v) + "</td><td>" + (v.stock <= 0 ? '<span class="badge red">Habis</span>' : v.stock <= minOf(v) ? '<span class="badge warn">Menipis</span>' : '<span class="badge">Aman</span>') + '</td><td><button class="btn sm" data-act="adjust" data-id="' + v.id + '" data-n="' + esc(v.products.name + " " + v.size_label) + '" data-s="' + v.stock + '">Ubah stok</button></td></tr>').join("") + "</tbody></table></div>";
  }
  A.stocktab = (el) => { S.stockTab = el.dataset.t; refresh(); };
  A.adjust = (el) => openModal(mhead("Ubah stok") + "<p><b>" + esc(el.dataset.n) + "</b><br>Stok saat ini: <b>" + el.dataset.s + '</b></p><form data-form="adjust" data-id="' + el.dataset.id + '"><label>Jenis perubahan<select name="mode"><option value="add">Tambah stok (masuk)</option><option value="sub">Kurangi stok (keluar)</option><option value="set">Atur jumlah stok (koreksi)</option></select></label><label>Jumlah<input name="qty" type="number" min="0" required></label><label>Alasan<input name="reason" required placeholder="mis. produksi baru, rusak, hasil stok opname"></label><button class="btn block" type="submit">Simpan</button></form>');
  F.adjust = async (form) => {
    const f = new FormData(form), id = form.dataset.id, q = parseInt(f.get("qty"), 10), mode = f.get("mode");
    const cur = ok(await sb.from("product_variants").select("stock").eq("id", id).single()).stock;
    const next = mode === "add" ? cur + q : mode === "sub" ? cur - q : q;
    if (next < 0) throw new Error("Stok tidak boleh kurang dari 0.");
    ok(await sb.from("product_variants").update({ stock: next }).eq("id", id));
    ok(await sb.from("stock_movements").insert({ variant_id: Number(id), change: next - cur, balance_after: next, type: mode === "add" ? "masuk" : mode === "sub" ? "keluar" : "koreksi", reason: f.get("reason") }));
    toast("Stok diperbarui."); closeModal(); refresh();
  };

  // =====================================================================
  // BAHAN BAKU, PEMBELIAN, RESEP & HPP
  // =====================================================================
  async function pMaterials() {
    const t = S.matTab, tabBtn = (k, l) => '<button class="tab' + (t === k ? " on" : "") + '" data-act="mattab" data-t="' + k + '">' + l + "</button>";
    const tabs = '<div class="tabs">' + tabBtn("bahan", "Daftar bahan") + tabBtn("beli", "Pembelian bahan") + tabBtn("margin", "Resep, HPP & margin") + "</div>";
    const mats = ok(await sb.from("materials").select("*").order("name"));
    if (t === "bahan") {
      $("content").innerHTML = tabs + '<div class="panel"><h3>Tambah bahan baku</h3><form data-form="material" class="bar"><label>Nama<input name="name" required placeholder="mis. Kurma Sukari"></label><label>Satuan<input name="unit" required placeholder="gram / ml / pcs"></label><label>Stok minimum<input name="min_stock" type="number" min="0" step="any" value="0"></label><button class="btn" type="submit">Tambah</button></form></div>' +
        '<div class="panel tw"><table><thead><tr><th>Bahan</th><th>Satuan</th><th class="right">Stok</th><th class="right">Harga rata-rata/satuan</th><th></th></tr></thead><tbody>' +
        (mats.length ? mats.map((m) => "<tr><td>" + esc(m.name) + "</td><td>" + esc(m.unit) + '</td><td class="right">' + num(m.current_stock).toLocaleString("id-ID") + (num(m.current_stock) <= num(m.min_stock) ? ' <span class="badge warn">menipis</span>' : "") + '</td><td class="right">' + rp(m.avg_cost) + '</td><td><button class="btn red sm" data-act="delmat" data-id="' + m.id + '">Hapus</button></td></tr>').join("") : '<tr><td colspan="5" class="muted">Belum ada bahan. Tambahkan bahan baku Anda di atas.</td></tr>') + "</tbody></table></div>";
    } else if (t === "beli") {
      const buys = ok(await sb.from("material_purchases").select("*,materials(name,unit)").order("purchase_date", { ascending: false }).order("id", { ascending: false }).limit(60));
      $("content").innerHTML = tabs + '<div class="panel"><h3>Catat pembelian bahan baku</h3>' + (mats.length ? '<form data-form="purchase"><div class="two"><label>Bahan<select name="material_id">' + mats.map((m) => '<option value="' + m.id + '">' + esc(m.name) + " (" + esc(m.unit) + ")</option>").join("") + '</select></label><label>Tanggal<input type="date" name="purchase_date" value="' + iso(new Date()) + '" required></label></div><div class="three"><label>Jumlah dibeli<input name="qty" type="number" step="any" min="0.001" required></label><label>Total harga (Rp)<input name="total_price" type="number" min="0" required></label><label>Supplier (opsional)<input name="supplier"></label></div><button class="btn" type="submit" style="margin-top:.6rem">Simpan pembelian</button></form><p class="muted small">Stok bahan bertambah, harga rata-rata dihitung ulang otomatis, dan tercatat sebagai pengeluaran kas.</p>' : '<p class="muted">Tambahkan bahan baku dulu di tab "Daftar bahan".</p>') + "</div>" +
        '<div class="panel tw"><table><thead><tr><th>Tanggal</th><th>Bahan</th><th class="right">Jumlah</th><th class="right">Total</th><th class="right">Harga/satuan</th><th>Supplier</th></tr></thead><tbody>' +
        (buys.length ? buys.map((b) => "<tr><td>" + fd(b.purchase_date) + "</td><td>" + esc(b.materials.name) + '</td><td class="right">' + num(b.qty).toLocaleString("id-ID") + " " + esc(b.materials.unit) + '</td><td class="right">' + rp(b.total_price) + '</td><td class="right">' + rp(b.unit_cost) + "</td><td>" + esc(b.supplier || "") + "</td></tr>").join("") : '<tr><td colspan="6" class="muted">Belum ada pembelian.</td></tr>') + "</tbody></table></div>";
    } else {
      const m = ok(await sb.from("v_variant_margin").select("*").order("product_name").order("price"));
      $("content").innerHTML = tabs + '<p class="muted">HPP dihitung dari resep × harga rata-rata bahan. Jika resep belum diisi, dipakai HPP manual. Klik Atur untuk mengisi resep.</p><div class="panel tw"><table><thead><tr><th>Produk</th><th>Ukuran</th><th class="right">Harga jual</th><th class="right">HPP</th><th class="right">Laba/unit</th><th class="right">Margin</th><th>Sumber</th><th></th></tr></thead><tbody>' +
        m.map((r) => "<tr><td>" + esc(r.product_name) + "</td><td>" + esc(r.size_label) + '</td><td class="right">' + rp(r.price) + '</td><td class="right">' + rp(r.hpp) + '</td><td class="right">' + rp(r.laba_per_unit) + '</td><td class="right"><span class="badge ' + (num(r.margin_persen) < 20 ? "warn" : "") + '">' + (r.margin_persen == null ? "-" : r.margin_persen + "%") + "</span></td><td>" + (r.dari_resep ? "Resep" : "Manual") + '</td><td><button class="btn sm" data-act="recipe" data-id="' + r.variant_id + '">Atur</button></td></tr>').join("") + "</tbody></table></div>";
    }
  }
  A.mattab = (el) => { S.matTab = el.dataset.t; refresh(); };
  F.material = async (form) => { const f = new FormData(form); ok(await sb.from("materials").insert({ name: f.get("name").trim(), unit: f.get("unit").trim(), min_stock: num(f.get("min_stock")) })); toast("Bahan ditambahkan."); refresh(); };
  A.delmat = async (el) => { if (!confirm("Hapus bahan ini?")) return; const r = await sb.from("materials").delete().eq("id", el.dataset.id); if (r.error) throw new Error("Tidak bisa dihapus karena sudah dipakai di pembelian atau resep."); refresh(); };
  F.purchase = async (form) => {
    const f = new FormData(form);
    ok(await sb.from("material_purchases").insert({ material_id: Number(f.get("material_id")), purchase_date: f.get("purchase_date"), qty: num(f.get("qty")), total_price: num(f.get("total_price")), supplier: f.get("supplier") || null }));
    toast("Pembelian dicatat. Stok & HPP diperbarui."); refresh();
  };
  A.recipe = async (el) => {
    const id = el.dataset.id;
    const [v, mats, rec] = await Promise.all([
      sb.from("product_variants").select("id,size_label,price,hpp_manual,extra_cost,products(name)").eq("id", id).single(),
      sb.from("materials").select("*").order("name"),
      sb.from("recipes").select("id,qty_per_unit,materials(name,unit,avg_cost)").eq("variant_id", id),
    ]).then((r) => r.map(ok));
    const bahan = rec.reduce((s, r) => s + num(r.qty_per_unit) * num(r.materials.avg_cost), 0);
    openModal(mhead(esc(v.products.name) + " " + esc(v.size_label)) + "<p>Harga jual: <b>" + rp(v.price) + "</b> · Biaya bahan dari resep: <b>" + rp(bahan) + "</b></p><h3>Resep (untuk 1 unit)</h3>" +
      (rec.length ? '<ul class="item-list">' + rec.map((r) => "<li><span>" + esc(r.materials.name) + ": " + num(r.qty_per_unit).toLocaleString("id-ID") + " " + esc(r.materials.unit) + " <small class='muted'>(" + rp(num(r.qty_per_unit) * num(r.materials.avg_cost)) + ')</small></span><button class="btn red sm" data-act="delrec" data-id="' + r.id + '" data-v="' + id + '">Hapus</button></li>').join("") + "</ul>" : '<p class="muted">Belum ada resep.</p>') +
      (mats.length ? '<form data-form="recipe" data-v="' + id + '" class="bar" style="margin-top:.6rem"><label>Bahan<select name="material_id">' + mats.map((m) => '<option value="' + m.id + '">' + esc(m.name) + " (" + esc(m.unit) + ")</option>").join("") + '</select></label><label>Jumlah per unit<input name="qty" type="number" step="any" min="0.0001" required></label><button class="btn" type="submit">+ Tambah</button></form>' : '<p class="muted">Tambahkan bahan baku dulu.</p>') +
      '<form data-form="hppextra" data-v="' + id + '"><h3 style="margin-top:1rem">Biaya lain & HPP manual</h3><div class="two"><label>Biaya tambahan/unit (botol, label, tenaga)<input name="extra_cost" type="number" min="0" value="' + num(v.extra_cost) + '"></label><label>HPP manual (dipakai jika resep kosong)<input name="hpp_manual" type="number" min="0" value="' + num(v.hpp_manual) + '"></label></div><button class="btn" type="submit" style="margin-top:.6rem">Simpan</button></form>', true);
  };
  F.recipe = async (form) => { const f = new FormData(form); const r = await sb.from("recipes").upsert({ variant_id: Number(form.dataset.v), material_id: Number(f.get("material_id")), qty_per_unit: num(f.get("qty")) }, { onConflict: "variant_id,material_id" }); if (r.error) throw r.error; toast("Resep disimpan."); await A.recipe({ dataset: { id: form.dataset.v } }); };
  A.delrec = async (el) => { ok(await sb.from("recipes").delete().eq("id", el.dataset.id)); await A.recipe({ dataset: { id: el.dataset.v } }); };
  F.hppextra = async (form) => { const f = new FormData(form); ok(await sb.from("product_variants").update({ extra_cost: num(f.get("extra_cost")), hpp_manual: num(f.get("hpp_manual")) }).eq("id", form.dataset.v)); toast("HPP disimpan."); closeModal(); refresh(); };

  // =====================================================================
  // LAPORAN PENJUALAN
  // =====================================================================
  async function paidOrdersInRange() {
    const r = S.range || (S.range = defaultRange());
    return ok(await sb.from("orders").select("id,order_no,status,payment_status,subtotal,discount,created_at,order_items(product_name,size_label,qty,unit_price,line_total,hpp_snapshot)").eq("payment_status", "lunas").neq("status", "dibatalkan").gte("created_at", rangeStart(r.from)).lt("created_at", rangeEnd(r.to)).order("created_at").limit(5000));
  }
  const groupKey = (g, d) => (g === "harian" ? iso(d) : g === "mingguan" ? weekStart(d) : g === "bulanan" ? iso(d).slice(0, 7) : String(new Date(d).getFullYear()));
  const keyLabel = (g, k) => (g === "harian" ? fd(k) : g === "mingguan" ? "Minggu " + fd(k) : g === "bulanan" ? new Date(k + "-01").toLocaleDateString("id-ID", { month: "long", year: "numeric" }) : k);
  async function pSales() {
    const orders = await paidOrdersInRange();
    const per = {}, byP = {}, bySize = {};
    let qty = 0, rev = 0;
    orders.forEach((o) => {
      const k = groupKey(S.group, o.created_at); per[k] = per[k] || { n: 0, q: 0, v: 0 }; per[k].n++; per[k].v += revenue(o);
      rev += revenue(o);
      o.order_items.forEach((i) => {
        qty += i.qty; per[k].q += i.qty;
        byP[i.product_name] = byP[i.product_name] || { q: 0, v: 0 }; byP[i.product_name].q += i.qty; byP[i.product_name].v += num(i.line_total);
        const sk = i.product_name + " — " + i.size_label; bySize[sk] = bySize[sk] || { q: 0, v: 0 }; bySize[sk].q += i.qty; bySize[sk].v += num(i.line_total);
      });
    });
    const sorted = (m) => Object.entries(m).sort((a, b) => b[1].q - a[1].q);
    const tbl = (rows) => '<div class="tw"><table><thead><tr><th>Nama</th><th class="right">Terjual</th><th class="right">Penjualan</th></tr></thead><tbody>' + (rows.length ? rows.map((r) => "<tr><td>" + esc(r[0]) + '</td><td class="right">' + r[1].q + '</td><td class="right">' + rp(r[1].v) + "</td></tr>").join("") : '<tr><td colspan="3" class="muted">Tidak ada data.</td></tr>') + "</tbody></table></div>";
    const perRows = Object.keys(per).sort();
    $("content").innerHTML = rangeBar() + '<div class="bar"><label>Kelompokkan<select id="grpsel">' + ["harian", "mingguan", "bulanan", "tahunan"].map((g) => '<option value="' + g + '"' + (S.group === g ? " selected" : "") + ">" + g[0].toUpperCase() + g.slice(1) + "</option>").join("") + '</select></label><button class="btn ghost sm" data-act="exportsales">Export Excel (CSV)</button><button class="btn ghost sm" data-act="print">Cetak / PDF</button></div><div id="printArea">' +
      '<div class="cards"><div class="stat"><small>Total penjualan</small><b>' + rp(rev) + '</b></div><div class="stat"><small>Pesanan lunas</small><b>' + orders.length + '</b></div><div class="stat"><small>Produk terjual</small><b>' + qty + "</b></div><div class=\"stat\"><small>Terlaris</small><b>" + esc(sorted(byP)[0] ? sorted(byP)[0][0] : "-") + "</b></div></div>" +
      '<div class="panel"><h3>Penjualan ' + S.group + '</h3><div class="tw"><table><thead><tr><th>Periode</th><th class="right">Pesanan</th><th class="right">Produk terjual</th><th class="right">Penjualan</th></tr></thead><tbody>' + (perRows.length ? perRows.map((k) => "<tr><td>" + esc(keyLabel(S.group, k)) + '</td><td class="right">' + per[k].n + '</td><td class="right">' + per[k].q + '</td><td class="right">' + rp(per[k].v) + "</td></tr>").join("") : '<tr><td colspan="4" class="muted">Tidak ada penjualan pada periode ini.</td></tr>') + "</tbody></table></div></div>" +
      '<div class="two"><div class="panel"><h3>Per produk</h3>' + tbl(sorted(byP)) + '</div><div class="panel"><h3>Per ukuran kemasan</h3>' + tbl(sorted(bySize)) + "</div></div></div>";
    S._sales = { per, perRows, byP, bySize };
  }
  A.exportsales = () => {
    const d = S._sales; if (!d) return;
    const rows = [["Laporan Penjualan", S.range.from + " s/d " + S.range.to], [], ["Periode (" + S.group + ")", "Pesanan", "Produk terjual", "Penjualan"]];
    d.perRows.forEach((k) => rows.push([keyLabel(S.group, k), d.per[k].n, d.per[k].q, d.per[k].v]));
    rows.push([], ["Produk", "Terjual", "Penjualan"]); Object.entries(d.byP).forEach((e) => rows.push([e[0], e[1].q, e[1].v]));
    rows.push([], ["Produk — Ukuran", "Terjual", "Penjualan"]); Object.entries(d.bySize).forEach((e) => rows.push([e[0], e[1].q, e[1].v]));
    download("laporan-penjualan-" + S.range.from + "_" + S.range.to + ".csv", rows);
  };

  // =====================================================================
  // LAPORAN KEUANGAN
  // =====================================================================
  async function pFinance() {
    const r = S.range || (S.range = defaultRange());
    const [k, ords] = await Promise.all([sb.rpc("laporan_keuangan", { p_from: r.from, p_to: r.to }).then(ok), paidOrdersInRange()]);
    if (!k) throw new Error("Akses ditolak.");
    const received = ords.reduce((s, o) => s + revenue(o), 0);
    const gross = num(k.omzet) - num(k.hpp), net = gross - num(k.pengeluaran_operasional);
    const margin = num(k.omzet) ? Math.round((net / num(k.omzet)) * 1000) / 10 : 0;
    const card = (l, v, c) => '<div class="stat ' + (c || "") + '"><small>' + l + "</small><b>" + v + "</b></div>";
    $("content").innerHTML = rangeBar() + '<div class="bar"><button class="btn ghost sm" data-act="exportfin">Export Excel (CSV)</button><button class="btn ghost sm" data-act="print">Cetak / PDF</button></div><div id="printArea"><h3>Periode ' + fd(r.from) + " – " + fd(r.to) + '</h3><div class="cards">' +
      card("Total omzet (pesanan lunas)", rp(k.omzet)) + card("HPP barang terjual", rp(k.hpp)) + card("Laba kotor", rp(gross), gross >= 0 ? "pos" : "neg") + card("Pengeluaran operasional", rp(k.pengeluaran_operasional)) + card("Laba bersih", rp(net), net >= 0 ? "pos" : "neg") + card("Margin bersih", margin + "%") +
      card("Pembayaran diterima", rp(received)) + card("Piutang (belum dibayar)", rp(k.piutang), num(k.piutang) ? "neg" : "") + card("Belanja bahan baku (kas keluar)", rp(k.pembelian_bahan_baku)) + "</div>" +
      '<div class="panel small muted">Laba kotor = omzet − HPP. Laba bersih = laba kotor − pengeluaran operasional. Omzet tidak sama dengan keuntungan. Belanja bahan baku tidak dikurangkan lagi karena sudah masuk ke HPP saat barang terjual. HPP memakai nilai saat pesanan dibuat, jadi laporan lama tidak berubah ketika harga bahan naik.</div></div>';
    S._fin = { k, received, gross, net };
  }
  A.exportfin = () => {
    const d = S._fin; if (!d) return;
    download("laporan-keuangan-" + S.range.from + "_" + S.range.to + ".csv", [["Laporan Keuangan", S.range.from + " s/d " + S.range.to], [], ["Total omzet", d.k.omzet], ["HPP", d.k.hpp], ["Laba kotor", d.gross], ["Pengeluaran operasional", d.k.pengeluaran_operasional], ["Laba bersih", d.net], ["Pembayaran diterima", d.received], ["Piutang", d.k.piutang], ["Belanja bahan baku (kas keluar)", d.k.pembelian_bahan_baku]]);
  };

  // =====================================================================
  // PENGELUARAN
  // =====================================================================
  async function pExpenses() {
    const r = S.range || (S.range = defaultRange());
    const rows = ok(await sb.from("expenses").select("*").gte("expense_date", r.from).lte("expense_date", r.to).order("expense_date", { ascending: false }).order("id", { ascending: false }));
    const total = rows.reduce((s, e) => s + num(e.amount), 0);
    $("content").innerHTML = '<div class="panel"><h3>Catat pengeluaran</h3><form data-form="expense"><div class="two"><label>Tanggal<input type="date" name="expense_date" value="' + iso(new Date()) + '" required></label><label>Kategori<select name="category"><option>Kemasan</option><option>Operasional</option><option>Ongkir Ditanggung Usaha</option><option>Lainnya</option></select></label></div><div class="two"><label>Keterangan<input name="description" required></label><label>Jumlah (Rp)<input name="amount" type="number" min="0" required></label></div><button class="btn" type="submit" style="margin-top:.6rem">Simpan</button></form><p class="muted small">Pembelian bahan baku dicatat lewat menu Bahan Baku &amp; HPP (otomatis masuk di sini). Jika biaya kemasan sudah ada di resep/HPP, jangan dicatat lagi di sini agar tidak terhitung dua kali.</p></div>' +
      rangeBar() + '<div class="panel tw"><table><thead><tr><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th class="right">Jumlah</th><th></th></tr></thead><tbody>' +
      (rows.length ? rows.map((e) => "<tr><td>" + fd(e.expense_date) + "</td><td>" + esc(e.category) + '</td><td class="w">' + esc(e.description || "") + '</td><td class="right">' + rp(e.amount) + "</td><td>" + (e.material_purchase_id ? '<span class="badge gray">otomatis</span>' : '<button class="btn red sm" data-act="delexp" data-id="' + e.id + '">Hapus</button>') + "</td></tr>").join("") + '<tr><td colspan="3"><b>Total</b></td><td class="right"><b>' + rp(total) + "</b></td><td></td></tr>" : '<tr><td colspan="5" class="muted">Tidak ada pengeluaran pada periode ini.</td></tr>') + "</tbody></table></div>";
  }
  F.expense = async (form) => { const f = new FormData(form); ok(await sb.from("expenses").insert({ expense_date: f.get("expense_date"), category: f.get("category"), description: f.get("description"), amount: num(f.get("amount")), counts_in_profit: true })); toast("Pengeluaran dicatat."); refresh(); };
  A.delexp = async (el) => { if (!confirm("Hapus pengeluaran ini?")) return; ok(await sb.from("expenses").delete().eq("id", el.dataset.id)); refresh(); };

  // =====================================================================
  // PENGATURAN
  // =====================================================================
  async function pSettings() {
    const s = S.settings = ok(await sb.from("settings").select("*").eq("id", 1).single());
    const inp = (n, l, t) => "<label>" + l + '<input name="' + n + '" ' + (t ? 'type="' + t + '" ' : "") + 'value="' + esc(s[n] == null ? "" : s[n]) + '"></label>';
    const img = (n, l) => "<label>" + l + '<input type="file" class="upl" accept="image/*" data-target="' + n + '" data-folder="brand"></label><input type="hidden" name="' + n + '" value="' + esc(s[n] || "") + '"><img class="thumb" data-prev="' + n + '" ' + (s[n] ? 'src="' + esc(s[n]) + '"' : "hidden") + ' alt="">';
    $("content").innerHTML = '<form class="panel" data-form="settings">' + inp("business_name", "Nama usaha") + img("logo_url", "Logo usaha") + img("banner_url", "Foto banner") +
      inp("whatsapp_owner", "Nomor WhatsApp owner (contoh: 6281234567890)") + '<label>Alamat usaha<textarea name="address" rows="2">' + esc(s.address || "") + "</textarea></label>" +
      '<label>Deskripsi usaha<textarea name="description" rows="3">' + esc(s.description || "") + "</textarea></label>" +
      '<label>Informasi rekening pembayaran<textarea name="bank_info" rows="3" placeholder="BCA 1234567890 a.n. Nama">' + esc(s.bank_info || "") + "</textarea></label>" +
      inp("payment_methods", "Metode pembayaran") + inp("default_min_stock", "Batas minimum stok (default)", "number") + inp("contact_info", "Informasi kontak") + inp("instagram", "Instagram") + inp("tiktok", "TikTok") +
      '<button class="btn block" type="submit">Simpan pengaturan</button></form>' +
      '<form class="panel" data-form="password"><h3>Ganti password</h3><label>Password baru (min. 8 karakter)<input type="password" name="pw" minlength="8" required autocomplete="new-password"></label><button class="btn" type="submit" style="margin-top:.6rem">Ganti password</button></form>';
  }
  F.settings = async (form) => {
    const f = new FormData(form), row = {};
    ["business_name", "logo_url", "banner_url", "whatsapp_owner", "address", "description", "bank_info", "payment_methods", "contact_info", "instagram", "tiktok"].forEach((k) => { row[k] = (f.get(k) || "").trim() || null; });
    row.whatsapp_owner = row.whatsapp_owner ? waDigits(row.whatsapp_owner) : null;
    row.default_min_stock = parseInt(f.get("default_min_stock"), 10) || 0;
    ok(await sb.from("settings").update(row).eq("id", 1));
    toast("Pengaturan disimpan."); $("sideBrand").textContent = row.business_name || "Owner"; refresh();
  };
  F.password = async (form) => { const r = await sb.auth.updateUser({ password: new FormData(form).get("pw") }); if (r.error) throw r.error; form.reset(); toast("Password diganti."); };

  start();
})();
