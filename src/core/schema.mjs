// Veritabanı şeması. Her sürüm PRAGMA user_version ile takip edilir; yeni değişiklik = yeni migration.

export const MIGRATIONS = [
  // 1: ilk şema
  `
  CREATE TABLE categories (
    id         INTEGER PRIMARY KEY,
    parent_id  INTEGER REFERENCES categories(id) ON DELETE RESTRICT,
    name       TEXT NOT NULL,
    kind       TEXT CHECK (kind IN ('component','instrument','tool')),
    sort       INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_categories_parent ON categories(parent_id);

  CREATE TABLE locations (
    id          INTEGER PRIMARY KEY,
    parent_id   INTEGER REFERENCES locations(id) ON DELETE RESTRICT,
    name        TEXT NOT NULL,
    description TEXT,
    sort        INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_locations_parent ON locations(parent_id);

  CREATE TABLE items (
    id            INTEGER PRIMARY KEY,
    kind          TEXT NOT NULL CHECK (kind IN ('component','instrument','tool')),
    name          TEXT NOT NULL,
    part_number   TEXT,
    manufacturer  TEXT,
    model         TEXT,
    serial_number TEXT,
    package       TEXT,
    description   TEXT,
    category_id   INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    location_id   INTEGER REFERENCES locations(id) ON DELETE SET NULL,
    quantity      REAL NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    unit          TEXT NOT NULL DEFAULT 'adet',
    min_quantity  REAL,
    datasheet_url TEXT,
    notes         TEXT,
    tags          TEXT,
    cover_attachment_id INTEGER,
    created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_items_kind ON items(kind);
  CREATE INDEX idx_items_category ON items(category_id);
  CREATE INDEX idx_items_location ON items(location_id);

  CREATE TABLE projects (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT,
    status      TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','beklemede','tamamlandi')),
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Bir kalemin bir projeye ayrılan miktarı.
  -- kullanimda: projede duruyor (serbest stoktan düşülmüş)
  -- iade: stoğa geri döndü; tuketildi: projede kaldı / harcandı
  CREATE TABLE allocations (
    id         INTEGER PRIMARY KEY,
    item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    quantity   REAL NOT NULL CHECK (quantity > 0),
    status     TEXT NOT NULL DEFAULT 'kullanimda' CHECK (status IN ('kullanimda','iade','tuketildi')),
    note       TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    closed_at  TEXT
  );
  CREATE INDEX idx_alloc_item ON allocations(item_id);
  CREATE INDEX idx_alloc_project ON allocations(project_id);

  -- Stok hareketleri (geçmiş). quantity her zaman pozitif; etkisi type'a göre.
  CREATE TABLE movements (
    id         INTEGER PRIMARY KEY,
    item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    type       TEXT NOT NULL CHECK (type IN ('ilk_kayit','ekleme','cikarma','duzeltme','projeye_ayirma','iade','tuketim')),
    quantity   REAL NOT NULL,
    project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    note       TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_mov_item ON movements(item_id);

  CREATE TABLE attachments (
    id            INTEGER PRIMARY KEY,
    item_id       INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    kind          TEXT NOT NULL CHECK (kind IN ('photo','file')),
    file_name     TEXT NOT NULL,
    original_name TEXT NOT NULL,
    size          INTEGER,
    created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_att_item ON attachments(item_id);
  `
]

// Hazır Türkçe kategori ağacı. kind: o kategoride yeni kayıt açılınca varsayılan tür.
export const DEFAULT_CATEGORIES = [
  { name: 'Pasif Komponentler', kind: 'component', children: [
    'Dirençler', 'Kondansatörler', 'Bobinler ve Endüktörler', 'Potansiyometre ve Trimpotlar',
    'Kristal ve Osilatörler', 'Sigortalar'
  ] },
  { name: 'Yarıiletkenler', kind: 'component', children: [
    'Diyotlar', 'Zener Diyotlar', 'LED\'ler', 'Transistörler (BJT)', 'MOSFET\'ler', 'Tristör ve Triyaklar', 'Optokuplörler'
  ] },
  { name: 'Entegreler', kind: 'component', children: [
    'Mikrodenetleyiciler', 'Op-Amp ve Karşılaştırıcılar', 'Regülatörler', 'Lojik Entegreler',
    'Bellekler', 'Sürücüler', 'Ses Entegreleri'
  ] },
  { name: 'Modüller ve Kartlar', kind: 'component', children: [
    'Geliştirme Kartları', 'Sensör Modülleri', 'İletişim Modülleri', 'Güç Modülleri', 'Ekranlar'
  ] },
  { name: 'Elektromekanik', kind: 'component', children: [
    'Konnektörler', 'Butonlar ve Anahtarlar', 'Röleler', 'Motorlar', 'Buzzer ve Hoparlörler'
  ] },
  { name: 'Güç ve Pil', kind: 'component', children: ['Piller ve Bataryalar', 'Adaptörler'] },
  { name: 'Kablo ve Sarf', kind: 'component', children: ['Kablolar', 'Lehim ve Flux', 'Makaron', 'Bağlantı Elemanları'] },
  { name: 'Ölçüm Cihazları', kind: 'instrument', children: [
    'Multimetreler', 'Osiloskoplar', 'Güç Kaynakları', 'Sinyal Jeneratörleri', 'Lojik Analizörler', 'LCR Metreler'
  ] },
  { name: 'Aletler', kind: 'tool', children: [
    'Havya ve İstasyonlar', 'Pense ve Yan Keski', 'Tornavidalar', 'Cımbızlar', 'Sıcak Hava', 'Programlayıcılar'
  ] }
]
