// Tài khoản + dữ liệu người chơi lưu trên MongoDB Atlas
const crypto = require('crypto');

let users = null;

// chống gian lận coin (giá phải khớp với SKINS trong public/index.html)
const PRICES = { gold: 150, snow: 250, shadow: 400, inferno: 700, legend: 1500,
  cap: 100, flower: 120, bow: 150, shades: 180, tophat: 200, horns: 250, crown: 300, cape: 350, halo: 500, stars: 800 };
const EARN_PER_MIN = 150;   // coin tối đa hồi lại mỗi phút
const EARN_MAX = 600;       // coin tối đa được cộng dồn một lần
const IMPORT_MAX = 3000;    // coin tối đa khi chuyển tài khoản cũ lên

const price = item => {
  const [ch, skin, extra] = String(item).split(':');
  return /^\w{1,20}$/.test(ch) && !extra && Object.prototype.hasOwnProperty.call(PRICES, skin) ? PRICES[skin] : 0;
};
// chỉ cho mặc trang phục đã sở hữu
const equip = (eq, owned) => Object.fromEntries(Object.entries(eq || {}).filter(([ch, k]) => owned.includes(ch + ':' + k)));

// server quyết định coin và trang phục, không tin hẳn số trình duyệt gửi lên
function judge(u, incoming) {
  const d = cleanData(incoming), old = u.data, now = Date.now();
  const budget = Math.min(EARN_MAX, (u.budget ?? EARN_MAX) + (now - (u.budgetAt || now)) / 60000 * EARN_PER_MIN);
  const owned = [...old.owned];
  let cost = 0;
  for (const item of d.owned) {
    const p = price(item);
    if (p && !owned.includes(item) && old.coins + budget >= cost + p) { owned.push(item); cost += p; }
  }
  const base = old.coins - cost;
  const coins = Math.max(0, Math.min(d.coins, Math.floor(base + budget)));
  return {
    data: { ...d, coins, owned, eq: equip(d.eq, owned) },
    budget: budget - Math.max(0, coins - base),
    budgetAt: now,
  };
}

async function connect() {
  const uri = process.env.MONGODB_URI;
  if (!uri) return console.warn('Chưa có MONGODB_URI: tắt chức năng tài khoản.');
  try {
    const { MongoClient } = require('mongodb');
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    const col = client.db(process.env.MONGODB_DB || 'pixelclash').collection('users');
    await col.createIndex({ key: 1 }, { unique: true });
    users = col;
    console.log('Đã kết nối MongoDB Atlas');
  } catch (e) {
    console.error('Lỗi kết nối MongoDB:', e.message);
    setTimeout(connect, 15000);
  }
}

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const hashPin = (pin, salt) => crypto.scryptSync(pin, salt, 32).toString('hex');

// chỉ giữ dữ liệu JSON thường, bỏ khóa nguy hiểm với MongoDB
function clean(v, depth = 0) {
  if (depth > 6) return null;
  if (Array.isArray(v)) return v.slice(0, 500).map(x => clean(x, depth + 1));
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).slice(0, 200))
      if (!k.startsWith('$') && !k.includes('.') && k !== '__proto__') o[k] = clean(v[k], depth + 1);
    return o;
  }
  return ['string', 'number', 'boolean'].includes(typeof v) ? v : null;
}
function cleanData(d) {
  d = d && typeof d === 'object' ? d : {};
  return {
    coins: Math.max(0, Math.min(1e7, Math.floor(Number(d.coins) || 0))),
    owned: Array.isArray(d.owned) ? d.owned.filter(x => typeof x === 'string').slice(0, 500) : [],
    eq: clean(d.eq || {}),
    day: String(d.day || '').slice(0, 40),
    stats: d.stats ? clean(d.stats) : null,
  };
}

// chống dò PIN: sai 5 lần thì khóa tên đó 10 phút (theo từng IP)
const fails = new Map();
function locked(k) {
  const f = fails.get(k);
  if (f && Date.now() > f.until) { fails.delete(k); return false; }
  return !!f && f.n >= 5;
}
function addFail(k) {
  if (fails.size > 10000) fails.clear();
  const f = fails.get(k) || { n: 0 };
  f.n++; f.until = Date.now() + 10 * 60000;
  fails.set(k, f);
}

async function newToken(key) {
  const token = crypto.randomBytes(24).toString('hex');
  await users.updateOne({ key }, { $push: { tokens: { $each: [sha(token)], $slice: -5 } } });
  return token;
}

async function api(route, body, ip) {
  if (!users) return [503, { msg: 'Máy chủ dữ liệu chưa sẵn sàng.' }];

  if (route === 'register' || route === 'login') {
    const name = String(body.name || '').trim(), pin = String(body.pin || '');
    if (!/^[\p{L}\p{N}_ ]{3,14}$/u.test(name)) return [400, { msg: 'Tên cần 3–14 chữ hoặc số.' }];
    if (!/^\d{4,8}$/.test(pin)) return [400, { msg: 'PIN cần 4–8 chữ số.' }];
    const key = name.normalize('NFC').toLowerCase();
    let u;
    if (route === 'register') {
      const salt = crypto.randomBytes(16).toString('hex');
      const data = cleanData(body.data);
      data.coins = Math.min(data.coins, IMPORT_MAX);
      data.owned = [...new Set(data.owned.filter(price))];
      data.eq = equip(data.eq, data.owned);
      u = { key, name, salt, pin: hashPin(pin, salt), data, rev: 1, tokens: [], createdAt: new Date() };
      try { await users.insertOne(u); }
      catch (e) { if (e.code === 11000) return [409, { msg: 'Tên này đã có.' }]; throw e; }
    } else {
      const lk = ip + '|' + key;
      if (locked(lk)) return [429, { msg: 'Sai quá nhiều lần, thử lại sau 10 phút.' }];
      u = await users.findOne({ key });
      if (!u || hashPin(pin, u.salt) !== u.pin) { addFail(lk); return [401, { msg: 'Sai tên hoặc PIN.' }]; }
      fails.delete(lk);
    }
    return [200, { name: u.name, token: await newToken(key), data: u.data, rev: u.rev }];
  }

  const t = sha(String(body.token || ''));
  const u = await users.findOne({ tokens: t });
  if (!u) return [401, { msg: 'Phiên đăng nhập hết hạn.' }];

  if (route === 'load') return [200, { data: u.data, rev: u.rev }];
  if (route === 'logout') { await users.updateOne({ key: u.key }, { $pull: { tokens: t } }); return [200, {}]; }
  if (route === 'save') {
    // chỉ ghi nếu máy này đang giữ bản mới nhất (tránh đè dữ liệu từ máy khác)
    const next = judge(u, body.data);
    const r = await users.updateOne({ key: u.key, rev: body.rev },
      { $set: { ...next, updatedAt: new Date() }, $inc: { rev: 1 } });
    if (r.modifiedCount) return [200, { rev: body.rev + 1, data: next.data }];
    const cur = await users.findOne({ key: u.key });
    return [409, { data: cur.data, rev: cur.rev }];
  }
  return [404, { msg: 'not found' }];
}

module.exports = { connect, api };
