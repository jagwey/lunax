/* Trang Cài đặt linh vật phải VẼ RA ĐƯỢC, không chỉ "trông có vẻ đúng" (0.59.37).

       node tests/js/test_pet_trang_cai_dat.js

   Lỗi thật, chủ dự án gửi ảnh 18/09: mở Cài đặt > Linh vật thì chỉ thấy tiêu đề và một đường
   kẻ, bên dưới TRỐNG TRƠN. Không hộp lỗi, không dòng đỏ, không gì cả.

   Nguyên nhân: bản 0.59.36 đặt `nhanMat` ở scope của renderPetCard nhưng để nó đọc `mats`,
   biến chỉ được khai bên trong `ve()`. Mỗi lần vẽ là một ReferenceError ném ra giữa lúc dựng
   chuỗi template, nên `host.innerHTML = ...` không bao giờ chạy tới. Trang rỗng.

   VÌ SAO KHÔNG TEST NÀO BẮT ĐƯỢC. Phép thử của 0.59.36 soi MÃ NGUỒN bằng regex: nó hỏi "trong
   console.js có dòng nhanMat tra theo khoá không". Có. Xanh. Trong khi tính năng chết hẳn.
   Soi chữ không thay được việc CHẠY: một biến ngoài tầm với đọc lên vẫn y hệt một biến đúng.

   Nên test này NẠP THẬT pet.js, BÓC THẬT hàm renderPetCard ra khỏi console.js, chạy nó với
   một cái DOM giả, rồi soi chuỗi HTML nó trả về. Bóc bằng cách đếm ngoặc nên nó bám theo mã
   nguồn thật; hàm đổi tên hay biến mất thì test này đỏ, và đỏ như vậy là ĐÚNG. */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const fails = [];
function check(name, cond, extra) {
  console.log((cond ? "ok   " : "FAIL ") + name + (cond || extra === undefined ? "" : "  [" + extra + "]"));
  if (!cond) fails.push(name);
}

// ---- DOM giả, vừa đủ cho một lần vẽ ----
function nut() {
  const o = {
    _html: "", disabled: false, textContent: "", dataset: {}, classList: { add() {}, remove() {}, contains: () => false },
    style: { setProperty() {} }, setAttribute() {}, addEventListener() {}, appendChild() {},
    querySelector: () => nut(), querySelectorAll: () => [],
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); },
  };
  return o;
}

function napPet() {
  const el = () => nut();
  const win = {
    ReiPet: null, matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, innerWidth: 1280, innerHeight: 800,
  };
  const doc = {
    documentElement: { dataset: { reiTheme: "dark" }, getAttribute: () => "dark", classList: { contains: () => false } },
    addEventListener() {}, querySelectorAll: () => [], querySelector: () => el(),
    getElementById: () => el(), createElement: () => el(), createElementNS: () => el(), body: el(),
  };
  new Function("window", "document", "localStorage", "navigator", "matchMedia",
    "requestAnimationFrame", "cancelAnimationFrame", "getComputedStyle",
    fs.readFileSync(path.join(ROOT, "dashboard", "pet.js"), "utf8"))(
    win, doc, { getItem: () => null, setItem() {} }, { userAgent: "node" }, win.matchMedia,
    () => 0, () => {}, () => ({ getPropertyValue: () => "" }));
  return win;
}

// ---- Bóc renderPetCard ra khỏi console.js bằng cách đếm ngoặc ----
function bocHam(src, khai) {
  const i = src.indexOf(khai);
  if (i < 0) return null;
  let d = 0, j = src.indexOf("{", i);
  const dau = j;
  for (; j < src.length; j++) {
    if (src[j] === "{") d++;
    else if (src[j] === "}" && !--d) break;
  }
  return src.slice(dau + 1, j);
}

const consoleSrc = fs.readFileSync(path.join(ROOT, "dashboard", "console.js"), "utf8");
const than = bocHam(consoleSrc, "function renderPetCard(host, tuMayChu) {");
check("bóc được hàm renderPetCard khỏi console.js", !!than && than.length > 2000,
  than ? than.length + " ký tự" : "không thấy");

const vi = JSON.parse(fs.readFileSync(path.join(ROOT, "dashboard", "i18n", "vi.json"), "utf8"));
const t = (k) => (typeof vi[k] === "string" ? vi[k] : "!!THIEU:" + k + "!!");
const win = napPet();
// Bộ chỉnh diện mạo nằm trong pet.js (0.64.39) và dịch qua window.t: cho nó dùng CÙNG từ
// điển giả, để nhãn thiếu trong pet.js cũng lộ ra như nhãn thiếu trong console.js.
win.t = t;
const P = win.ReiPet;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const host = nut();
let noRender = null;
try {
  new Function("host", "tuMayChu", "window", "t", "esc", "SAVE_ICON", "Icons", than)(
    host, null, win, t, esc, "<svg/>", { warn: () => "" });
} catch (e) {
  noRender = e;
}
check("VẼ ĐƯỢC, không ném lỗi giữa chừng", noRender === null,
  noRender && noRender.constructor.name + ": " + noRender.message);

const html = host.innerHTML;
check("trang KHÔNG rỗng (đúng cái ảnh báo lỗi 18/09)", html.length > 1000, html.length + " ký tự");

// ---- Kaedehara Kazuha Maskot Ayarları: eski yıldız şekil/renk/göz ayarları gizlenir, Kazuha kontrolleri çizilir ----
for (const [ten, dau] of [
  ["Kazuha kahraman kartı", "pet-kazuha-hero"],
  ["özel resim yükle", "data-pet-upload"],
  ["boyut kaydırıcısı", 'type="range" class="pet-range" data-pet-size '],
  ["ekran konumu (sol/sağ)", "data-pet-side="],
  ["Kazuha animasyon çipleri", "data-pet-play="],
]) check("có kontrol " + ten, html.includes(dau));

for (const [ten, dau] of [
  ["yıldız şekli", "data-pet-shape="],
  ["renk paleti", "data-pet-palette="],
  ["göz rengi", "data-pet-eye="],
  ["göz boyutu", "data-pet-eye-size"],
]) check("Kazuha modunda eski " + ten + " gizli", !html.includes(dau));

check("không nhãn nào thiếu bản dịch", !html.includes("!!THIEU:"),
  (html.match(/!!THIEU:[^!]+!!/g) || []).slice(0, 4).join(", "));

// ---- Partner avatarları (agent-avatar.js) halen şekil/palet/göz düzenleyicisini kullanabilir ----
const avatarHtml = P.editorHtml({}, {});
check("asistan avatar düzenleyicisi tüm renkleri çizer", (avatarHtml.match(/data-pet-palette=/g) || []).length === Object.keys(P.palettes()).length);
check("asistan avatar düzenleyicisi tüm göz renklerini çizer", (avatarHtml.match(/data-pet-eye=/g) || []).length === Object.keys(P.eyeColors()).length);
const tenMat = Object.keys(P.eyeColors()).map(k => vi["pet.eye." + k]);
const thieuTen = tenMat.filter(n => !avatarHtml.includes(`title="${n}"`));
check("asistan avatar göz adları doğru", thieuTen.length === 0 && new Set(tenMat).size === tenMat.length);

console.log(fails.length ? "\nFAIL: " + fails.join(", ") : "\nTat ca OK");
process.exit(fails.length ? 1 : 0);
